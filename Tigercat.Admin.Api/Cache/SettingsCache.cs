namespace Tigercat.Admin.Api.Cache;

internal static class SettingsCache
{
    public static readonly TimeSpan Ttl = TimeSpan.FromMinutes(5);

    public static async Task InvalidateAsync(ICacheService cache, CancellationToken ct = default)
    {
        await cache.RemoveAsync(CacheKeys.SettingsAll, ct);
    }
}
