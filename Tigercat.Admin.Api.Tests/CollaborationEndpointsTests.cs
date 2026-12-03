using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Data.Entities;
using Tigercat.Admin.Api.Endpoints;
using Tigercat.Admin.Api.Tests.Fixtures;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public abstract class CollaborationEndpointsTests<TFixture> : IClassFixture<TFixture>
    where TFixture : AdminApiFactory
{
    private readonly HttpClient _client;
    private readonly TFixture _factory;

    protected CollaborationEndpointsTests(TFixture factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task ListTickets_Returns200WithSeededItems()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/tickets?page=1&pageSize=50", token));

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<PagedResponse<TicketResponse>>();
        Assert.NotNull(body);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.NotNull(body.Data);
        Assert.True(body.Data.Total >= 3);
        Assert.Contains(body.Data.Items, item => item.Id == "TK-2048");
        Assert.Contains(body.Data.Items, item => item.Id == "TK-2050");
        Assert.Contains(body.Data.Items, item => item.Id == "TK-2041");
        var seeded = body.Data.Items.First(item => item.Id == "TK-2048");
        Assert.Equal("progress", seeded.Status);
        Assert.NotEmpty(seeded.Messages);
    }

    [Fact]
    public async Task CreateTicket_Returns200()
    {
        // Observe Kind before EF converts read-back timestamps to UTC, even on a UTC host.
        (DateTimeKind Created, DateTimeKind Updated)? writtenKinds = null;
        using var host = _factory.WithSavingChanges(db =>
        {
            var entry = db.ChangeTracker.Entries<TicketEntity>().SingleOrDefault(e => e.Entity.Title == "协作接口创建工单");
            if (entry is not null) writtenKinds = (entry.Entity.CreatedAt.Kind, entry.Entity.UpdatedAt.Kind);
        });
        using var client = host.CreateClient();
        var token = await LoginAsAdminAsync(client);
        var createdAfter = DateTime.UtcNow;
        var request = AuthRequest(HttpMethod.Post, "/api/tickets", token);
        request.Content = JsonContent.Create(new
        {
            title = "协作接口创建工单",
            category = "咨询",
            priority = "low",
            description = "来自 Api.Tests 的创建用例。"
        });

        var response = await client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.ReadApiResponseAsync<TicketResponse>();
        Assert.NotNull(body?.Data);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.StartsWith("TK-", body.Data.Id);
        Assert.Equal("协作接口创建工单", body.Data.Title);
        Assert.Equal("open", body.Data.Status);
        Assert.Equal("low", body.Data.Priority);
        Assert.False(string.IsNullOrWhiteSpace(body.Data.Requester));

        Assert.Equal((DateTimeKind.Utc, DateTimeKind.Utc), writtenKinds);
        using var scope = host.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AdminDbContext>();
        var ticket = await db.Tickets.AsNoTracking().SingleAsync(item => item.PublicId == body.Data.Id);
        Assert.InRange(ticket.CreatedAt, createdAfter, DateTime.UtcNow);
        Assert.InRange(ticket.UpdatedAt, createdAfter, DateTime.UtcNow);
    }

    [Fact]
    public async Task CreateTicket_OtherWriteFailure_Returns500WithoutRetry()
    {
        var attempts = 0;
        using var host = _factory.WithSavingChanges(db =>
        {
            var ticket = db.ChangeTracker.Entries<TicketEntity>().SingleOrDefault(e => e.Entity.Title == "写入失败");
            if (ticket is null) return;
            attempts++;
            ticket.Entity.Description = null!;
        });
        using var client = host.CreateClient();
        var token = await LoginAsAdminAsync(client);
        var request = AuthRequest(HttpMethod.Post, "/api/tickets", token);
        request.Content = JsonContent.Create(new { title = "写入失败" });
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        var error = await response.ReadApiResponseAsync<TicketResponse>();
        Assert.Equal(500, error?.Code);
        Assert.False(error!.Success);
        Assert.Null(error.Data);
        Assert.Equal("工单保存失败", error.Message);
        Assert.Equal(1, attempts);
    }

    [Fact]
    public async Task SendTicketMessage_Returns200WithSelfAndReply()
    {
        var token = await LoginAsAdminAsync();
        var request = AuthRequest(HttpMethod.Post, "/api/tickets/TK-2050/messages", token);
        request.Content = JsonContent.Create(new { content = "请继续跟进部门筛选。" });

        var response = await _client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<TicketResponse>();
        Assert.NotNull(body?.Data);
        Assert.Equal(200, body.Code);
        Assert.Contains(body.Data.Messages, item => item.Direction == "self" && item.Content == "请继续跟进部门筛选。");
        Assert.Contains(body.Data.Messages, item => item.Direction == "other" && item.Content.Contains("演示自动回复"));
    }

    [Fact]
    public async Task UpdateTicket_BlankCategoryDefaultsAndStatusOnlyUpdateSkipsLegacyLengths()
    {
        var token = await LoginAsAdminAsync();
        var create = AuthRequest(HttpMethod.Post, "/api/tickets", token);
        create.Content = JsonContent.Create(new { title = "更新前的工单", category = "咨询" });
        var createResponse = await _client.SendAsync(create);
        createResponse.EnsureSuccessStatusCode();
        var created = await createResponse.ReadApiResponseAsync<TicketResponse>();
        var id = created!.Data!.Id;

        // Simulate a row written before the 120-character title limit existed.
        var legacyTitle = new string('长', 121);
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AdminDbContext>();
            var ticket = await db.Tickets.SingleAsync(item => item.PublicId == id);
            ticket.Title = legacyTitle;
            await db.SaveChangesAsync();
        }

        var update = AuthRequest(HttpMethod.Put, $"/api/tickets/{id}", token);
        update.Content = JsonContent.Create(new { status = "closed", category = "  " });
        var updateResponse = await _client.SendAsync(update);

        updateResponse.EnsureSuccessStatusCode();
        var updated = await updateResponse.ReadApiResponseAsync<TicketResponse>();
        Assert.Equal("closed", updated!.Data!.Status);
        Assert.Equal("缺陷", updated.Data.Category);
        Assert.Equal(legacyTitle, updated.Data.Title);
    }

    [Fact]
    public async Task UpdateTicket_RejectsOverlongTitleInRequestAndWritesNothing()
    {
        var token = await LoginAsAdminAsync();
        var before = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/tickets/TK-2050", token));
        var ticketBefore = (await before.ReadApiResponseAsync<TicketResponse>())!.Data!;

        var update = AuthRequest(HttpMethod.Put, "/api/tickets/TK-2050", token);
        update.Content = JsonContent.Create(new { title = new string('a', 121), status = "closed" });
        var updateResponse = await _client.SendAsync(update);

        Assert.Equal(HttpStatusCode.BadRequest, updateResponse.StatusCode);
        var body = await updateResponse.ReadApiResponseAsync<TicketResponse>();
        Assert.Contains("工单标题长度不能超过 120", body?.Message);

        var after = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/tickets/TK-2050", token));
        var ticketAfter = (await after.ReadApiResponseAsync<TicketResponse>())!.Data!;
        Assert.Equal(ticketBefore.Status, ticketAfter.Status);
        Assert.Equal(ticketBefore.Title, ticketAfter.Title);
    }

    [Fact]
    public async Task PostComment_Returns200()
    {
        var token = await LoginAsAdminAsync();
        var request = AuthRequest(HttpMethod.Post, "/api/comments", token);
        request.Content = JsonContent.Create(new
        {
            targetType = "ticket",
            targetId = "TK-2050",
            body = "内部备注：已排进下个迭代。"
        });

        var response = await _client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<CommentResponse>();
        Assert.NotNull(body?.Data);
        Assert.Equal(200, body.Code);
        Assert.Equal("内部备注：已排进下个迭代。", body.Data.Content);
        Assert.False(string.IsNullOrWhiteSpace(body.Data.User.Name));

        var listRequest = AuthRequest(HttpMethod.Get, "/api/comments?targetType=ticket&targetId=TK-2050", token);
        var listResponse = await _client.SendAsync(listRequest);
        listResponse.EnsureSuccessStatusCode();
        var listBody = await listResponse.ReadApiResponseAsync<CommentResponse[]>();
        Assert.NotNull(listBody?.Data);
        Assert.Contains(listBody.Data, item => item.Content == "内部备注：已排进下个迭代。");
    }

    [Fact]
    public async Task MissingTicket_Returns404()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/tickets/TK-missing", token));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.ReadApiResponseAsync<TicketResponse>();
        Assert.NotNull(body);
        Assert.False(body.Success);
        Assert.Equal(404, body.Code);
    }

    private async Task<string> LoginAsAdminAsync(HttpClient? client = null)
    {
        var response = await (client ?? _client).PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<LoginResponse>();
        Assert.NotNull(body?.Data?.Token);
        return body.Data.Token;
    }

    private static HttpRequestMessage AuthRequest(HttpMethod method, string url, string token)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Add("X-Token", token);
        return request;
    }
}

public class CollaborationEndpointsTestsInMemory : CollaborationEndpointsTests<InMemoryRedisStubApiFactory>
{
    public CollaborationEndpointsTestsInMemory(InMemoryRedisStubApiFactory factory) : base(factory)
    {
    }
}

public class CollaborationEndpointsTestsSqlite : CollaborationEndpointsTests<SqliteRedisStubApiFactory>
{
    public CollaborationEndpointsTestsSqlite(SqliteRedisStubApiFactory factory) : base(factory)
    {
    }
}
