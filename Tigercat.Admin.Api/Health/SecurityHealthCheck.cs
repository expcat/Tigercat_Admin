using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Data;

namespace Tigercat.Admin.Api.Health;

internal sealed class SecurityHealthCheck(
    IServiceProvider services,
    IConfiguration configuration,
    IWebHostEnvironment environment,
    ILogger<SecurityHealthCheck> logger) : IHealthCheck
{
    internal const string FailureMessage = "Production security configuration requires review.";

    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        if (!environment.IsProduction())
        {
            return HealthCheckHelpers.ToResult(HealthDependencyStatus.Healthy(environment.EnvironmentName));
        }

        var hasIssues = false;
        void ReportIssue(string reason, Exception? exception = null)
        {
            hasIssues = true;
            logger.LogWarning(exception, "Health check {HealthCheck}: {Reason}", context.Registration.Name, reason);
        }

        try
        {
            var databaseOptions = DatabaseProviderResolver.Resolve(configuration);
            if (databaseOptions.Provider == AdminDatabaseProvider.PostgreSql &&
                !HealthCheckHelpers.HasPostgreSqlTls(databaseOptions.ConnectionString))
            {
                ReportIssue("PostgreSQL connection should require TLS.");
            }
        }
        catch (Exception ex)
        {
            ReportIssue("Database configuration check failed.", ex);
        }

        if (!configuration.GetValue<bool>("Infrastructure:UseInMemory") &&
            !HealthCheckHelpers.HasRedisTls(configuration.GetConnectionString("Redis")))
        {
            ReportIssue("Redis connection should enable TLS.");
        }

        var allowedOrigins = configuration
            .GetSection("Cors:AllowedOrigins")
            .Get<string[]>() ?? [];

        // CORS setup drops blank entries, so a blank-only list leaves no origin allowed.
        if (allowedOrigins.All(string.IsNullOrWhiteSpace))
        {
            ReportIssue("Cors:AllowedOrigins must be configured.");
        }

        var allowedHosts = configuration["AllowedHosts"];
        if (string.IsNullOrWhiteSpace(allowedHosts) || allowedHosts.Trim() == "*")
        {
            ReportIssue("AllowedHosts should be restricted in Production.");
        }

        var dbContext = HealthCheckHelpers.GetProbeDbContext(services);
        var adminHash = await dbContext.Users
            .Where(u => u.Username == "admin")
            .Select(u => u.PasswordHash)
            .FirstOrDefaultAsync(cancellationToken);

        if (PasswordHasher.IsDefaultAdminPassword(adminHash))
        {
            ReportIssue("Default admin password must be rotated.");
        }

        if (string.IsNullOrWhiteSpace(configuration["BootstrapAdmin:Password"]))
        {
            ReportIssue("BootstrapAdmin:Password should be injected before first production startup.");
        }

        try
        {
            var policy = await AuthPolicySettings.LoadAsync(dbContext, cancellationToken);
            if (policy.SessionTtl == TimeSpan.FromMinutes(AuthPolicySettings.DefaultSessionTimeoutMinutes))
            {
                ReportIssue("auth.sessionTimeout is still at the default value.");
            }

            if (policy.MaxLoginAttempts == AuthPolicySettings.DefaultMaxAttempts)
            {
                ReportIssue("auth.maxAttempts is still at the default value.");
            }

            if (policy.LoginLockout == TimeSpan.FromMinutes(AuthPolicySettings.DefaultLoginLockoutMinutes))
            {
                ReportIssue("auth.loginLockoutMinutes is still at the default value.");
            }

            if (policy.PasswordMinLength == AuthPolicySettings.DefaultPasswordMinLength)
            {
                ReportIssue("auth.passwordMinLength is still at the default value.");
            }

            if (!policy.RequireComplexPassword)
            {
                ReportIssue("auth.requireComplexPassword should be enabled in Production.");
            }
        }
        catch (Exception ex)
        {
            ReportIssue("Auth policy check failed.", ex);
        }

        var status = !hasIssues
            ? HealthDependencyStatus.Healthy("production")
            : HealthDependencyStatus.Unhealthy("production", FailureMessage);
        return HealthCheckHelpers.ToResult(status);
    }
}
