using System.Globalization;
using System.Text.Json;
using FreeRedis;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Tigercat.Admin.Api.Observability;
using Tigercat.Admin.Api.Notifications;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.EventBus;

public sealed class RedisStreamConsumer : BackgroundService
{
    private static readonly TimeSpan IdempotencyTtl = EventBusConstants.DefaultIdempotencyTtl;
    private static readonly TimeSpan ProcessingTimeout = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan ErrorRetryDelay = TimeSpan.FromSeconds(2);
    private const int ReadBatchSize = 10;
    private const int ReadBlockMilliseconds = 1000;
    private const int PendingBatchSize = 10;
    private const int MaxAttempts = 3;
    private const int FailureTtlSeconds = 30 * 24 * 60 * 60;
    private const int PendingScanLimit = 1000;
    private static readonly JsonSerializerOptions SerializerOptions = AppJsonContext.CreateSerializerOptions();
    private static readonly string[] StreamNames = EventBusConstants.Streams;
    private readonly IRedisClient _redis;
    private readonly IIdempotencyService _idempotency;
    private readonly ILogger<RedisStreamConsumer> _logger;
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly string _groupName;
    private readonly string _consumerName;
    private int _pendingStreamIndex;
    private string? _pendingStart = "-";

    public RedisStreamConsumer(
        IRedisClient redis,
        IIdempotencyService idempotency,
        ILogger<RedisStreamConsumer> logger,
        IServiceScopeFactory scopeFactory,
        IHostEnvironment environment)
    {
        _redis = redis;
        _idempotency = idempotency;
        _logger = logger;
        _scopeFactory = scopeFactory;
        _groupName = EventBusConstants.ConsumerGroup(environment.EnvironmentName);
        _consumerName = $"{Environment.MachineName}-{Guid.NewGuid():N}";
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        stoppingToken.Register(() => _logger.LogInformation("Redis stream consumer stopping."));
        EnsureGroups();

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ReclaimPendingAsync(stoppingToken);

                foreach (var stream in StreamNames)
                {
                    var entries = _redis.XReadGroup(
                        _groupName,
                        _consumerName,
                        ReadBatchSize,
                        ReadBlockMilliseconds,
                        false,
                        new Dictionary<string, string> { [stream] = ">" });
                    if (entries is null || entries.Length == 0)
                    {
                        continue;
                    }

                    foreach (var result in entries)
                    {
                        if (result.entries is null || result.entries.Length == 0)
                        {
                            continue;
                        }

                        foreach (var entry in result.entries)
                        {
                            await HandleEntryAsync(stream, entry, stoppingToken);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Redis stream consumer loop failed.");
                await Task.Delay(ErrorRetryDelay, stoppingToken);
            }
        }
    }

    private void EnsureGroups()
    {
        foreach (var stream in StreamNames)
        {
            try
            {
                _redis.XGroupCreate(stream, _groupName, "0", true);
            }
            catch (RedisServerException ex) when (ex.Message.Contains("BUSYGROUP", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogDebug(ex, "Stream group already exists for {Stream}.", stream);
            }
            catch (RedisServerException ex)
            {
                _logger.LogError(ex, "Failed to ensure stream group for {Stream}.", stream);
                throw;
            }
        }
    }

    private async Task ReclaimPendingAsync(CancellationToken ct)
    {
        var remaining = PendingScanLimit;
        for (var visited = 0; visited < StreamNames.Length; visited++)
        {
            var stream = StreamNames[_pendingStreamIndex];
            try
            {
                while (_pendingStart is not null)
                {
                    ct.ThrowIfCancellationRequested();
                    var pageSize = Math.Min(PendingBatchSize, remaining);
                    var page = _redis.XPending(stream, _groupName, _pendingStart, "+", pageSize, null);
                    if (page is not { Length: > 0 }) break;

                    var minIdleMs = (long)ProcessingTimeout.TotalMilliseconds;
                    var ids = page.Where(p => p.idle >= minIdleMs).Select(p => p.id).ToArray();
                    if (ids.Length > 0)
                    {
                        var claimed = _redis.XClaim(stream, _groupName, _consumerName, minIdleMs, ids);
                        foreach (var entry in claimed)
                        {
                            await HandleEntryAsync(stream, entry, ct);
                        }
                        // XCLAIM also removes pending references to entries deleted by audit retention.
                        foreach (var id in ids.Except(claimed.Select(entry => entry.id)))
                        {
                            if (_redis.XPending(stream, _groupName, id, id, 1, null).Length == 0)
                            {
                                _redis.Del(FailureKey(stream, id));
                            }
                        }
                    }

                    remaining -= page.Length;
                    _pendingStart = NextPendingId(page[^1].id);
                    if (remaining == 0)
                    {
                        _logger.LogInformation("Scanned {Limit} pending entries. Resuming at {Stream} {Start} next round.",
                            PendingScanLimit, stream, _pendingStart);
                        return;
                    }
                    if (page.Length < pageSize) break;
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                _logger.LogWarning(ex, "Pending reclaim failed for stream {Stream}.", stream);
            }

            _pendingStart = "-";
            _pendingStreamIndex = (_pendingStreamIndex + 1) % StreamNames.Length;
        }
    }

    // XPENDING on Redis before 6.2 only accepts inclusive bounds. Advance the unsigned ms-seq pair.
    private static string? NextPendingId(string id)
    {
        var parts = id.Split('-');
        var sequence = ulong.Parse(parts[1], CultureInfo.InvariantCulture);
        if (sequence < ulong.MaxValue) return $"{parts[0]}-{sequence + 1}";

        var milliseconds = ulong.Parse(parts[0], CultureInfo.InvariantCulture);
        return milliseconds < ulong.MaxValue ? $"{milliseconds + 1}-0" : null;
    }

    private async Task HandleEntryAsync(string stream, StreamsEntry entry, CancellationToken ct)
    {
        try
        {
            ct.ThrowIfCancellationRequested();
            EventEnvelope envelope;
            try
            {
                var payload = GetField(entry, "payload");
                envelope = JsonSerializer.Deserialize<EventEnvelope>(payload ?? "", SerializerOptions)
                    ?? throw new JsonException("Missing event envelope.");
            }
            catch (JsonException ex)
            {
                HandleFailure(stream, entry, ex, invalidPayload: true);
                return;
            }

            if (!await _idempotency.TryAcquireAsync(envelope.EventId, IdempotencyTtl, ct)) return;

            var processed = false;
            try
            {
                // The previous lock holder may have finalized this entry since our read or claim.
                var status = (long)_redis.Eval("""
                    if #redis.call('XPENDING', KEYS[1], ARGV[1], ARGV[2], ARGV[2], 1) == 0 then return -1 end
                    return redis.call('HEXISTS', KEYS[2], 'attempt')
                    """, [stream, FailureKey(stream, entry.id)], _groupName, entry.id);
                if (status < 0) return;
                if (status == 1)
                {
                    HandleFailure(stream, entry, null);
                    return;
                }

                using var scope = _scopeFactory.CreateScope();
                var notifications = scope.ServiceProvider.GetRequiredService<IAdminNotificationService>();
                ct.ThrowIfCancellationRequested();
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(ProcessingTimeout);
                try
                {
                    await notifications.HandleEventAsync(envelope, stream, timeout.Token);
                    processed = true;
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
                {
                    HandleFailure(stream, entry, ex);
                    return;
                }
            }
            finally
            {
                if (!processed) await _idempotency.ReleaseAsync(envelope.EventId, CancellationToken.None);
            }

            _redis.Eval("""
                redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])
                return redis.call('DEL', KEYS[2])
                """, [stream, FailureKey(stream, entry.id)], _groupName, entry.id);
            AdminMetrics.RecordRedisStreamEvent("consume", stream, envelope.EventType, true);
            _logger.LogInformation("Event {EventType} acknowledged for stream {Stream}.", envelope.EventType, stream);
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "Event handling failed for stream {Stream}, entry {EntryId}.", stream, entry.id);
            AdminMetrics.RecordRedisStreamEvent("consume", stream, "unknown", false);
        }
    }

    private string FailureKey(string stream, string id) => $"{stream}:{_groupName}:failure:{id}";

    private void HandleFailure(string stream, StreamsEntry entry, Exception? error, bool invalidPayload = false)
    {
        // A claim can change the owner while business is running. Only XACK ends the entry.
        // Persist the terminal result before XADD so a failed write can resume without running business.
        const string script = """
            if #redis.call('XPENDING', KEYS[1], ARGV[1], ARGV[2], ARGV[2], 1) == 0 then return -1 end
            local attempt = redis.call('HGET', KEYS[3], 'attempt')
            if not attempt then
                if ARGV[6] == '' then return -1 end
                local failures = redis.call('HINCRBY', KEYS[3], ARGV[5], 1)
                redis.call('HSETNX', KEYS[3], 'firstFailedAtUtc', ARGV[6])
                if failures >= tonumber(ARGV[3]) then
                    attempt = redis.call('HGET', KEYS[3], 'businessFailures') or 0
                    redis.call('HSET', KEYS[3], 'attempt', attempt, 'lastError', ARGV[7])
                end
            end
            redis.call('EXPIRE', KEYS[3], ARGV[4])
            if not attempt then return -1 end
            redis.call('XADD', KEYS[2], '*', 'originalId', ARGV[2], 'attempt', attempt,
                'firstFailedAtUtc', redis.call('HGET', KEYS[3], 'firstFailedAtUtc'),
                'lastError', redis.call('HGET', KEYS[3], 'lastError'), unpack(ARGV, 8))
            redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])
            redis.call('DEL', KEYS[3])
            return tonumber(attempt)
            """;

        var message = error?.Message ?? "";
        var attempt = (long)_redis.Eval(script, [stream, stream + ".dead", FailureKey(stream, entry.id)],
            [_groupName, entry.id, MaxAttempts, FailureTtlSeconds, invalidPayload ? "parseFailures" : "businessFailures",
                error is null ? "" : DateTime.UtcNow.ToString("O"),
                message.Length > 500 ? message[..500] : message, .. entry.fieldValues]);
        if (attempt >= 0)
        {
            _logger.LogWarning("Moved {Stream} entry {EntryId} to the dead stream after {Attempt} business failures.",
                stream, entry.id, attempt);
        }
        else if (error is not null)
        {
            _logger.LogWarning(error, "Event handling failed for stream {Stream}, entry {EntryId}.", stream, entry.id);
        }

        if (error is not null) AdminMetrics.RecordRedisStreamEvent("consume", stream, "unknown", false);
    }

    private static string? GetField(StreamsEntry entry, string fieldName)
    {
        var values = entry.fieldValues;
        if (values is null)
        {
            return null;
        }

        for (var i = 0; i + 1 < values.Length; i += 2)
        {
            if (string.Equals(values[i]?.ToString(), fieldName, StringComparison.OrdinalIgnoreCase))
            {
                return values[i + 1]?.ToString();
            }
        }

        return null;
    }
}
