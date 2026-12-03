using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Tigercat.Admin.Api.Data;

namespace Tigercat.Admin.Api.Health;

internal sealed class DatabaseHealthCheck(
    IServiceProvider services,
    IConfiguration configuration) : IHealthCheck
{
    internal const string FailureMessage = "Database connection failed.";

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var options = DatabaseProviderResolver.Resolve(configuration);
        var data = new Dictionary<string, object> { [HealthCheckHelpers.TargetKey] = options.Provider.ToString() };
        try
        {
            if (options.UsesRelationalStores)
            {
                var database = HealthCheckHelpers.GetProbeDbContext(services).Database;
                await database.ExecuteSqlRawAsync("SELECT 1", cancellationToken);
            }

            return HealthCheckResult.Healthy(data: data);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return HealthCheckResult.Unhealthy(FailureMessage, ex, data);
        }
    }
}
