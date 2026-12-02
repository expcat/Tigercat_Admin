using Microsoft.EntityFrameworkCore;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Cache;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.EventBus;
using Tigercat.Admin.Api.Media;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.Endpoints;

public class SettingsEndpoints : IEndpointDefinition
{
    private static SettingItemResponse ToSettingItemResponse(Data.Entities.SystemSettingEntity setting)
    {
        var defaultValue = DbInitializer.DefaultSettingValues.TryGetValue(setting.Key, out var value)
            ? value
            : setting.Value;

        return new SettingItemResponse(
            setting.Id,
            setting.Key,
            setting.Value,
            defaultValue,
            setting.Description,
            setting.CreatedAt,
            setting.UpdatedAt);
    }

    public void DefineEndpoints(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/settings")
            .WithTags("Settings");

        group.MapGet("", GetSettings)
            .RequirePermission("setting:view")
            .WithName("GetSettings");

        group.MapPut("", UpdateSettings)
            .RequirePermission("setting:edit")
            .WithName("UpdateSettings");

        group.MapGet("/{key}", GetSettingByKey)
            .RequirePermission("setting:view")
            .WithName("GetSettingByKey");
    }

    /// <summary>
    /// GET /api/settings — 获取所有系统设置
    /// </summary>
    private static async Task<IResult> GetSettings(
        AdminDbContext db,
        ICacheService cache,
        CancellationToken ct)
    {
        var settings = await LoadAllSettingsAsync(db, cache, ct);
        return Results.Json(
            ApiResult.Ok(settings),
            AppJsonContext.Default.ApiResponseSettingItemResponseArray);
    }

    /// <summary>
    /// GET /api/settings/{key} — 按 Key 获取单个设置
    /// </summary>
    private static async Task<IResult> GetSettingByKey(
        string key,
        AdminDbContext db,
        ICacheService cache,
        CancellationToken ct)
    {
        var settings = await LoadAllSettingsAsync(db, cache, ct);
        var setting = settings.FirstOrDefault(item =>
            string.Equals(item.Key, key, StringComparison.Ordinal));

        if (setting is null)
        {
            return Results.Json(
                ApiResult.Fail<SettingItemResponse>("设置项不存在", 404),
                AppJsonContext.Default.ApiResponseSettingItemResponse,
                statusCode: 404);
        }

        return Results.Json(
            ApiResult.Ok(setting),
            AppJsonContext.Default.ApiResponseSettingItemResponse);
    }

    private static async Task<SettingItemResponse[]> LoadAllSettingsAsync(
        AdminDbContext db,
        ICacheService cache,
        CancellationToken ct)
    {
        var settings = await cache.GetOrSetAsync(
            CacheKeys.SettingsAll,
            async token =>
            {
                var items = await db.SystemSettings
                    .AsNoTracking()
                    .OrderBy(s => s.Key)
                    .ToArrayAsync(token);
                return items.Select(ToSettingItemResponse).ToArray();
            },
            SettingsCache.Ttl,
            ct);

        return settings ?? [];
    }

    private const int MaxValueLength = 2000;

    // 种子里取值为布尔的 Key 只有 auth.requireComplexPassword 和 theme.compactMode（见 DbInitializer.SeedSettings），Mock 用同一份键集合。
    // bool.TryParse 忽略大小写和首尾空白，读回时按同一规则解析，保存去掉这些差异后的值。
    private static string NormalizeSettingValue(string key, string value) =>
        (key is AuthPolicySettings.RequireComplexPasswordKey or "theme.compactMode") && bool.TryParse(value, out var flag)
            ? (flag ? "true" : "false")
            : value;

