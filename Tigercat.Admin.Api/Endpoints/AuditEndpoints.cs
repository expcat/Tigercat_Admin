using System.Globalization;
using System.Text.Json;
using FreeRedis;
using Microsoft.EntityFrameworkCore;
using StackExchange.Redis;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Cache;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Data.Entities;
using Tigercat.Admin.Api.EventBus;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.Endpoints;

public class AuditEndpoints : IEndpointDefinition
{
    private static readonly string[] AuditStreams = [EventBusConstants.AuthStream, EventBusConstants.AdminStream];
    private static readonly JsonSerializerOptions SerializerOptions = AppJsonContext.CreateSerializerOptions();
    private const int DefaultPageSize = 30;
    private const int MaxPageSize = 100;
    private const int MaxSearchWindow = 1000;
    private const string RetentionSettingKey = "ops.auditRetentionDays";
    private const int MinRetentionDays = 1;
    private const int MaxRetentionDays = 3650;
    private const int DefaultRetentionDays = 90;
    private const string RetentionRangeMessage = "审计日志保留天数需在 1-3650 之间";

    public void DefineEndpoints(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/audit-logs")
            .WithTags("Audit");

        group.MapGet("", GetAuditLogs)
            .RequirePermission("audit:view")
            .WithName("GetAuditLogs");

        group.MapPost("/retention/cleanup", CleanupRetention)
            .RequirePermission("setting:edit")
            .WithName("CleanupAuditRetention");

        group.MapGet("/{id}", GetAuditLog)
            .RequirePermission("audit:view")
            .WithName("GetAuditLog");

        group.MapGet("/export", ExportAuditLogs)
            .RequirePermission("audit:export")
            .WithName("ExportAuditLogs");

        group.MapGet("/retention-policy", GetRetentionPolicy)
            .RequirePermission("audit:view")
            .WithName("GetAuditRetentionPolicy");

        group.MapPut("/retention-policy", UpdateRetentionPolicy)
            .RequirePermission("setting:edit")
            .WithName("UpdateAuditRetentionPolicy");
    }

    private static Task<IResult> GetAuditLogs(
        int? page,
        int? pageSize,
        string? category,
        string? eventType,
        string? actor,
        string? keyword,
        DateTime? from,
        DateTime? to,
        IServiceProvider services,
        CancellationToken ct)
    {
        var p = Math.Max(page ?? 1, 1);
        var ps = Math.Clamp(pageSize ?? DefaultPageSize, 1, MaxPageSize);
        var result = TryLoadAuditLogs(services, MaxSearchWindow, ct);
        if (result.Error is not null)
        {
            return Task.FromResult(result.Error);
        }

        var filtered = ApplyFilters(result.Items, category, eventType, actor, keyword, from, to).ToArray();
        var items = filtered
            .Skip((int)Math.Min((long)(p - 1) * ps, int.MaxValue))
            .Take(ps)
            .ToArray();

        return Task.FromResult<IResult>(Results.Json(
            ApiResult.Ok(new PagedResponse<AuditLogItemResponse>(items, filtered.Length, p, ps)),
            AppJsonContext.Default.ApiResponsePagedResponseAuditLogItemResponse));
    }

    private static Task<IResult> GetAuditLog(string id, IServiceProvider services, CancellationToken ct)
    {
        var result = TryLoadAuditLogs(services, MaxSearchWindow, ct);
        if (result.Error is not null)
        {
            return Task.FromResult(result.Error);
        }

        var item = result.Items.FirstOrDefault(item => item.Id == id);
        if (item is null)
        {
            return Task.FromResult<IResult>(Results.Json(
                ApiResult.Fail<AuditLogItemResponse>("审计日志不存在", 404),
                AppJsonContext.Default.ApiResponseAuditLogItemResponse,
                statusCode: 404));
        }

        return Task.FromResult<IResult>(Results.Json(
            ApiResult.Ok(item),
            AppJsonContext.Default.ApiResponseAuditLogItemResponse));
    }

