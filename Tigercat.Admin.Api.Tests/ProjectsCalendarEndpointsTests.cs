using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Endpoints;
using Tigercat.Admin.Api.Tests.Fixtures;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public abstract class ProjectsCalendarEndpointsTests<TFixture> : IClassFixture<TFixture>
    where TFixture : AdminApiFactory
{
    private readonly HttpClient _client;

    protected ProjectsCalendarEndpointsTests(TFixture factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task ListProjects_Returns200WithSeededItems()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/projects?page=1&pageSize=6", token));

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<PagedResponse<ProjectResponse>>();
        Assert.NotNull(body);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.NotNull(body.Data);
        Assert.True(body.Data.Total >= 8);
        Assert.Equal(1, body.Data.Page);
        Assert.Equal(6, body.Data.PageSize);
        Assert.Contains(body.Data.Items, item => item.Id == "1001");
        var seeded = body.Data.Items.First(item => item.Id == "1001");
        Assert.Equal("智能运营台", seeded.Name);
        Assert.Equal("active", seeded.Status);
        Assert.NotEmpty(seeded.Members);
    }

    [Fact]
    public async Task GetProject_Returns200()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/projects/1001", token));

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<ProjectResponse>();
        Assert.NotNull(body?.Data);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.Equal("1001", body.Data.Id);
        Assert.Equal("智能运营台", body.Data.Name);
        Assert.Equal("王小虎", body.Data.Owner);
        Assert.NotEmpty(body.Data.Members);
        Assert.NotEmpty(body.Data.Activities);
    }

    [Fact]
    public async Task MissingProject_Returns404()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/projects/missing", token));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var body = await response.ReadApiResponseAsync<ProjectResponse>();
        Assert.NotNull(body);
        Assert.False(body.Success);
        Assert.Equal(404, body.Code);
    }

    [Fact]
    public async Task CreateCalendarEvent_Returns200()
    {
        var token = await LoginAsAdminAsync();
        var request = AuthRequest(HttpMethod.Post, "/api/calendar/events", token);
        request.Content = JsonContent.Create(new
        {
            date = "2026-08-27",
            start = "10:00",
            end = "11:00",
            title = "R6 日历创建验收",
            type = "meeting",
            location = "会议室 C"
        });

        var response = await _client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.ReadApiResponseAsync<CalendarEventResponse>();
        Assert.NotNull(body?.Data);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.False(string.IsNullOrWhiteSpace(body.Data.Id));
        Assert.Equal("2026-08-27", body.Data.Date);
        Assert.Equal("10:00", body.Data.Start);
        Assert.Equal("11:00", body.Data.End);
        Assert.Equal("R6 日历创建验收", body.Data.Title);
        Assert.Equal("meeting", body.Data.Type);
        Assert.Equal("会议室 C", body.Data.Location);

        var invalidRequest = AuthRequest(HttpMethod.Post, "/api/calendar/events", token);
        invalidRequest.Content = JsonContent.Create(new
        {
            date = "2026-08-27", start = "10:00", end = "10:00",
            title = "无效时间范围", type = "meeting", location = "会议室 C"
        });
        var invalidResponse = await _client.SendAsync(invalidRequest);
        Assert.Equal(HttpStatusCode.BadRequest, invalidResponse.StatusCode);
        var invalidBody = await invalidResponse.ReadApiResponseAsync<CalendarEventResponse>();
        Assert.Equal("结束时间必须晚于开始时间（同一天）", invalidBody?.Message);
    }

    [Fact]
    public async Task ListTasks_ExactUnfinishedFilterCountsBeforePagingAndPreservesContains()
    {
        var token = await LoginAsAdminAsync();
        var assignee = $"workspace-{Guid.NewGuid():N}";
        for (var i = 0; i < 9; i++)
        {
            var request = AuthRequest(HttpMethod.Post, "/api/tasks", token);
            request.Content = JsonContent.Create(new
            {
                title = $"Workspace task {i}",
                assignee = i == 8 ? $"{assignee}-other" : i % 2 == 0 ? assignee.ToUpperInvariant() : assignee,
                status = i == 7 ? "done" : "todo"
            });
            (await _client.SendAsync(request)).EnsureSuccessStatusCode();
        }

        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get,
            $"/api/tasks?assigneeExact={assignee}&unfinished=true&page=1&pageSize=5", token));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<PagedResponse<AdminTaskResponse>>();
        Assert.NotNull(body?.Data);
        Assert.Equal(7, body.Data.Total);
        Assert.Equal(5, body.Data.Items.Length);
        Assert.All(body.Data.Items, item =>
        {
            Assert.Equal(assignee, item.Assignee.ToLowerInvariant());
            Assert.NotEqual("done", item.Status);
        });

        var containsResponse = await _client.SendAsync(AuthRequest(HttpMethod.Get,
            $"/api/tasks?assignee={assignee}", token));
        containsResponse.EnsureSuccessStatusCode();
        var contains = await containsResponse.ReadApiResponseAsync<PagedResponse<AdminTaskResponse>>();
        Assert.Equal(9, contains?.Data?.Total);
        Assert.Equal(100, contains?.Data?.PageSize);
    }

    [Fact]
    public async Task SeedCalendar_CurrentMonthIncludesEventsRelativeToUtcToday()
    {
        var token = await LoginAsAdminAsync();
        var today = UtcDate(0);
        var monthStart = $"{today[..7]}-01";
        var monthCursor = DateTime.ParseExact(today, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var monthEnd = new DateTime(monthCursor.Year, monthCursor.Month, DateTime.DaysInMonth(monthCursor.Year, monthCursor.Month))
            .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        var monthResponse = await _client.SendAsync(AuthRequest(
            HttpMethod.Get, $"/api/calendar/events?from={monthStart}&to={monthEnd}", token));
        monthResponse.EnsureSuccessStatusCode();
        var month = await monthResponse.ReadApiResponseAsync<CalendarEventResponse[]>();
        Assert.NotNull(month?.Data);
        Assert.Contains(month.Data, item => item.Id == "e1" && item.Date == today && item.Title == "迭代站会");
        Assert.Contains(month.Data, item => item.Id == "e2" && item.Date == today && item.Title == "组件库设计评审");

        var spanResponse = await _client.SendAsync(AuthRequest(
            HttpMethod.Get, $"/api/calendar/events?from={today}&to={UtcDate(5)}", token));
        spanResponse.EnsureSuccessStatusCode();
        var span = await spanResponse.ReadApiResponseAsync<CalendarEventResponse[]>();
        Assert.NotNull(span?.Data);
        Assert.Contains(span.Data, item => item.Id == "e3" && item.Date == UtcDate(1) && item.Title == "v1.6 发布窗口");
        Assert.Contains(span.Data, item => item.Id == "e4" && item.Date == UtcDate(3));
        Assert.Contains(span.Data, item => item.Id == "e5" && item.Date == UtcDate(5) && item.Title == "安全合规提醒");
    }

    [Fact]
    public async Task SeedTasks_LeaveOneOverdueUnfinishedTask()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/tasks?page=1&pageSize=200", token));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<PagedResponse<AdminTaskResponse>>();
        Assert.NotNull(body?.Data);

        var now = DateTime.UtcNow;
        var overdue = body.Data.Items
            .Where(item => item.Status != "done" && item.DueAt.ToUniversalTime() < now)
            .ToArray();
        var only = Assert.Single(overdue);
        Assert.Equal("task-cache-observe", only.Id);
        Assert.True(only.Blocked);

        var finished = body.Data.Items.Single(item => item.Id == "task-audit-page");
        Assert.Equal("done", finished.Status);
        Assert.True(finished.DueAt.ToUniversalTime() < now);

        foreach (var id in new[] { "task-asset-review", "task-e2e-plan", "task-postgres-docs", "task-notification-review" })
        {
            var task = body.Data.Items.Single(item => item.Id == id);
            Assert.NotEqual("done", task.Status);
            Assert.True(task.DueAt.ToUniversalTime() > now);
        }
    }

    [Fact]
    public async Task SeedProject_DatesStayCoherentWithUtcToday()
    {
        var token = await LoginAsAdminAsync();
        var active = await ReadProjectAsync(token, "1001");
        Assert.Equal("active", active.Status);
        Assert.Equal(UtcDate(-180), active.StartAt);
        Assert.Equal(UtcDate(80), active.EndAt);
        Assert.True(string.CompareOrdinal(active.EndAt, UtcDate(0)) > 0);
        Assert.Equal("今天 09:20", active.Activities[0].Label);
        Assert.Equal("昨天 18:04", active.Activities[1].Label);
        Assert.Equal($"{UtcDate(-24)[5..]} 11:12", active.Activities[2].Label);

        var paused = await ReadProjectAsync(token, "1004");
        Assert.Equal("paused", paused.Status);
        Assert.Equal(UtcDate(-5), paused.EndAt);

        var done = await ReadProjectAsync(token, "1005");
        Assert.Equal("done", done.Status);
        Assert.Equal(UtcDate(-45), done.EndAt);
        Assert.True(string.CompareOrdinal(done.EndAt, UtcDate(0)) < 0);
    }

    private async Task<ProjectResponse> ReadProjectAsync(string token, string id)
    {
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/projects/{id}", token));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<ProjectResponse>();
        Assert.NotNull(body?.Data);
        return body.Data;
    }

    private static string UtcDate(int dayOffset)
    {
        var utc = DateTime.UtcNow;
        return new DateTime(utc.Year, utc.Month, utc.Day, 0, 0, 0, DateTimeKind.Utc)
            .AddDays(dayOffset)
            .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    }

    private async Task<string> LoginAsAdminAsync()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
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

public class ProjectsCalendarEndpointsTestsInMemory : ProjectsCalendarEndpointsTests<InMemoryRedisStubApiFactory>
{
    public ProjectsCalendarEndpointsTestsInMemory(InMemoryRedisStubApiFactory factory) : base(factory)
    {
    }
}

public class ProjectsCalendarEndpointsTestsSqlite : ProjectsCalendarEndpointsTests<SqliteRedisStubApiFactory>
{
    public ProjectsCalendarEndpointsTestsSqlite(SqliteRedisStubApiFactory factory) : base(factory)
    {
    }
}
