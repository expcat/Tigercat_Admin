using Microsoft.Extensions.Diagnostics.HealthChecks;
using Tigercat.Admin.Api.Data;

namespace Tigercat.Admin.Api.Health;

internal sealed class ConfigurationHealthCheck(
    IConfiguration configuration,
    IWebHostEnvironment environment,
    ILogger<ConfigurationHealthCheck> logger) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var issues = new List<string>();

        try
        {
            _ = DatabaseProviderResolver.Resolve(configuration);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Health check {HealthCheck}: invalid database configuration.", context.Registration.Name);
            issues.Add("Database configuration is invalid.");
        }

        if (!configuration.GetValue<bool>("Infrastructure:UseInMemory") &&
            string.IsNullOrWhiteSpace(configuration.GetConnectionString("Redis")))
        {
            issues.Add("ConnectionStrings:Redis is required unless Infrastructure:UseInMemory=true.");
        }

        var allowedOrigins = configuration
            .GetSection("Cors:AllowedOrigins")
            .Get<string[]>() ?? [];

        if (!environment.IsDevelopment() && allowedOrigins.All(string.IsNullOrWhiteSpace))
        {
            issues.Add("Cors:AllowedOrigins should be configured explicitly outside Development.");
        }

        var status = issues.Count == 0
            ? HealthDependencyStatus.Healthy(environment.EnvironmentName)
            : HealthDependencyStatus.Unhealthy(environment.EnvironmentName, string.Join(" ", issues));
        return Task.FromResult(HealthCheckHelpers.ToResult(status));
    }
}
