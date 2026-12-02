using System.Net.Http.Json;
using System.Text.Json;
using FreeRedis;
using Microsoft.Extensions.DependencyInjection;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Endpoints;
using Tigercat.Admin.Api.EventBus;
using Tigercat.Admin.Api.Tests.Fixtures;
using Tigercat.Admin.Api.Tests.Stubs;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public class AuditEndpointsTests
{
    [Fact]
    public async Task AuditReads_SkipCorruptPayloadAndReturnEventWithArray()
    {
        using var factory = new InMemoryRedisStubApiFactory();
        using var client = factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
        login.EnsureSuccessStatusCode();
        var session = await login.ReadApiResponseAsync<LoginResponse>();
        Assert.NotNull(session?.Data?.Token);
        client.DefaultRequestHeaders.Add("X-Token", session.Data.Token);

        var valid = EventEnvelope.Create("admin.setting.updated", new() { ["changedKeys"] = new[] { "site.title", "theme.compactMode" } });
        var payload = JsonSerializer.Serialize(valid, JsonSerializerOptions.Web);
        var redis = (StubRedisClient)factory.Services.GetRequiredService<IRedisClient>();
        redis.AdminEntries =
        [
            new StreamsEntry { id = "2-0", fieldValues = ["payload", "{"] },
            new StreamsEntry { id = "1-0", fieldValues = ["payload", payload] }
        ];

        var response = await client.GetAsync("/api/audit-logs");
        response.EnsureSuccessStatusCode();
        var result = await response.ReadApiResponseAsync<PagedResponse<AuditLogItemResponse>>();
        Assert.NotNull(result?.Data);
        Assert.Equal(1, result.Data.Total);
        var item = Assert.Single(result.Data.Items);
        Assert.Equal(valid.EventId, item.Id);
        Assert.Equal("""["site.title","theme.compactMode"]""", item.Data["changedKeys"]);

        var detail = await client.GetAsync($"/api/audit-logs/{valid.EventId}");
        detail.EnsureSuccessStatusCode();
        var detailBody = await detail.ReadApiResponseAsync<AuditLogItemResponse>();
        Assert.Equal(item.Data["changedKeys"], detailBody?.Data?.Data["changedKeys"]);

        var export = await client.GetFromJsonAsync<JsonElement>("/api/audit-logs/export?format=json&fields=id");
        Assert.Equal(valid.EventId, Assert.Single(export.EnumerateArray()).GetProperty("id").GetString());
    }
}