    private static Task<IResult> ExportAuditLogs(
        string? format,
        string? fields,
        string? category,
        string? eventType,
        string? actor,
        string? keyword,
        DateTime? from,
        DateTime? to,
        IServiceProvider services,
        CancellationToken ct)
    {
        var fmt = ExportEndpoints.NormalizeFormat(format);
        if (fmt is null)
        {
            return Task.FromResult(ExportEndpoints.InvalidFormatResult());
        }

        var result = TryLoadAuditLogs(services, MaxSearchWindow, ct);
        if (result.Error is not null)
        {
            return Task.FromResult(result.Error);
        }

        var selectedFields = ExportEndpoints.ParseFields(fields, ExportEndpoints.ValidAuditFields);
        var items = ApplyFilters(result.Items, category, eventType, actor, keyword, from, to)
            .Select(item => new ExportAuditLogRow(
                item.Id,
                item.Stream,
                item.Category,
                item.EventType,
                item.OccurredAtUtc.ToString("O"),
                item.TraceId,
                item.Title,
                item.Description,
                item.Actor))
            .ToList();

        return Task.FromResult(ExportEndpoints.BuildExportResult(items, selectedFields, fmt, "audit-logs"));
    }

    private static async Task<IResult> GetRetentionPolicy(AdminDbContext db, CancellationToken ct)
    {
        var setting = await GetRetentionSettingAsync(db, ct);
        return Results.Json(
            ApiResult.Ok(new AuditRetentionPolicyResponse(
                ResolveRetentionDays(setting),
                setting?.UpdatedAt ?? setting?.CreatedAt ?? DateTime.UtcNow)),
            AppJsonContext.Default.ApiResponseAuditRetentionPolicyResponse);
    }

