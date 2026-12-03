using System.Net;
using System.Net.Http.Json;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Endpoints;
using Tigercat.Admin.Api.Tests.Fixtures;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public abstract class MenusEndpointsTests<TFixture> : IClassFixture<TFixture>
    where TFixture : AdminApiFactory
{
    private readonly HttpClient _client;

    protected MenusEndpointsTests(TFixture factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task GetMenuSchema_WithoutToken_Returns401()
    {
        var response = await _client.GetAsync("/api/menus/schema");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task GetMenuSchema_AsAdmin_ReturnsSidebarTree()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/menus/schema", token));

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<MenuSchemaResponse>();
        Assert.NotNull(body?.Data);
        Assert.True(body.Success);
        Assert.Equal(200, body.Code);
        Assert.Contains(body.Data.Items, item => item.Key == "home");
        Assert.Contains(body.Data.Items, item => item.Key == "system");
        Assert.Contains(body.Data.BottomItems, item => item.Key == "about");

        var system = body.Data.Items.First(item => item.Key == "system");
        Assert.NotNull(system.Children);
        var users = system.Children.First(item => item.Key == "users");
        Assert.Equal("user:view", users.Permission);
        Assert.Equal("/users", users.Path);
        var menus = system.Children.First(item => item.Key == "menus");
        Assert.Equal("menu:view", menus.Permission);
        Assert.Equal("/menus", menus.Path);
    }

    [Fact]
    public async Task CreateMenuNode_WithoutToken_Returns401()
    {
        var response = await _client.PostAsJsonAsync("/api/menus/nodes", new { key = "x", label = "X" });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task MenuNodeCrud_AsAdmin_PersistsInSchema()
    {
        var token = await LoginAsAdminAsync();
        var key = UniqueKey("node");

        var created = await _client.SendAsync(AuthJson(
            HttpMethod.Post,
            "/api/menus/nodes",
            token,
            new
            {
                key,
                label = "演示节点",
                icon = "menu",
                path = "/help",
                permission = "dashboard:view",
                parentKey = "system",
                hideInMenu = false,
                hideInBreadcrumb = true,
                flatMenu = false,
            }));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var createdBody = await created.ReadApiResponseAsync<MenuSchemaNodeResponse>();
        Assert.NotNull(createdBody?.Data);
        Assert.Equal(key, createdBody.Data.Key);
        Assert.Equal("演示节点", createdBody.Data.Label);
        Assert.True(createdBody.Data.HideInBreadcrumb);

        var schemaAfterCreate = await GetSchemaAsync(token);
        var system = schemaAfterCreate.Items.First(item => item.Key == "system");
        Assert.Contains(system.Children!, item => item.Key == key);

        var updated = await _client.SendAsync(AuthJson(
            HttpMethod.Put,
            $"/api/menus/nodes/{key}",
            token,
            new { label = "演示节点已改", permission = "menu:view" }));
        updated.EnsureSuccessStatusCode();
        var updatedBody = await updated.ReadApiResponseAsync<MenuSchemaNodeResponse>();
        Assert.Equal("演示节点已改", updatedBody!.Data!.Label);
        Assert.Equal("menu:view", updatedBody.Data.Permission);

        var deleted = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/menus/nodes/{key}", token));
        deleted.EnsureSuccessStatusCode();
        var schemaAfterDelete = await GetSchemaAsync(token);
        var systemAfterDelete = schemaAfterDelete.Items.First(item => item.Key == "system");
        Assert.DoesNotContain(systemAfterDelete.Children!, item => item.Key == key);
    }

    [Fact]
    public async Task CreateMenuNode_DuplicateKey_Returns409()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthJson(
            HttpMethod.Post,
            "/api/menus/nodes",
            token,
            new { key = "home", label = "重复" }));
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
    }

    [Fact]
    public async Task DeleteMenuNode_Home_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Delete, "/api/menus/nodes/home", token));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task CreateMenuNode_ProtocolRelativeIframeSrc_Returns400()
    {
        var token = await LoginAsAdminAsync();
        foreach (var iframeSrc in new[] { @"/\evil.example", "/\t/evil.example" })
        {
            var response = await _client.SendAsync(AuthJson(
                HttpMethod.Post,
                "/api/menus/nodes",
                token,
                new { key = UniqueKey("node"), label = "嵌入页", iframeSrc }));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            var body = await response.ReadApiResponseAsync<MenuSchemaNodeResponse>();
            Assert.Contains("iframe 地址只支持站内路径或 HTTP(S) URL", body?.Message);
        }

        // Site-relative paths and absolute HTTP(S) URLs remain accepted.
        var accepted = await _client.SendAsync(AuthJson(
            HttpMethod.Post,
            "/api/menus/nodes",
            token,
            new { key = UniqueKey("node"), label = "嵌入页", iframeSrc = "https://example.com/page" }));
        Assert.Equal(HttpStatusCode.Created, accepted.StatusCode);
    }

    [Fact]
    public async Task CreateMenuNode_NumericHostSuffixRequiresValidIpAddress()
    {
        var token = await LoginAsAdminAsync();
        foreach (var (iframeSrc, expected) in new[]
        {
            ("http://example.123", HttpStatusCode.BadRequest),
            ("http://256.1.1.1", HttpStatusCode.BadRequest),
            ("https://example.0Xff.:8443/page", HttpStatusCode.BadRequest),
            ("http://example.０１２", HttpStatusCode.BadRequest),
            ("http://127.0x.", HttpStatusCode.Created),
            ("http://127.0.0.1", HttpStatusCode.Created),
            ("http://[::1]:8080/page", HttpStatusCode.Created),
            ("https://example.cafe:8443/page", HttpStatusCode.Created)
        })
        {
            var response = await _client.SendAsync(AuthJson(
                HttpMethod.Post, "/api/menus/nodes", token,
                new { key = UniqueKey("node"), label = "嵌入页", iframeSrc }));
            Assert.Equal(expected, response.StatusCode);
            if (expected == HttpStatusCode.BadRequest)
            {
                var body = await response.ReadApiResponseAsync<MenuSchemaNodeResponse>();
                Assert.Equal("iframe 地址只支持站内路径或 HTTP(S) URL", body?.Message);
            }
        }
    }

    [Fact]
    public async Task DeleteMenuNode_WithChildren_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthRequest(HttpMethod.Delete, "/api/menus/nodes/system", token));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task UpdateMenuNode_UnknownKey_Returns404()
    {
        var token = await LoginAsAdminAsync();
        var response = await _client.SendAsync(AuthJson(
            HttpMethod.Put,
            "/api/menus/nodes/missing-node",
            token,
            new { label = "不存在" }));
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    protected async Task<MenuSchemaResponse> GetSchemaAsync(string token, HttpClient? client = null)
    {
        var response = await (client ?? _client).SendAsync(AuthRequest(HttpMethod.Get, "/api/menus/schema", token));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<MenuSchemaResponse>();
        Assert.NotNull(body?.Data);
        return body.Data;
    }

    protected async Task<string> LoginAsAdminAsync(HttpClient? client = null)
    {
        var response = await (client ?? _client).PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<LoginResponse>();
        Assert.NotNull(body?.Data?.Token);
        return body.Data.Token;
    }

    protected static string UniqueKey(string prefix)
        => $"{prefix}{Guid.NewGuid():N}"[..16];

    protected static HttpRequestMessage AuthRequest(HttpMethod method, string url, string token)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Add("X-Token", token);
        return request;
    }

    protected static HttpRequestMessage AuthJson(HttpMethod method, string url, string token, object body)
    {
        var request = AuthRequest(method, url, token);
        request.Content = JsonContent.Create(body);
        return request;
    }
}

