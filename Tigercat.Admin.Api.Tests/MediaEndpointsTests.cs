using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Data.Entities;
using Tigercat.Admin.Api.Endpoints;
using Tigercat.Admin.Api.EventBus;
using Tigercat.Admin.Api.Media;
using Tigercat.Admin.Api.Tests.Fixtures;
using Tigercat.Admin.Api.Tests.Stubs;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

public class MediaEndpointsTests : IClassFixture<InMemoryApiFactory>
{
    private readonly HttpClient _client;
    private readonly InMemoryApiFactory _factory;

    public MediaEndpointsTests(InMemoryApiFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
        StubEventPublisher.Clear();
    }

    [Fact]
    public async Task UploadListContentAndDelete_Succeeds()
    {
        var token = await LoginAsAdminAsync();
        var media = await UploadAsync(token, "sample.png", "image/png", FakePngBytes("sample"));

        var listRequest = AuthRequest(HttpMethod.Get, "/api/media?keyword=sample", token);
        var listResponse = await _client.SendAsync(listRequest);
        listResponse.EnsureSuccessStatusCode();
        var listBody = await listResponse.ReadApiResponseAsync<PagedResponse<MediaItemResponse>>();
        Assert.NotNull(listBody?.Data);
        Assert.Contains(listBody.Data.Items, item => item.Id == media.Id);
        Assert.Equal("Local", media.StorageProvider);
        Assert.False(string.IsNullOrWhiteSpace(media.Sha256Hash));

        var contentResponse = await _client.GetAsync(media.Url);
        contentResponse.EnsureSuccessStatusCode();
        Assert.Equal("image/png", contentResponse.Content.Headers.ContentType?.MediaType);
        Assert.True(contentResponse.Headers.CacheControl?.Public);
        Assert.Contains("nosniff", contentResponse.Headers.GetValues("X-Content-Type-Options"));

        var deleteResponse = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{media.Id}", token));
        deleteResponse.EnsureSuccessStatusCode();

        var missingContent = await _client.GetAsync(media.Url);
        Assert.Equal(HttpStatusCode.NotFound, missingContent.StatusCode);
    }

    [Fact]
    public async Task InvalidAnnotationsAndAttachment_RejectWithoutChangingSavedData()
    {
        var token = await LoginAsAdminAsync();
        var media = await UploadAsync(token, "annotation-validation.png", "image/png", FakePngBytes("annotation-validation"));
        foreach (var json in new[]
        {
            """[{"id":"p","type":"polygon"}]""",
            """[{"id":"r","type":"rectangle","x":0,"y":0,"width":"bad","height":1}]"""
        })
        {
            var request = AuthRequest(HttpMethod.Put, $"/api/media/{media.Id}/annotations", token);
            request.Content = JsonContent.Create(new UpdateMediaAnnotationsRequest(JsonSerializer.Deserialize<JsonElement[]>(json)!));
            Assert.Equal(HttpStatusCode.BadRequest, (await _client.SendAsync(request)).StatusCode);
        }
        var detail = await _client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/media/{media.Id}", token));
        Assert.Empty((await detail.ReadApiResponseAsync<MediaDetailResponse>())!.Data!.Annotations);
        var before = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/content/articles/a1", token));
        var title = (await before.ReadApiResponseAsync<ArticleResponse>())!.Data!.Title;
        var invalid = AuthRequest(HttpMethod.Put, "/api/content/articles/a1", token);
        invalid.Content = JsonContent.Create(new { title = "must-not-save", attachmentIds = new[] { int.MaxValue } });
        Assert.Equal(HttpStatusCode.BadRequest, (await _client.SendAsync(invalid)).StatusCode);
        var after = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/content/articles/a1", token));
        Assert.Equal(title, (await after.ReadApiResponseAsync<ArticleResponse>())!.Data!.Title);
    }

