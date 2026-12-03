using System.Text.Json;
using FreeRedis;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Tigercat.Admin.Api.EventBus;
using Tigercat.Admin.Api.Notifications;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

// Point this test-only variable at a disposable Redis. Each case owns a unique key prefix.
public sealed class RedisFactAttribute : FactAttribute
{
    internal const string AddressVariable = "TIGERCAT_TEST_REDIS";

    public RedisFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(AddressVariable)))
        {
            Skip = $"Set {AddressVariable} to run the Redis integration tests.";
        }
    }
}

public sealed class RedisStreamConsumerTests : IDisposable
{
    private const string Stream = EventBusConstants.AdminStream;
    private const string EnvironmentName = "RedisTest";
    private static readonly string Group = EventBusConstants.ConsumerGroup(EnvironmentName);
    private readonly string _address = Environment.GetEnvironmentVariable(RedisFactAttribute.AddressVariable)!;
    private readonly string _prefix = $"test:{Guid.NewGuid():N}:";
    private readonly RedisClient _redis;
    private readonly Handler _handler = new();

    public RedisStreamConsumerTests()
    {
        _redis = new RedisClient($"{_address},prefix={_prefix}");
        _redis.XGroupCreate(Stream, Group, "0", true);
    }

    [RedisFact]
    public async Task ThirdFailure_DeadLettersOriginalFieldsAndAcknowledges()
    {
        var (id, payload) = Publish();
        _handler.Error = new string('x', 510);
        using var host = await StartAsync();
        await WaitForDeliveryAsync(id, 1);
        Age(id);
        await WaitForDeliveryAsync(id, 2);
        Assert.Empty(DeadLetters());
        Age(id);
        await UntilAsync(() => DeadLetters().Length == 1);

        var dead = Assert.Single(DeadLetters());
        Assert.Equal(id, dead["originalId"]);
        Assert.Equal(payload, dead["payload"]);
        Assert.Equal("test value", dead["extra"]);
        Assert.Equal("3", dead["attempt"]);
        Assert.Equal(_handler.Error[..500], dead["lastError"]);
        Assert.True(DateTimeOffset.TryParse(dead["firstFailedAtUtc"], out var firstFailure));
        Assert.InRange(firstFailure, _handler.FirstCall, _handler.LastCall);
        Assert.Empty(Pending(id));
        Assert.Equal(3, _handler.Calls);
        await host.StopAsync();
    }

    [RedisFact]
    public async Task Restart_ContinuesPendingDeliveryCountAndFirstFailureTime()
    {
        var (id, _) = Publish();
        _handler.Error = "failed";
        using (var first = await StartAsync())
        {
            await WaitForDeliveryAsync(id, 1);
            await first.StopAsync();
        }
        var firstOwner = Assert.Single(Pending(id)).consumer;
        var restartedAt = DateTimeOffset.UtcNow;
        Age(id);
        using var restarted = await StartAsync();
        await WaitForDeliveryAsync(id, 2);
        Assert.NotEqual(firstOwner, Assert.Single(Pending(id)).consumer);
        _redis.Set(Stream + ".dead", "temporarily wrong type");
        Age(id);
        await WaitForDeliveryAsync(id, 3);
        Assert.Single(Pending(id)); // XADD failed, so XACK must not have run.
        _redis.Del(Stream + ".dead");
        Age(id);
        await UntilAsync(() => DeadLetters().Length == 1);
        var dead = Assert.Single(DeadLetters());
        Assert.Equal("3", dead["attempt"]);
        Assert.InRange(DateTimeOffset.Parse(dead["firstFailedAtUtc"]), _handler.FirstCall, restartedAt);
        Assert.Equal(3, _handler.Calls);
        Assert.Empty(Pending(id));
        await restarted.StopAsync();
    }

    [RedisFact]
    public async Task HeldLock_RemainsPendingUntilReleased()
    {
        var id = await DeliverTwiceWithHeldLockAsync("held");
        Age(id);
        using var restarted = await StartAsync();
        await UntilAsync(() => Pending(id).Length == 0);
        Assert.Equal(1, _handler.Calls);
        Assert.Empty(DeadLetters());
        await restarted.StopAsync();
    }

    [RedisFact]
    public async Task HeldLock_RestartCountsOnlyBusinessFailures()
    {
        var id = await DeliverTwiceWithHeldLockAsync("test");
        _handler.Error = "failed";
        Age(id);
        using var restarted = await StartAsync();
        for (var failure = 1; failure <= 2; failure++)
        {
            await UntilAsync(() => _handler.Calls == failure && !_redis.Exists("eventbus:dedup:test"));
            Assert.Single(Pending(id));
            Assert.Empty(DeadLetters());
            Assert.True(_redis.Ttl($"{Stream}:{Group}:failure:{id}") > 0);
            Age(id);
        }
        await UntilAsync(() => DeadLetters().Length == 1);
        Assert.Equal("3", Assert.Single(DeadLetters())["attempt"]);
        Assert.Equal(3, _handler.Calls);
        Assert.Empty(Pending(id));
        await restarted.StopAsync();
    }