public class MenusEndpointsTestsInMemory : MenusEndpointsTests<InMemoryRedisStubApiFactory>
{
    public MenusEndpointsTestsInMemory(InMemoryRedisStubApiFactory factory) : base(factory)
    {
    }
}

public class MenusEndpointsTestsSqlite : MenusEndpointsTests<SqliteRedisStubApiFactory>
{
    public MenusEndpointsTestsSqlite(SqliteRedisStubApiFactory factory) : base(factory)
    {
    }

    [Fact]
    public async Task MenuNodeUpdate_SurvivesSqliteHostRestart()
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"tigercat_menu_restart_{Guid.NewGuid():N}.db");
        var key = UniqueKey("restart");
        try
        {
            MenuSchemaResponse expected;
            using (var factory = new SqliteApiFactory(dbPath, deleteDatabaseOnDispose: false))
            using (var client = factory.CreateClient())
            {
                var token = await LoginAsAdminAsync(client);
                var created = await client.SendAsync(AuthJson(
                    HttpMethod.Post,
                    "/api/menus/nodes",
                    token,
                    new { key, label = "重启前", parentKey = "system" }));
                Assert.Equal(HttpStatusCode.Created, created.StatusCode);

                var updated = await client.SendAsync(AuthJson(
                    HttpMethod.Put,
                    $"/api/menus/nodes/{key}",
                    token,
                    new { label = "重启后保留", parentKey = "system" }));
                updated.EnsureSuccessStatusCode();
                expected = await GetSchemaAsync(token, client);
            }

            using (var factory = new SqliteApiFactory(dbPath, deleteDatabaseOnDispose: false))
            using (var client = factory.CreateClient())
            {
                var token = await LoginAsAdminAsync(client);
                var actual = await GetSchemaAsync(token, client);
                var expectedSystem = expected.Items.First(item => item.Key == "system");
                var actualSystem = actual.Items.First(item => item.Key == "system");
                var actualChildren = actualSystem.Children!;

                Assert.Equal(expected.Items.Select(item => item.Key), actual.Items.Select(item => item.Key));
                Assert.Equal(
                    expectedSystem.Children!.Select(item => item.Key),
                    actualChildren.Select(item => item.Key));
                Assert.Equal("重启后保留", actualChildren.Single(item => item.Key == key).Label);
            }
        }
        finally
        {
            SqliteApiFactory.DeleteDatabase(dbPath);
        }
    }
}