    [Fact]
    public async Task BatchDeleteMedia_Succeeds()
    {
        var token = await LoginAsAdminAsync();
        var first = await UploadAsync(token, "batch-a.txt", "text/plain", [1, 2, 3]);
        var second = await UploadAsync(token, "batch-b.txt", "text/plain", [4, 5, 6]);

        var request = AuthRequest(HttpMethod.Post, "/api/media/batch-delete", token);
        request.Content = JsonContent.Create(new BatchDeleteMediaRequest([first.Id, second.Id]));
        var response = await _client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<MessageResponse>();
        Assert.NotNull(body?.Data);
        Assert.Contains("成功删除 2 个媒体资源", body.Data.Message);
    }

    [Fact]
    public async Task BatchDeleteMedia_WithReferencedItem_Returns409AndDeletesNothing()
    {
        var token = await LoginAsAdminAsync();
        var logo = await UploadAsync(token, "batch-logo.png", "image/png", FakePngBytes("batch-logo"), "logo");
        var other = await UploadAsync(token, "batch-other.txt", "text/plain", [7, 8, 9]);
        StubEventPublisher.Clear();

        await UpdateSettingsAsync(token, new SettingEntry("site.logo", logo.Url));
        StubEventPublisher.Clear();

        var request = AuthRequest(HttpMethod.Post, "/api/media/batch-delete", token);
        request.Content = JsonContent.Create(new BatchDeleteMediaRequest([logo.Id, other.Id]));
        var blocked = await _client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
        var blockedBody = await blocked.ReadApiResponseAsync<MediaReferenceResponse[]>();
        Assert.NotNull(blockedBody?.Data);
        Assert.Contains(blockedBody.Data, r => r.ReferenceType == "site.logo");
        var failedEvent = Assert.Single(StubEventPublisher.PublishedEvents, item =>
            item.StreamName == EventBusConstants.AdminStream &&
            item.Envelope.EventType == "admin.media.delete.failed");
        Assert.True(failedEvent.Envelope.Data.ContainsKey("mediaIds"));
        Assert.True(failedEvent.Envelope.Data.ContainsKey("fileNames"));
        Assert.Equal(blockedBody.Data.Length, failedEvent.Envelope.Data["referenceCount"]);
        Assert.Equal("admin", failedEvent.Envelope.Data["operator"]);

        var otherStillExists = await _client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/media/{other.Id}", token));
        otherStillExists.EnsureSuccessStatusCode();

        await UpdateSettingsAsync(token, new SettingEntry("site.logo", ""));
        var cleanup = AuthRequest(HttpMethod.Post, "/api/media/batch-delete", token);
        cleanup.Content = JsonContent.Create(new BatchDeleteMediaRequest([logo.Id, other.Id]));
        var cleanupResponse = await _client.SendAsync(cleanup);
        cleanupResponse.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task UploadLogo_WithNonImage_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var response = await UploadRawAsync(token, "notes.txt", "text/plain", "logo", [1, 2, 3]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task UploadEmptyFile_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var response = await UploadRawAsync(token, "empty.png", "image/png", null, []);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task DeleteReferencedSiteLogo_Returns409UntilReferenceCleared()
    {
        var token = await LoginAsAdminAsync();
        var media = await UploadAsync(token, "logo.png", "image/png", FakePngBytes("logo"), "logo");
        StubEventPublisher.Clear();

        await UpdateSettingsAsync(token, new SettingEntry("site.logo", media.Url));
        StubEventPublisher.Clear();

        var blocked = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{media.Id}", token));
        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
        var blockedBody = await blocked.ReadApiResponseAsync<MediaReferenceResponse[]>();
        Assert.NotNull(blockedBody?.Data);
        Assert.Contains(blockedBody.Data, r => r.ReferenceType == "site.logo");
        var failedEvent = Assert.Single(StubEventPublisher.PublishedEvents, item =>
            item.StreamName == EventBusConstants.AdminStream &&
            item.Envelope.EventType == "admin.media.delete.failed");
        Assert.Equal(media.Id, failedEvent.Envelope.Data["mediaId"]);
        Assert.Equal("logo.png", failedEvent.Envelope.Data["fileName"]);
        Assert.Equal(blockedBody.Data.Length, failedEvent.Envelope.Data["referenceCount"]);
        Assert.Equal("admin", failedEvent.Envelope.Data["operator"]);

        await UpdateSettingsAsync(token, new SettingEntry("site.logo", ""));
        var deleted = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{media.Id}", token));
        deleted.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task DeleteReferencedUserAvatar_Returns409UntilReferenceCleared()
    {
        var token = await LoginAsAdminAsync();
        var avatar = await UploadAsync(token, "avatar.png", "image/png", FakePngBytes("avatar"), "avatar");
        var admin = await GetAdminUserAsync(token);

        await UpdateUserAvatarAsync(token, admin.Id, avatar.Id);

        var blocked = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{avatar.Id}", token));
        Assert.Equal(HttpStatusCode.Conflict, blocked.StatusCode);
        var blockedBody = await blocked.ReadApiResponseAsync<MediaReferenceResponse[]>();
        Assert.NotNull(blockedBody?.Data);
        Assert.Contains(blockedBody.Data, r => r.ReferenceType == "user.avatar");

        await UpdateUserAvatarAsync(token, admin.Id, 0);
        var deleted = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{avatar.Id}", token));
        deleted.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task UploadDuplicateFile_Returns409WithExistingMedia()
    {
        var token = await LoginAsAdminAsync();
        var bytes = Encoding.UTF8.GetBytes($"duplicate-{Guid.NewGuid():N}");
        var media = await UploadAsync(token, "duplicate-a.txt", "text/plain", bytes);

        var response = await UploadRawAsync(token, "duplicate-b.txt", "text/plain", "file", bytes);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var body = await response.ReadApiResponseAsync<DuplicateMediaResponse>();
        Assert.NotNull(body?.Data);
        Assert.Equal(media.Id, body.Data.Existing.Id);
    }

    [Fact]
    public async Task Upload_WithExtensionMismatch_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var response = await UploadRawAsync(token, "wrong.png", "text/plain", "file", [1, 2, 3]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Upload_ConfiguredExtensionsRequireKnownMatchingMime()
    {
        using var factory = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.Configure<MediaOptions>(options =>
            {
                options.AllowedContentTypes = ["application/x-zip-compressed", "application/zip"];
                options.AllowedExtensions = [".zip", ".unknownformat"];
            })));
        using var client = factory.CreateClient();
        var token = (await LoginAsAdminAsync(client)).Data!.Token!;

        foreach (var (name, mime) in new[] { ("wrong.zip", "application/zip"), ("file.unknownformat", "application/zip") })
        {
            var rejected = await UploadRawAsync(token, name, mime, "file", [1], client);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            Assert.Equal("文件扩展名与 MIME 类型不匹配", (await rejected.ReadApiResponseAsync<MediaItemResponse>())?.Message);
        }

        var accepted = await UploadRawAsync(token, "archive.ZIP", "application/x-zip-compressed", "file", [80, 75, 5, 6], client);
        accepted.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Upload_SvgWithInvalidDeclaredDimensions_Returns400()
    {
        var token = await LoginAsAdminAsync();
        foreach (var attributes in new[] { "viewBox='0 0 2147483647.1 8'", "width='20' height='8' viewBox='0 0 1e400 8'", "width='0' height='8' viewBox='0 0 20 8'", "height='-1px'" })
        {
            var response = await UploadRawAsync(token, "invalid.svg", "image/svg+xml", "file", Encoding.UTF8.GetBytes($"<svg {attributes}/>"));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("图片内容无效", (await response.ReadApiResponseAsync<MediaItemResponse>())?.Message);
        }
    }

    [Fact]
    public async Task Upload_SvgWithInvalidLegacyDuplicate_Returns400()
    {
        var token = await LoginAsAdminAsync();
        var bytes = Encoding.UTF8.GetBytes("<svg viewBox='0 0 0 20'/>");
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AdminDbContext>();
        db.MediaResources.Add(new MediaResourceEntity
        {
            PublicId = Guid.NewGuid().ToString("N"),
            OriginalFileName = "legacy.svg",
            StoredFileName = "legacy.svg",
            ContentType = "image/svg+xml",
            SizeBytes = bytes.Length,
            Sha256Hash = Convert.ToHexStringLower(SHA256.HashData(bytes)),
            Width = 0,
            Height = 20
        });
        await db.SaveChangesAsync();

        var response = await UploadRawAsync(token, "legacy.svg", "image/svg+xml", "file", bytes);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("图片内容无效", (await response.ReadApiResponseAsync<MediaItemResponse>())?.Message);
    }

    [Fact]
    public async Task Upload_SvgWithSpaceBeforePx_UsesViewBoxAndAllowsReuse()
    {
        var token = await LoginAsAdminAsync();
        var bytes = Encoding.UTF8.GetBytes("<svg width='Infinity px' height='10' viewBox='0 0 20 10'/>");
        var response = await UploadRawAsync(token, "fallback.svg", "image/svg+xml", "file", bytes);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var media = (await response.ReadApiResponseAsync<MediaItemResponse>())?.Data;
        Assert.NotNull(media);
        Assert.Equal(20, media.Width);
        Assert.Equal(10, media.Height);

        var duplicate = await UploadRawAsync(token, "repeat.svg", "image/svg+xml", "file", bytes);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Equal(media.Id, (await duplicate.ReadApiResponseAsync<DuplicateMediaResponse>())?.Data?.Existing.Id);
    }

    [Fact]
    public async Task Upload_LosslessWebp_ReportsRealDimensions()
    {
        var token = await LoginAsAdminAsync();

        // A real 100x100 lossless file (cwebp -lossless on a solid-color image): RIFF header, then one VP8L
        // chunk whose 0x2F signature byte is followed by width - 1 and height - 1 as 14-bit little-endian fields.
        byte[] bytes =
        [
            0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
            0x56, 0x50, 0x38, 0x4c, 0x17, 0x00, 0x00, 0x00, 0x2f, 0x63, 0xc0, 0x18,
            0x00, 0x07, 0xd0, 0xc5, 0x82, 0x54, 0xa9, 0xff, 0x61, 0x00, 0x12, 0xc2,
            0xff, 0xfd, 0x52, 0x44, 0xff, 0x53, 0x89, 0x00,
        ];

        var media = await UploadAsync(token, "lossless.webp", "image/webp", bytes);

        Assert.Equal(100, media.Width);
        Assert.Equal(100, media.Height);
        var detail = await _client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/media/{media.Id}", token));
        var detailBody = await detail.ReadApiResponseAsync<MediaDetailResponse>();
        Assert.Equal(100, detailBody?.Data?.Width);
        Assert.Equal(100, detailBody?.Data?.Height);
    }

    [Fact]
    public async Task Upload_FileNameOver255_Returns400AndStoresNothing()
    {
        var token = await LoginAsAdminAsync();
        Directory.CreateDirectory(_factory.MediaRootPath);
        var listBefore = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/media?page=1&pageSize=1", token));
        var totalBefore = (await listBefore.ReadApiResponseAsync<PagedResponse<MediaItemResponse>>())!.Data!.Total;
        var fileCount = Directory.GetFiles(_factory.MediaRootPath, "*", SearchOption.AllDirectories).Length;

        // 252 letters plus ".png" is 256 UTF-16 code units, the first length over the limit.
        var response = await UploadRawAsync(token, new string('a', 252) + ".png", "image/png", "file", FakePngBytes("long-file-name"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var body = await response.ReadApiResponseAsync<MediaItemResponse>();
        Assert.NotNull(body);
        Assert.Contains("文件名长度不能超过 255", body.Message);
        Assert.Equal(fileCount, Directory.GetFiles(_factory.MediaRootPath, "*", SearchOption.AllDirectories).Length);
        var listAfter = await _client.SendAsync(AuthRequest(HttpMethod.Get, "/api/media?page=1&pageSize=1", token));
        Assert.Equal(totalBefore, (await listAfter.ReadApiResponseAsync<PagedResponse<MediaItemResponse>>())!.Data!.Total);
    }

    [Fact]
    public async Task GetMediaById_ReturnsProductionMetadataAndReferences()
    {
        var token = await LoginAsAdminAsync();
        var logo = await UploadAsync(token, "detail-logo.png", "image/png", FakePngBytes("detail-logo"), "logo");
        await UpdateSettingsAsync(token, new SettingEntry("site.logo", logo.Url));

        var response = await _client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/media/{logo.Id}", token));

        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<MediaDetailResponse>();
        Assert.NotNull(body?.Data);
        Assert.Equal("Local", body.Data.StorageProvider);
        Assert.False(string.IsNullOrWhiteSpace(body.Data.Sha256Hash));
        Assert.Contains(body.Data.References, reference => reference.ReferenceType == "site.logo");

        await UpdateSettingsAsync(token, new SettingEntry("site.logo", ""));
        var cleanup = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{logo.Id}", token));
        cleanup.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task ForceDeleteReferencedSiteLogo_ClearsReferenceAndPublishesEvent()
    {
        var token = await LoginAsAdminAsync();
        var media = await UploadAsync(token, "force-logo.png", "image/png", FakePngBytes("force-logo"), "logo");
        await UpdateSettingsAsync(token, new SettingEntry("site.logo", media.Url));
        StubEventPublisher.Clear();

        var deleted = await _client.SendAsync(AuthRequest(HttpMethod.Delete, $"/api/media/{media.Id}?force=true", token));

        deleted.EnsureSuccessStatusCode();
        var setting = await GetSettingAsync(token, "site.logo");
        Assert.Equal(string.Empty, setting.Value);
        var published = Assert.Single(StubEventPublisher.PublishedEvents, item =>
            item.StreamName == EventBusConstants.AdminStream &&
            item.Envelope.EventType == "admin.media.delete.forced");
        Assert.Equal(1, published.Envelope.Data["referenceCount"]);
    }

    [Fact]
    public async Task BatchForceDeleteReferencedAvatar_ClearsUserAvatar()
    {
        var token = await LoginAsAdminAsync();
        var avatar = await UploadAsync(token, "force-avatar.png", "image/png", FakePngBytes("force-avatar"), "avatar");
        var admin = await GetAdminUserAsync(token);
        await UpdateUserAvatarAsync(token, admin.Id, avatar.Id);

        var request = AuthRequest(HttpMethod.Post, "/api/media/batch-delete", token);
        request.Content = JsonContent.Create(new BatchDeleteMediaRequest([avatar.Id], Force: true));
        var response = await _client.SendAsync(request);

        response.EnsureSuccessStatusCode();
        var updatedAdmin = await GetAdminUserAsync(token);
        Assert.Null(updatedAdmin.AvatarMediaId);
        var published = Assert.Single(StubEventPublisher.PublishedEvents, item =>
            item.Envelope.EventType == "admin.media.delete.forced");
        Assert.Equal(1, published.Envelope.Data["referenceCount"]);
    }

    [Fact]
    public async Task CleanupOrphanMedia_DryRunAndExecute()
    {
        var token = await LoginAsAdminAsync();
        Directory.CreateDirectory(_factory.MediaRootPath);
        var known = await UploadAsync(token, "cleanup-known.png", "image/png", FakePngBytes("cleanup-known"));
        var orphanName = $"orphan-{Guid.NewGuid():N}.txt";
        var orphanPath = Path.Combine(_factory.MediaRootPath, orphanName);
        await File.WriteAllTextAsync(orphanPath, "orphan media file");

        var dryRun = AuthRequest(HttpMethod.Post, "/api/media/orphans/cleanup", token);
        dryRun.Content = JsonContent.Create(new MediaOrphanCleanupRequest(DryRun: true));
        var dryRunResponse = await _client.SendAsync(dryRun);

        dryRunResponse.EnsureSuccessStatusCode();
        var dryRunBody = await dryRunResponse.ReadApiResponseAsync<MediaOrphanCleanupResponse>();
        Assert.NotNull(dryRunBody?.Data);
        // Other tests in this class share the media root, so the exact count is not stable.
        Assert.Contains(dryRunBody.Data.Items, item => item.StoredFileName == orphanName);
        Assert.DoesNotContain(dryRunBody.Data.Items, item => item.StoredFileName.StartsWith(known.PublicId, StringComparison.Ordinal));
        Assert.Equal(dryRunBody.Data.Items.Length, dryRunBody.Data.MatchedCount);
        Assert.Equal(0, dryRunBody.Data.DeletedCount);
        Assert.True(File.Exists(orphanPath));

        var execute = AuthRequest(HttpMethod.Post, "/api/media/orphans/cleanup", token);
        execute.Content = JsonContent.Create(new MediaOrphanCleanupRequest(DryRun: false));
        var executeResponse = await _client.SendAsync(execute);

        executeResponse.EnsureSuccessStatusCode();
        var executeBody = await executeResponse.ReadApiResponseAsync<MediaOrphanCleanupResponse>();
        Assert.NotNull(executeBody?.Data);
        Assert.Contains(executeBody.Data.Items, item => item.StoredFileName == orphanName);
        Assert.Equal(executeBody.Data.Items.Length, executeBody.Data.MatchedCount);
        Assert.Equal(executeBody.Data.MatchedCount, executeBody.Data.DeletedCount);
        Assert.False(File.Exists(orphanPath));
        Assert.True(File.Exists(Path.Combine(_factory.MediaRootPath, known.PublicId + ".png")), "Cleanup must keep registered files");
    }

    [Fact]
    public async Task CleanupOrphanMedia_KeepsInFlightUpload()
    {
        using var factory = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IMediaStorageProvider>();
            services.AddSingleton<PausingStorage>(provider => new(
                ActivatorUtilities.CreateInstance<LocalMediaStorageProvider>(provider)));
            services.AddSingleton<IMediaStorageProvider>(provider => provider.GetRequiredService<PausingStorage>());
        }));
        using var client = factory.CreateClient();
        var storage = factory.Services.GetRequiredService<PausingStorage>();
        var token = (await LoginAsAdminAsync(client)).Data!.Token!;

        using var form = new MultipartFormDataContent();
        // 同一测试类共用数据库，上传入口按内容哈希查重，这里用其他用例没有的字节。
        var file = new ByteArrayContent([0xEF, 0xBE, 0xAD, 0xDE, 0x21]);
        file.Headers.ContentType = new MediaTypeHeaderValue("text/plain");
        form.Add(file, "file", "in-flight.txt");
        var uploadRequest = AuthRequest(HttpMethod.Post, "/api/media", token);
        uploadRequest.Content = form;
        var uploadTask = client.SendAsync(uploadRequest);
        try
        {
            var (name, write) = await storage.PendingWrite.Task.WaitAsync(TimeSpan.FromSeconds(10));
            var path = Path.Combine(_factory.MediaRootPath, name);
            Assert.False(File.Exists(path));
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AdminDbContext>();
            Assert.True(await db.MediaResources.AnyAsync(media => media.StoredFileName == name));

            await write();
            File.SetLastWriteTimeUtc(path, DateTime.UtcNow.AddMinutes(-2));
            using var cleanupRequest = AuthRequest(HttpMethod.Post, "/api/media/orphans/cleanup", token);
            cleanupRequest.Content = JsonContent.Create(new MediaOrphanCleanupRequest(DryRun: false));
            using var cleanupResponse = await client.SendAsync(cleanupRequest);
            cleanupResponse.EnsureSuccessStatusCode();
            var cleanup = await cleanupResponse.ReadApiResponseAsync<MediaOrphanCleanupResponse>();
            Assert.DoesNotContain(cleanup!.Data!.Items, item => item.StoredFileName == name);
            Assert.True(File.Exists(path));
        }
        finally
        {
            storage.AllowUploadToContinue.TrySetResult();
        }

        using var uploadResponse = await uploadTask;
        Assert.Equal(HttpStatusCode.Created, uploadResponse.StatusCode);
        var media = (await uploadResponse.ReadApiResponseAsync<MediaItemResponse>())?.Data;
        Assert.NotNull(media);
        using var content = await client.GetAsync(media.Url);
        Assert.Equal(HttpStatusCode.OK, content.StatusCode);
        Assert.Equal(await file.ReadAsByteArrayAsync(), await content.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task UserAvatarUrl_MatchesMediaUrlWhenPublicBaseUrlIsSet()
    {
        using var factory = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.Configure<MediaOptions>(options =>
            {
                options.PublicBaseUrl = "https://media.example.test";
            })));
        using var client = factory.CreateClient();
        var token = (await LoginAsAdminAsync(client)).Data!.Token!;

        var upload = await UploadRawAsync(
            token, "public-base-avatar.png", "image/png", "avatar", FakePngBytes("public-base-avatar"), client);
        upload.EnsureSuccessStatusCode();
        var uploaded = (await upload.ReadApiResponseAsync<MediaItemResponse>())?.Data;
        Assert.NotNull(uploaded);

        var adminResponse = await client.SendAsync(AuthRequest(HttpMethod.Get, "/api/users?keyword=admin&pageSize=100", token));
        adminResponse.EnsureSuccessStatusCode();
        var admin = Assert.Single(
            (await adminResponse.ReadApiResponseAsync<PagedResponse<UserItemResponse>>())!.Data!.Items,
            user => user.Username == "admin");

        var update = AuthRequest(HttpMethod.Put, $"/api/users/{admin.Id}", token);
        update.Content = JsonContent.Create(new { avatarMediaId = uploaded.Id });
        var updateResponse = await client.SendAsync(update);
        updateResponse.EnsureSuccessStatusCode();
        var updated = (await updateResponse.ReadApiResponseAsync<UserItemResponse>())?.Data;

        var detailResponse = await client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/media/{uploaded.Id}", token));
        detailResponse.EnsureSuccessStatusCode();
        var detail = (await detailResponse.ReadApiResponseAsync<MediaDetailResponse>())?.Data;

        var listResponse = await client.SendAsync(AuthRequest(HttpMethod.Get, "/api/media?keyword=public-base-avatar", token));
        listResponse.EnsureSuccessStatusCode();
        var listedMedia = Assert.Single(
            (await listResponse.ReadApiResponseAsync<PagedResponse<MediaItemResponse>>())!.Data!.Items,
            item => item.Id == uploaded.Id);

        var byIdResponse = await client.SendAsync(AuthRequest(HttpMethod.Get, $"/api/users/{admin.Id}", token));
        byIdResponse.EnsureSuccessStatusCode();
        var byId = (await byIdResponse.ReadApiResponseAsync<UserItemResponse>())?.Data;

        var usersResponse = await client.SendAsync(AuthRequest(HttpMethod.Get, "/api/users?keyword=admin&pageSize=100", token));
        usersResponse.EnsureSuccessStatusCode();
        var listedUser = Assert.Single(
            (await usersResponse.ReadApiResponseAsync<PagedResponse<UserItemResponse>>())!.Data!.Items,
            user => user.Id == admin.Id);

        var expected = $"https://media.example.test/api/media/{uploaded.PublicId}/content";
        Assert.Equal(expected, uploaded.Url);
        Assert.Equal(expected, detail!.Url);
        Assert.Equal(expected, listedMedia.Url);
        Assert.Equal(expected, updated!.AvatarUrl);
        Assert.Equal(expected, byId!.AvatarUrl);
        Assert.Equal(expected, listedUser.AvatarUrl);
    }

    private sealed class PausingStorage(LocalMediaStorageProvider localStorage) : IMediaStorageProvider
    {
        public TaskCompletionSource<(string Name, Func<Task> Write)> PendingWrite { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource AllowUploadToContinue { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public string ProviderName => localStorage.ProviderName;

        public Task SaveAsync(Stream stream, string storedFileName, CancellationToken ct)
        {
            PendingWrite.SetResult((storedFileName, () => localStorage.SaveAsync(stream, storedFileName, ct)));
            return AllowUploadToContinue.Task.WaitAsync(TimeSpan.FromSeconds(20), ct);
        }

        public Task<Stream> OpenReadAsync(string storedFileName, CancellationToken ct) => localStorage.OpenReadAsync(storedFileName, ct);

        public Task DeleteAsync(string storedFileName, CancellationToken ct) => localStorage.DeleteAsync(storedFileName, ct);

        public Task<IReadOnlyList<StoredMediaFileInfo>> ListAsync(CancellationToken ct) => localStorage.ListAsync(ct);
    }

    private static async Task<ApiResponse<LoginResponse>> LoginAsAdminAsync(HttpClient client)
    {
        using var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
        response.EnsureSuccessStatusCode();
        return (await response.ReadApiResponseAsync<LoginResponse>())!;
    }

    private async Task<string> LoginAsAdminAsync()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin123"));
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<LoginResponse>();
        Assert.NotNull(body?.Data);
        Assert.False(string.IsNullOrWhiteSpace(body.Data.Token));
        return body.Data.Token!;
    }

    private async Task<MediaItemResponse> UploadAsync(
        string token,
        string fileName,
        string contentType,
        byte[] bytes,
        string? usage = null)
    {
        var response = await UploadRawAsync(token, fileName, contentType, usage, bytes);
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<MediaItemResponse>();
        Assert.NotNull(body?.Data);
        return body.Data;
    }

    private async Task<HttpResponseMessage> UploadRawAsync(
        string token,
        string fileName,
        string contentType,
        string? usage,
        byte[] bytes,
        HttpClient? client = null)
    {
        using var form = new MultipartFormDataContent();
        var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        form.Add(content, "file", fileName);
        if (usage is not null)
        {
            form.Add(new StringContent(usage), "usage");
        }

        var request = AuthRequest(HttpMethod.Post, "/api/media", token);
        request.Content = form;
        return await (client ?? _client).SendAsync(request);
    }

    private async Task UpdateSettingsAsync(string token, SettingEntry entry)
    {
        var request = AuthRequest(HttpMethod.Put, "/api/settings", token);
        request.Content = JsonContent.Create(new UpdateSettingsRequest([entry]));
        var response = await _client.SendAsync(request);
        response.EnsureSuccessStatusCode();
    }

    private async Task<SettingItemResponse> GetSettingAsync(string token, string key)
    {
        var request = AuthRequest(HttpMethod.Get, $"/api/settings/{key}", token);
        var response = await _client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<SettingItemResponse>();
        Assert.NotNull(body?.Data);
        return body.Data;
    }

    private async Task<UserItemResponse> GetAdminUserAsync(string token)
    {
        var request = AuthRequest(HttpMethod.Get, "/api/users?keyword=admin", token);
        var response = await _client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        var body = await response.ReadApiResponseAsync<PagedResponse<UserItemResponse>>();
        Assert.NotNull(body?.Data);
        return Assert.Single(body.Data.Items, u => u.Username == "admin");
    }

    private async Task UpdateUserAvatarAsync(string token, int userId, int avatarMediaId)
    {
        var request = AuthRequest(HttpMethod.Put, $"/api/users/{userId}", token);
        request.Content = JsonContent.Create(new { avatarMediaId });
        var response = await _client.SendAsync(request);
        response.EnsureSuccessStatusCode();
    }

    private static HttpRequestMessage AuthRequest(HttpMethod method, string url, string token)
    {
        var request = new HttpRequestMessage(method, url);
        request.Headers.Add("X-Token", token);
        return request;
    }

    private static byte[] FakePngBytes(string seed)
    {
        return [0x89, 0x50, 0x4e, 0x47, .. Encoding.UTF8.GetBytes(seed)];
    }
}
