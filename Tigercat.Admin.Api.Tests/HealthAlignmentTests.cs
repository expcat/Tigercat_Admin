using System.Net;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Tigercat.Admin.Api.Health;
using Tigercat.Admin.Api.Import;
using Tigercat.Admin.Api.Tests.Fixtures;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public class DevelopmentHealthAlignmentTests : IClassFixture<InMemoryApiFactory>
{
    private readonly InMemoryApiFactory _factory;
    private readonly HttpClient _client;

    public DevelopmentHealthAlignmentTests(InMemoryApiFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task ApiHealth_DelegatesToRegisteredReadyChecks()
    {
        var healthChecks = _factory.Services.GetRequiredService<HealthCheckService>();
        var report = await healthChecks.CheckHealthAsync(
            registration => registration.Tags.Contains("ready"));

        Assert.Equal(HealthStatus.Healthy, report.Status);
        Assert.Contains("database", report.Entries.Keys);
        Assert.Contains("redis", report.Entries.Keys);
        Assert.Contains("mediaStorage", report.Entries.Keys);

        var response = await _client.GetAsync("/api/health");
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<HealthResponse>();
        Assert.NotNull(body?.Data?.Details);
        Assert.Equal("healthy", body.Data.Status);
        Assert.All(
            new[] { "database", "redis", "eventChannel", "mediaStorage", "configuration", "security" },
            name => Assert.Equal("healthy", body.Data.Details[name].Status));
    }

    [Fact]
    public void DatabaseHealth_HasFiveSecondTimeout()
    {
        var options = _factory.Services.GetRequiredService<IOptions<HealthCheckServiceOptions>>().Value;
        Assert.Equal(TimeSpan.FromSeconds(5), options.Registrations.Single(check => check.Name == "database").Timeout);
    }

    [Fact]
    public async Task AspireHealthEndpoint_IsMappedInDevelopment()
    {
        var response = await _client.GetAsync("/health");
        response.EnsureSuccessStatusCode();
    }
}

public class ProductionHealthAlignmentTests : IClassFixture<ProductionSecurityApiFactory>
{
    private readonly HttpClient _client;

    public ProductionHealthAlignmentTests(ProductionSecurityApiFactory factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task ApiHealth_InvalidDatabaseConfigurationReturnsFixedFailureMessages()
    {
        using var factory = new ProductionSecurityApiFactory();
        using var client = factory.CreateClient();
        const string invalidProvider = "invalid-provider-health-test";
        factory.Services.GetRequiredService<IConfiguration>()["Database:Provider"] = invalidProvider;

        var response = await client.GetAsync("/api/health");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        var body = await response.ReadApiResponseAsync<HealthResponse>();
        Assert.NotNull(body?.Data?.Details);
        Assert.Equal("Database connection failed.", body.Data.Details["database"].Message);
        Assert.Equal("Production security configuration requires review.", body.Data.Details["security"].Message);
        Assert.DoesNotContain(invalidProvider, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task ApiHealth_ReportsDatabaseCauseAndMasksConfigurationExceptions()
    {
        using var factory = new ProductionSecurityApiFactory();
        using var client = factory.CreateClient();
        var configuration = factory.Services.GetRequiredService<IConfiguration>();
        configuration["Database:Provider"] = "Sqlite";
        configuration["ConnectionStrings:DefaultConnection"] = "Data Source=:memory:;InvalidHealthOption=yes";
        configuration["Infrastructure:UseInMemory"] = "invalid-health-flag";

        var checks = factory.Services.GetRequiredService<HealthCheckService>();
        var database = (await checks.CheckHealthAsync(check => check.Name == "database")).Entries["database"];
        var exception = Assert.IsType<ArgumentException>(database.Exception);
        Assert.Contains("InvalidHealthOption", exception.Message, StringComparison.OrdinalIgnoreCase);
        Assert.NotEmpty(exception.StackTrace!);

        var response = await client.GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        var body = await response.ReadApiResponseAsync<HealthResponse>();
        var details = Assert.IsType<Dictionary<string, HealthDependencyStatus>>(body?.Data?.Details);
        Assert.Equal("Database connection failed.", details["database"].Message);
        Assert.Equal("Sqlite", details["database"].Target);
        Assert.Equal("Production security configuration requires review.", details["security"].Message);
        foreach (var name in new[] { "configuration", "redis", "eventChannel" })
        {
            Assert.Equal("Health check failed.", details[name].Message);
        }
        var json = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("InvalidHealthOption", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Infrastructure:UseInMemory", json);
        Assert.DoesNotContain("invalid-health-flag", json);
    }

    [Fact]
    public async Task DatabaseHealth_ProbesSqliteWithoutCreatingMissingFiles()
    {
        using var factory = new ProductionSecurityApiFactory();
        using var client = factory.CreateClient();
        // The import worker would open the test's SQLite file with the default create mode.
        var worker = factory.Services.GetServices<IHostedService>().OfType<ImportJobProgressService>().Single();
        await worker.StopAsync(CancellationToken.None);
        var configuration = factory.Services.GetRequiredService<IConfiguration>();
        var checks = factory.Services.GetRequiredService<HealthCheckService>();
        configuration["Database:Provider"] = "Sqlite";

        var originalDirectory = Environment.CurrentDirectory;
        var directory = Directory.CreateTempSubdirectory();
        try
        {
            Environment.CurrentDirectory = directory.FullName;
            foreach (var (connectionString, expected) in new[]
            {
                ("Data Source=:memory:", HealthStatus.Healthy),
                ("Data Source=named;Mode=Memory", HealthStatus.Healthy),
                ("Data Source=missing.db", HealthStatus.Unhealthy),
                ("Data Source=:MEMORY:", HealthStatus.Unhealthy)
            })
            {
                configuration["ConnectionStrings:DefaultConnection"] = connectionString;
                var report = await checks.CheckHealthAsync(check => check.Name == "database");
                Assert.Empty(directory.EnumerateFileSystemInfos());
                Assert.Equal(expected, report.Entries["database"].Status);

                if (expected == HealthStatus.Unhealthy)
                {
                    var response = await client.GetAsync("/api/health");
                    Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
                    var body = await response.ReadApiResponseAsync<HealthResponse>();
                    Assert.NotNull(body?.Data?.Details);
                    Assert.Equal("Database connection failed.", body.Data.Details["database"].Message);
                    Assert.Equal("Production security configuration requires review.", body.Data.Details["security"].Message);
                    Assert.Empty(directory.EnumerateFileSystemInfos());
                }
            }
        }
        finally
        {
            Environment.CurrentDirectory = originalDirectory;
            directory.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task AspireHealthEndpoint_IsNotMappedInProduction()
    {
        var response = await _client.GetAsync("/health");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);

        var alive = await _client.GetAsync("/alive");
        Assert.Equal(HttpStatusCode.NotFound, alive.StatusCode);
    }
}

public class PostgreSqlTlsDetectionTests
{
    // HealthCheckHelpers is internal and the test project has no InternalsVisibleTo.
    private static bool HasPostgreSqlTls(string connectionString) =>
        (bool)typeof(HealthDependencyStatus).Assembly
            .GetType("Tigercat.Admin.Api.Health.HealthCheckHelpers")!
            .GetMethod("HasPostgreSqlTls")!
            .Invoke(null, [connectionString])!;

    [Theory]
    [InlineData(@"Host=db;Username=admin;SslMode=Require;Password=""p;SSL Mode=Disable;x""", true)]
    [InlineData(@"Host=db;Username=admin;Password=""p;SSL Mode=Require;x""", false)]
    public void HasPostgreSqlTls_IgnoresKeywordLikeTextInsideQuotedPassword(string connectionString, bool expected)
    {
        Assert.Equal(expected, HasPostgreSqlTls(connectionString));
    }
}
