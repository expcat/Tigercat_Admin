namespace Tigercat.Admin.Api.EventBus;

public sealed class InMemoryIdempotencyService : IIdempotencyService
{
    private readonly Dictionary<string, DateTimeOffset> _locks = new(StringComparer.Ordinal);
    private DateTimeOffset _nextCleanup;

    public Task<bool> TryAcquireAsync(string eventId, TimeSpan ttl, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();

        lock (_locks)
        {
            var now = DateTimeOffset.UtcNow;
            if (now >= _nextCleanup)
            {
                foreach (var (key, expiry) in _locks)
                {
                    if (expiry <= now) _locks.Remove(key);
                }
                _nextCleanup = now.AddMinutes(1);
            }

            if (_locks.TryGetValue(eventId, out var expiresAt) && expiresAt > now)
            {
                return Task.FromResult(false);
            }

            _locks[eventId] = now.Add(ttl <= TimeSpan.Zero ? TimeSpan.FromMinutes(5) : ttl);
            return Task.FromResult(true);
        }
    }

    public Task ReleaseAsync(string eventId, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        lock (_locks) _locks.Remove(eventId);
        return Task.CompletedTask;
    }
}