    [RedisFact]
    public async Task ThirdFailure_AfterAnotherConsumerClaims_DeadLettersAndAcknowledges()
    {
        var (id, _) = Publish();
        _handler.Error = "failed";
        var finishThird = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _handler.ThirdCallGate = finishThird.Task;
        using var first = await StartAsync();
        try
        {
            await WaitForDeliveryAsync(id, 1);
            Age(id);
            await WaitForDeliveryAsync(id, 2);
            Age(id);
            await UntilAsync(() => _handler.Calls == 3);
            var owner = Assert.Single(Pending(id)).consumer;
            Age(id);
            using var second = await StartAsync();
            await UntilAsync(() => Pending(id).SingleOrDefault()?.consumer is { } current && current != owner);
            await second.StopAsync();
            Assert.True(_redis.Exists("eventbus:dedup:test"));
            Assert.Equal(3, _handler.Calls);
        }
        finally
        {
            finishThird.TrySetResult();
        }
        await UntilAsync(() => !_redis.Exists("eventbus:dedup:test"));
        Assert.Empty(Pending(id));
        Assert.Equal("3", Assert.Single(DeadLetters())["attempt"]);
        Assert.Equal(3, _handler.Calls);
        await first.StopAsync();
    }

    private async Task<string> DeliverTwiceWithHeldLockAsync(string eventId)
    {
        var (id, _) = Publish(eventId);
        var locks = new RedisIdempotencyService(_redis);
        Assert.True(await locks.TryAcquireAsync(eventId, TimeSpan.FromMinutes(5)));
        using var host = await StartAsync();
        await UntilAsync(() => Pending(id).Length == 1);
        Age(id);
        await UntilAsync(() => Pending(id).SingleOrDefault()?.deliveredTimes == 2);
        await host.StopAsync(); // Both deliveries have returned from the busy-lock path.
        Assert.Single(Pending(id));
        Assert.Empty(DeadLetters());
        Assert.Equal(0, _handler.Calls);

        await locks.ReleaseAsync(eventId);
        return id;
    }

    [RedisFact]
    public async Task Reclaim_PagesPastFreshEntriesAndResumesAfterScanLimit()
    {
        // The first 1000 entries stay fresh. Only entries on later pages can be processed.
        _redis.Eval("""
            for i = 1, 1013 do
                redis.call('XADD', KEYS[1], '*', 'payload', cjson.encode({eventId = tostring(i)}))
            end
            local rows = redis.call('XREADGROUP', 'GROUP', ARGV[1], 'seed', 'COUNT', 1013,
                'STREAMS', KEYS[1], '>')[1][2]
            for i = 1001, 1013 do
                redis.call('XCLAIM', KEYS[1], ARGV[1], 'seed', 0, rows[i][1], 'IDLE', 61000, 'JUSTID')
            end
            """, [Stream], Group);
        using var host = await StartAsync();
        await UntilAsync(() => _redis.XPending(Stream, Group).count == 1000);
        Assert.Equal(13, _handler.Calls);
        Assert.All(_redis.XPending(Stream, Group, "-", "+", 1000, null), p => Assert.Equal("seed", p.consumer));
        await host.StopAsync();
    }

    private (string Id, string Payload) Publish(string eventId = "test")
    {
        var envelope = EventEnvelope.Create("admin.task.created", []) with { EventId = eventId };
        var payload = JsonSerializer.Serialize(envelope, JsonSerializerOptions.Web);
        return (_redis.XAdd(Stream, "payload", payload, "extra", "test value"), payload);
    }

    private async Task<IHost> StartAsync()
    {
        var host = new HostBuilder().UseEnvironment(EnvironmentName).ConfigureServices(services =>
        {
            services.AddLogging();
            services.AddSingleton<IRedisClient>(_redis);
            services.AddSingleton<IIdempotencyService, RedisIdempotencyService>();
            services.AddSingleton<IAdminNotificationService>(_handler);
            services.AddHostedService<RedisStreamConsumer>();
        }).Build();
        await host.StartAsync();
        return host;
    }

    private StreamsXPendingConsumerResult[] Pending(string id) => _redis.XPending(Stream, Group, id, id, 1, null);

    private Dictionary<string, string>[] DeadLetters() => _redis.XRange(Stream + ".dead", "-", "+", 10)
        .Select(entry => entry.fieldValues.Chunk(2).ToDictionary(pair => (string)pair[0], pair => (string)pair[1]))
        .ToArray();

    private Task WaitForDeliveryAsync(string id, int attempt) =>
        UntilAsync(() => _handler.Calls == attempt && Pending(id).SingleOrDefault()?.deliveredTimes == attempt
            && !_redis.Exists("eventbus:dedup:test"));

    private void Age(string id)
    {
        // JUSTID changes the idle time without incrementing Redis' delivery count.
        var owner = Assert.Single(Pending(id)).consumer;
        _redis.Eval("return redis.call('XCLAIM', KEYS[1], ARGV[1], ARGV[2], 0, ARGV[3], 'IDLE', 61000, 'JUSTID')",
            [Stream], Group, owner, id);
    }

    private static async Task UntilAsync(Func<bool> condition)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
        while (!condition()) await Task.Delay(25, timeout.Token);
    }

    private sealed class Handler : IAdminNotificationService
    {
        public string? Error { get; set; }
        public Task? ThirdCallGate { get; set; }
        public int Calls;
        public DateTimeOffset FirstCall { get; private set; }
        public DateTimeOffset LastCall { get; private set; }

        public async Task HandleEventAsync(EventEnvelope envelope, string streamName, CancellationToken ct = default)
        {
            LastCall = DateTimeOffset.UtcNow;
            var call = Interlocked.Increment(ref Calls);
            if (call == 1) FirstCall = LastCall;
            if (call == 3 && ThirdCallGate is not null) await ThirdCallGate.WaitAsync(ct);
            if (Error is not null) throw new InvalidOperationException(Error);
        }
    }

    public void Dispose()
    {
        _redis.Dispose();
        using var admin = new RedisClient(_address);
        var keys = admin.Keys(_prefix + "*");
        if (keys.Length > 0) admin.Del(keys);
    }
}