    private static async Task<IResult> UpdateRetentionPolicy(
        UpdateAuditRetentionPolicyRequest request,
        AdminDbContext db,
        ICacheService cache,
        IEventPublisher eventPublisher,
        HttpContext httpContext,
        CancellationToken ct)
    {
        if (request.RetentionDays is < MinRetentionDays or > MaxRetentionDays)
        {
            return Results.Json(
                ApiResult.Fail<AuditRetentionPolicyResponse>(RetentionRangeMessage, 400),
                AppJsonContext.Default.ApiResponseAuditRetentionPolicyResponse,
                statusCode: 400);
        }

        var setting = await db.SystemSettings.FirstOrDefaultAsync(s => s.Key == RetentionSettingKey, ct);
        if (setting is null)
        {
            setting = new SystemSettingEntity
            {
                Key = RetentionSettingKey,
                Value = request.RetentionDays.ToString(CultureInfo.InvariantCulture),
                Description = "审计日志保留天数",
                CreatedAt = DateTime.UtcNow
            };
            db.SystemSettings.Add(setting);
        }
        else
        {
            setting.Value = request.RetentionDays.ToString(CultureInfo.InvariantCulture);
            setting.UpdatedAt = DateTime.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        await SettingsCache.InvalidateAsync(cache, ct);

        await eventPublisher.PublishAsync(
            EventEnvelope.Create(
                "admin.setting.updated",
                new Dictionary<string, object?>
                {
                    ["changedKeys"] = new[] { RetentionSettingKey },
                    ["operator"] = httpContext.GetOperatorUsername()
                },
                httpContext.TraceIdentifier),
            EventBusConstants.AdminStream,
            ct);

        return Results.Json(
            ApiResult.Ok(new AuditRetentionPolicyResponse(request.RetentionDays, DateTime.UtcNow)),
            AppJsonContext.Default.ApiResponseAuditRetentionPolicyResponse);
    }

    private static async Task<IResult> CleanupRetention(
        AuditRetentionCleanupRequest request,
        AdminDbContext db,
        IServiceProvider services,
        IEventPublisher eventPublisher,
        HttpContext httpContext,
        CancellationToken ct)
    {
        var retentionDays = ResolveRetentionDays(await GetRetentionSettingAsync(db, ct));
        var cutoffUtc = DateTime.UtcNow.AddDays(-retentionDays);
        var result = TryCleanupRetention(services, cutoffUtc, request.DryRun, ct);

        if (result.Error is not null)
        {
            return result.Error;
        }

        if (!request.DryRun)
        {
            await eventPublisher.PublishAsync(
                EventEnvelope.Create(
                    "admin.audit.retention.cleaned",
                    new Dictionary<string, object?>
                    {
                        ["retentionDays"] = retentionDays,
                        ["cutoffUtc"] = cutoffUtc,
                        ["matchedCount"] = result.MatchedCount,
                        ["deletedCount"] = result.DeletedCount,
                        ["operator"] = httpContext.GetOperatorUsername()
                    },
                    httpContext.TraceIdentifier),
                EventBusConstants.AdminStream,
                ct);
        }

        return Results.Json(
            ApiResult.Ok(new AuditRetentionCleanupResponse(
                request.DryRun,
                retentionDays,
                cutoffUtc,
                result.MatchedCount,
                result.DeletedCount)),
            AppJsonContext.Default.ApiResponseAuditRetentionCleanupResponse);
    }

    private static (AuditLogItemResponse[] Items, IResult? Error) TryLoadAuditLogs(
        IServiceProvider services,
        int take,
        CancellationToken ct)
    {
        try
        {
            var redis = services.GetService<IRedisClient>();
            if (redis is null)
            {
                return ([], Results.Json(
                    ApiResult.Fail<PagedResponse<AuditLogItemResponse>>("审计日志暂时不可用，请检查 Redis 连接状态", 503),
                    AppJsonContext.Default.ApiResponsePagedResponseAuditLogItemResponse,
                    statusCode: 503));
            }

            return (LoadAuditLogs(redis, take, services.GetRequiredService<ILogger<AuditEndpoints>>(), ct), null);
        }
        catch (Exception ex) when (ex is RedisConnectionException or RedisTimeoutException or FreeRedis.RedisServerException or NotSupportedException)
        {
            return ([], Results.Json(
                ApiResult.Fail<PagedResponse<AuditLogItemResponse>>("审计日志暂时不可用，请检查 Redis 连接状态", 503),
                AppJsonContext.Default.ApiResponsePagedResponseAuditLogItemResponse,
                statusCode: 503));
        }
    }

    private static (int MatchedCount, int DeletedCount, IResult? Error) TryCleanupRetention(
        IServiceProvider services,
        DateTime cutoffUtc,
        bool dryRun,
        CancellationToken ct)
    {
        try
        {
            var redis = services.GetService<IRedisClient>();
            if (redis is null)
            {
                return (0, 0, Results.Json(
                    ApiResult.Fail<AuditRetentionCleanupResponse>("审计日志暂时不可用，请检查 Redis 连接状态", 503),
                    AppJsonContext.Default.ApiResponseAuditRetentionCleanupResponse,
                    statusCode: 503));
            }

            var matched = 0;
            var deleted = 0;

            foreach (var stream in AuditStreams)
            {
                ct.ThrowIfCancellationRequested();
                var ids = LoadExpiredEntryIds(redis, stream, cutoffUtc, ct);
                matched += ids.Length;

                if (!dryRun && ids.Length > 0)
                {
                    deleted += (int)redis.XDel(stream, ids);
                }
            }

            return (matched, deleted, null);
        }
        catch (Exception ex) when (ex is RedisConnectionException or RedisTimeoutException or FreeRedis.RedisServerException or NotSupportedException)
        {
            return (0, 0, Results.Json(
                ApiResult.Fail<AuditRetentionCleanupResponse>("审计日志暂时不可用，请检查 Redis 连接状态", 503),
                AppJsonContext.Default.ApiResponseAuditRetentionCleanupResponse,
                statusCode: 503));
        }
    }

    private static AuditLogItemResponse[] LoadAuditLogs(
        IRedisClient redis,
        int take,
        ILogger logger,
        CancellationToken ct)
    {
        var items = new List<AuditLogItemResponse>();

        foreach (var stream in AuditStreams)
        {
            ct.ThrowIfCancellationRequested();

            var entries = redis.XRevRange(stream, "+", "-", take);
            if (entries is null || entries.Length == 0)
            {
                continue;
            }

            foreach (var entry in entries)
            {
                ct.ThrowIfCancellationRequested();

                var item = TryReadAuditLogItem(entry, stream);
                if (item is null)
                {
                    logger.LogWarning("Skipping invalid audit payload in stream {Stream}, entry {EntryId}.", stream, entry.id);
                    continue;
                }

                items.Add(item);
            }
        }

        return [.. items
            .OrderByDescending(item => item.OccurredAtUtc)
            .Take(take)];
    }

    private static string[] LoadExpiredEntryIds(
        IRedisClient redis,
        string stream,
        DateTime cutoffUtc,
        CancellationToken ct)
    {
        var entries = redis.XRange(stream, "-", "+", MaxSearchWindow);
        if (entries is null || entries.Length == 0)
        {
            return [];
        }

        var ids = new List<string>();
        foreach (var entry in entries)
        {
            ct.ThrowIfCancellationRequested();
            if (DateTimeOffset.TryParse(GetField(entry, "occurredAtUtc"), CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal, out var occurredAt) && occurredAt.UtcDateTime < cutoffUtc)
            {
                ids.Add(entry.id);
            }
        }

        return [.. ids];
    }

    private static IEnumerable<AuditLogItemResponse> ApplyFilters(
        IEnumerable<AuditLogItemResponse> items,
        string? category,
        string? eventType,
        string? actor,
        string? keyword,
        DateTime? from,
        DateTime? to)
    {
        var query = items;

        if (!string.IsNullOrWhiteSpace(category))
        {
            var value = category.Trim();
            query = query.Where(item => string.Equals(item.Category, value, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(eventType))
        {
            var value = eventType.Trim();
            query = query.Where(item => string.Equals(item.EventType, value, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(actor))
        {
            var value = actor.Trim();
            query = query.Where(item => item.Actor?.Contains(value, StringComparison.OrdinalIgnoreCase) == true);
        }

        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var value = keyword.Trim();
            query = query.Where(item =>
                item.Title.Contains(value, StringComparison.OrdinalIgnoreCase) ||
                item.Description.Contains(value, StringComparison.OrdinalIgnoreCase) ||
                item.EventType.Contains(value, StringComparison.OrdinalIgnoreCase));
        }

        if (from.HasValue)
        {
            var value = from.Value.ToUniversalTime();
            query = query.Where(item => item.OccurredAtUtc >= value);
        }

        if (to.HasValue)
        {
            var value = to.Value.ToUniversalTime();
            query = query.Where(item => item.OccurredAtUtc <= value);
        }

        return query;
    }

    private static AuditLogItemResponse? TryReadAuditLogItem(StreamsEntry entry, string stream)
    {
        var payload = GetField(entry, "payload");
        if (string.IsNullOrWhiteSpace(payload))
        {
            return null;
        }

        try
        {
            var envelope = JsonSerializer.Deserialize<EventEnvelope>(payload, SerializerOptions);
            if (envelope?.Data is null || string.IsNullOrWhiteSpace(envelope.EventId) ||
                string.IsNullOrWhiteSpace(envelope.EventType) || envelope.OccurredAtUtc == default)
            {
                return null;
            }

            return ToAuditLogItem(envelope, stream);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException)
        {
            // JsonElement can also reject invalid text when the data fields are materialized.
            return null;
        }
    }

    private static AuditLogItemResponse ToAuditLogItem(EventEnvelope envelope, string stream)
    {
        var sanitizedData = EventDataSanitizer.SanitizeData(envelope.Data);
        var data = sanitizedData.ToDictionary(static pair => pair.Key, static pair => FormatDataValue(pair.Value));
        var actor = data.GetValueOrDefault("operator") ?? data.GetValueOrDefault("username");
        var category = GetCategory(envelope.EventType);
        var (title, description) = BuildContent(envelope.EventType, data);

        return new AuditLogItemResponse(
            envelope.EventId,
            stream,
            category,
            envelope.EventType,
            envelope.OccurredAtUtc,
            envelope.TraceId,
            title,
            description,
            actor,
            data);
    }

    private static (string Title, string Description) BuildContent(
        string eventType,
        IReadOnlyDictionary<string, string?> data)
    {
        var username = data.GetValueOrDefault("username") ?? "未知用户";
        var targetUsername = data.GetValueOrDefault("targetUsername") ?? username;
        var operatorName = data.GetValueOrDefault("operator") ?? "系统";

        return eventType switch
        {
            "auth.user.registered" => ("用户注册", $"{username} 完成了后台账号注册。"),
            "auth.user.login" => ("用户登录", $"{username} 登录后台。"),
            "auth.user.password.changed" => ("修改密码", $"{username} 修改了自己的登录密码。"),
            "auth.user.logout" => ("用户退出", $"{username} 已退出当前登录会话。"),
            "admin.user.created" => ("创建用户", $"{operatorName} 创建了用户 {targetUsername}。"),
            "admin.user.updated" => ("更新用户", $"{operatorName} 更新了用户 {targetUsername} 的资料或角色配置。"),
            "admin.user.deleted" => ("删除用户", $"{operatorName} 删除了用户 {targetUsername}。"),
            "admin.user.batch.deleted" => (
                "批量删除用户",
                $"{operatorName} 批量删除了 {data.GetValueOrDefault("deletedCount") ?? "0"} 个用户。"),
            "admin.user.batch.status.updated" => (
                "批量更新用户状态",
                $"{operatorName} 批量更新了 {data.GetValueOrDefault("updatedCount") ?? "0"} 个用户状态。"),
            "admin.user.password.reset" => ("重置用户密码", $"{operatorName} 重置了用户 {targetUsername} 的登录密码。"),
            "admin.task.created" => ("创建运维任务", $"{operatorName} 创建了任务 {data.GetValueOrDefault("title") ?? "未命名任务"}。"),
            "admin.task.updated" => ("更新运维任务", $"{operatorName} 更新了任务 {data.GetValueOrDefault("title") ?? "未命名任务"}。"),
            "admin.task.moved" => ("流转运维任务", $"{operatorName} 将任务 {data.GetValueOrDefault("title") ?? "未命名任务"} 从 {data.GetValueOrDefault("fromStatus") ?? "-"} 移动到 {data.GetValueOrDefault("toStatus") ?? "-"}。"),
            "admin.task.completed" => ("完成运维任务", $"{operatorName} 完成了任务 {data.GetValueOrDefault("title") ?? "未命名任务"}。"),
            "admin.setting.updated" => ("更新系统设置", $"{operatorName} 更新了设置 {data.GetValueOrDefault("changedKeys") ?? "系统设置"}。"),
            "admin.audit.retention.cleaned" => (
                "清理审计日志",
                $"{operatorName} 清理了 {data.GetValueOrDefault("deletedCount") ?? "0"} 条过期审计日志。"),
            "admin.media.delete.failed" => (
                "媒体删除失败",
                $"{operatorName} 删除媒体资源失败：{data.GetValueOrDefault("reason") ?? "存在引用或存储异常"}。"),
            _ => (eventType, BuildFallbackDescription(data)),
        };
    }

    private static string BuildFallbackDescription(IReadOnlyDictionary<string, string?> data)
    {
        var parts = data
            .Where(pair => !string.IsNullOrWhiteSpace(pair.Value))
            .Select(pair => $"{pair.Key}: {pair.Value}")
            .ToArray();

        return parts.Length == 0 ? "暂无附加上下文。" : string.Join("；", parts);
    }

    private static string GetCategory(string eventType)
    {
        if (eventType.StartsWith("auth.", StringComparison.OrdinalIgnoreCase))
        {
            return "auth";
        }

        if (eventType.StartsWith("admin.user.", StringComparison.OrdinalIgnoreCase))
        {
            return "user";
        }

        if (eventType.StartsWith("admin.task.", StringComparison.OrdinalIgnoreCase))
        {
            return "task";
        }

        return "system";
    }

    /// <summary>
    /// Validates the value of the retention setting. Returns an error message when the key names
    /// the retention setting and the value is not an allowed number of days, otherwise null.
    /// </summary>
    internal static string? ValidateRetentionSettingValue(string key, string value)
    {
        if (key != RetentionSettingKey)
        {
            return null;
        }

        return TryParseRetentionDays(value, out _) ? null : RetentionRangeMessage;
    }

    private static bool TryParseRetentionDays(string? value, out int days)
    {
        days = 0;

        // int.TryParse accepts trailing NUL characters, which the setting must never contain.
        return value is not null
            && !value.Contains('\0')
            && int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out days)
            && days is >= MinRetentionDays and <= MaxRetentionDays;
    }

    private static Task<SystemSettingEntity?> GetRetentionSettingAsync(AdminDbContext db, CancellationToken ct)
    {
        return db.SystemSettings
            .AsNoTracking()
            .Where(s => s.Key == RetentionSettingKey)
            .FirstOrDefaultAsync(ct);
    }

    private static int ResolveRetentionDays(SystemSettingEntity? setting)
    {
        return TryParseRetentionDays(setting?.Value, out var days) ? days : DefaultRetentionDays;
    }

    private static string? FormatDataValue(object? value)
    {
        return value switch
        {
            null => null,
            JsonElement element => element.ToString(),
            IReadOnlyDictionary<string, object?> => JsonSerializer.Serialize(value, SerializerOptions),
            IDictionary<string, object?> => JsonSerializer.Serialize(value, SerializerOptions),
            System.Collections.IEnumerable enumerable and not string => JsonSerializer.Serialize(enumerable, SerializerOptions),
            DateTime dateTime => dateTime.ToString("O"),
            DateTimeOffset dateTimeOffset => dateTimeOffset.ToString("O"),
            _ => value.ToString(),
        };
    }

    private static string? GetField(StreamsEntry entry, string fieldName)
    {
        var values = entry.fieldValues;
        if (values is null)
        {
            return null;
        }

        for (var i = 0; i + 1 < values.Length; i += 2)
        {
            if (string.Equals(values[i]?.ToString(), fieldName, StringComparison.OrdinalIgnoreCase))
            {
                return values[i + 1]?.ToString();
            }
        }

        return null;
    }
}


