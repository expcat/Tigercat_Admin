using Microsoft.Extensions.Diagnostics.HealthChecks;
using Tigercat.Admin.Api.Media;

namespace Tigercat.Admin.Api.Health;

internal sealed class MediaStorageHealthCheck(IMediaStorageProvider storage) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        try
        {
            await using var content = new MemoryStream([0]);
            var probeName = $"health-{Guid.NewGuid():N}.tmp";
            await storage.SaveAsync(content, probeName, cancellationToken);
            await storage.DeleteAsync(probeName, cancellationToken);
            return HealthCheckHelpers.ToResult(HealthDependencyStatus.Healthy(storage.ProviderName));
        }
        catch (Exception)
        {
            return HealthCheckHelpers.ToResult(
                HealthDependencyStatus.Unhealthy("media", "Media storage write probe failed."));
        }
    }
}