    /// <summary>
    /// PUT /api/settings — 批量更新设置（仅更新已存在的 Key）
    /// </summary>
    private static async Task<IResult> UpdateSettings(
        UpdateSettingsRequest request,
        AdminDbContext db,
        ICacheService cache,
        IMediaReferenceService mediaReferenceService,
        IEventPublisher eventPublisher,
        HttpContext httpContext,
        CancellationToken ct)
    {
        if (request.Settings is null || request.Settings.Length == 0)
        {
            return Results.Json(
                ApiResult.Fail<SettingItemResponse[]>("设置项不能为空", 400),
                AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                statusCode: 400);
        }

        // Validate each entry
        foreach (var entry in request.Settings)
        {
            if (entry is null || string.IsNullOrWhiteSpace(entry.Key))
            {
                return Results.Json(
                    ApiResult.Fail<SettingItemResponse[]>("设置项 Key 不能为空", 400),
                    AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                    statusCode: 400);
            }

            if (entry.Value is null)
            {
                return Results.Json(
                    ApiResult.Fail<SettingItemResponse[]>($"设置项 '{entry.Key}' 的 Value 不能为 null", 400),
                    AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                    statusCode: 400);
            }

            if (entry.Value.Length > MaxValueLength)
            {
                return Results.Json(
                    ApiResult.Fail<SettingItemResponse[]>($"设置项 '{entry.Key}' 的 Value 长度不能超过 {MaxValueLength}", 400),
                    AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                    statusCode: 400);
            }

            var key = entry.Key.Trim();
            var valueError = AuthPolicySettings.ValidateSettingValue(key, entry.Value)
                ?? AuditEndpoints.ValidateRetentionSettingValue(key, entry.Value);
            if (valueError is not null)
            {
                return Results.Json(
                    ApiResult.Fail<SettingItemResponse[]>(valueError, 400),
                    AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                    statusCode: 400);
            }
        }

        // Normalize keys: trim + deduplicate (last-write-wins for duplicate keys).
        // Key 的匹配区分大小写，与 AuthPolicySettings 的精确 switch 一致，变体 Key 不能绕过 auth.* 的校验。
        var normalized = request.Settings
            .Select(s => new SettingEntry(s.Key.Trim(), s.Value))
            .GroupBy(s => s.Key, StringComparer.Ordinal)
            .Select(g => g.Last())
            .ToList();

        var keys = normalized.Select(s => s.Key).ToList();
        var entities = await db.SystemSettings
            .Where(s => keys.Contains(s.Key))
            .ToListAsync(ct);

        var entityMap = entities.ToDictionary(e => e.Key, StringComparer.Ordinal);
        var notFound = keys.Where(k => !entityMap.ContainsKey(k)).ToList();

        if (notFound.Count > 0)
        {
            return Results.Json(
                ApiResult.Fail<SettingItemResponse[]>($"以下设置项不存在: {string.Join(", ", notFound)}", 404),
                AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                statusCode: 404);
        }

        var logoEntry = normalized.FirstOrDefault(s => string.Equals(s.Key, "site.logo", StringComparison.Ordinal));
        if (logoEntry is not null)
        {
            var publicId = MediaUrl.TryGetPublicId(logoEntry.Value);
            if (publicId is not null)
            {
                var logoMedia = await db.MediaResources
                    .FirstOrDefaultAsync(m => m.PublicId == publicId && m.DeletedAt == null, ct);
                if (logoMedia is null)
                {
                    return Results.Json(
                        ApiResult.Fail<SettingItemResponse[]>("站点 Logo 媒体资源不存在", 400),
                        AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                        statusCode: 400);
                }

                if (!MediaFileRules.IsImageContentType(logoMedia.ContentType))
                {
                    return Results.Json(
                        ApiResult.Fail<SettingItemResponse[]>("站点 Logo 只能使用图片媒体资源", 400),
                        AppJsonContext.Default.ApiResponseSettingItemResponseArray,
                        statusCode: 400);
                }
            }
        }

        foreach (var entry in normalized)
        {
            var entity = entityMap[entry.Key];
            entity.Value = NormalizeSettingValue(entry.Key, entry.Value);
            entity.UpdatedAt = DateTime.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        await SettingsCache.InvalidateAsync(cache, ct);

        if (logoEntry is not null)
        {
            await mediaReferenceService.SyncSiteLogoReferenceAsync(logoEntry.Value, ct);
        }

        await eventPublisher.PublishAsync(
            EventEnvelope.Create(
                "admin.setting.updated",
                new Dictionary<string, object?>
                {
                    ["changedKeys"] = normalized.Select(s => s.Key).ToArray(),
                    ["operator"] = httpContext.GetOperatorUsername()
                },
                httpContext.TraceIdentifier),
            EventBusConstants.AdminStream,
            ct);

        var updated = entities
            .OrderBy(s => s.Key)
            .Select(ToSettingItemResponse)
            .ToArray();

        return Results.Json(
            ApiResult.Ok(updated),
            AppJsonContext.Default.ApiResponseSettingItemResponseArray);
    }
}
