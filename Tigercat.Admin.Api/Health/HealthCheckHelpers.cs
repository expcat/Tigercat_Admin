using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Npgsql;
using Tigercat.Admin.Api.Data;

namespace Tigercat.Admin.Api.Health;

internal static class HealthCheckHelpers
{
    public const string ReadyTag = "ready";
    public const string TargetKey = "target";

    public static AdminDbContext GetProbeDbContext(IServiceProvider services)
    {
        var db = services.GetRequiredService<AdminDbContext>();
        var database = db.Database;
        if (database.IsSqlite())
        {
            // Open the current file read-only, without reusing a handle to a removed file.
            var sqlite = new SqliteConnectionStringBuilder(database.GetConnectionString());
            if (sqlite.Mode != SqliteOpenMode.Memory && sqlite.DataSource != ":memory:")
            {
                sqlite.Mode = SqliteOpenMode.ReadOnly;
                sqlite.Pooling = false;
                database.SetConnectionString(sqlite.ToString());
            }
        }

        return db;
    }

    public static HealthCheckResult ToResult(HealthDependencyStatus status)
    {
        var data = new Dictionary<string, object> { [TargetKey] = status.Target };
        return status.Status == "healthy"
            ? HealthCheckResult.Healthy(data: data)
            : HealthCheckResult.Unhealthy(status.Message, data: data);
    }

    public static HealthDependencyStatus ToDependencyStatus(string name, HealthReportEntry entry)
    {
        var target = "unknown";
        if (entry.Data.TryGetValue(TargetKey, out var value) &&
            value is string text &&
            !string.IsNullOrWhiteSpace(text))
        {
            target = text;
        }

        var status = entry.Status == HealthStatus.Healthy ? "healthy" : "unhealthy";
        var message = name switch
        {
            "database" when entry.Status != HealthStatus.Healthy => DatabaseHealthCheck.FailureMessage,
            "security" when entry.Status != HealthStatus.Healthy => SecurityHealthCheck.FailureMessage,
            _ when entry.Exception is not null => "Health check failed.",
            _ => entry.Description
        };
        return new HealthDependencyStatus(status, target, message);
    }

    public static bool HasPostgreSqlTls(string? connectionString)
    {
        // Npgsql honours quoted values, so keyword-like text inside a password is not read as a setting.
        var sslMode = new NpgsqlConnectionStringBuilder(connectionString).SslMode;
        return sslMode is SslMode.Require or SslMode.VerifyCA or SslMode.VerifyFull;
    }

    public static bool HasRedisTls(string? connectionString)
    {
        var values = ParseConnectionString(connectionString, ',');
        return values.TryGetValue("ssl", out var ssl) &&
            bool.TryParse(ssl, out var enabled) &&
            enabled;
    }

    public static Dictionary<string, string> ParseConnectionString(string? connectionString, char separator)
    {
        var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            return values;
        }

        foreach (var part in connectionString.Split(separator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var index = part.IndexOf('=');
            if (index <= 0 || index == part.Length - 1)
            {
                continue;
            }

            // Keys stay as written: StackExchange.Redis rejects a key with an inner space, such as "s sl".
            values[part[..index].Trim()] = part[(index + 1)..].Trim();
        }

        return values;
    }
}
