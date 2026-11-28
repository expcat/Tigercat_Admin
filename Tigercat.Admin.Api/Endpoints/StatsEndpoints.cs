using Microsoft.EntityFrameworkCore;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Data.Entities;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.Endpoints;

public class StatsEndpoints : IEndpointDefinition
{
    /// <summary>Default number of days for the trend query.</summary>
    internal const int DefaultTrendDays = 7;

    /// <summary>Maximum allowed days for the trend query.</summary>
    private const int MaxTrendDays = 90;

    public void DefineEndpoints(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/stats")
            .WithTags("Stats");

        group.MapGet("/overview", GetOverview)
            .RequireLogin()
            .WithName("StatsOverview");

        group.MapGet("/trend", GetTrend)
            .RequireLogin()
            .WithName("StatsTrend");
    }

    // GET /api/stats/overview
    private static async Task<IResult> GetOverview(
        AdminDbContext db,
        CancellationToken ct)
    {
        var data = await QueryOverviewAsync(db, ct);

        return Results.Json(
            ApiResult.Ok(data),
            AppJsonContext.Default.ApiResponseStatsOverviewResponse);
    }

    // Shared with GET /api/export/overview, which writes the same figures to a file.
    internal static async Task<StatsOverviewResponse> QueryOverviewAsync(AdminDbContext db, CancellationToken ct)
    {
        var totalUsers = await db.Users.AsNoTracking().CountAsync(ct);
        var activeUsers = await db.Users.AsNoTracking().CountAsync(u => u.Status == UserStatus.Active, ct);
        var disabledUsers = totalUsers - activeUsers;
        var totalRoles = await db.Roles.AsNoTracking().CountAsync(ct);
        var totalPermissions = await db.Permissions.AsNoTracking().CountAsync(ct);

        return new StatsOverviewResponse(
            totalUsers,
            activeUsers,
            disabledUsers,
            totalRoles,
            totalPermissions);
    }

    // GET /api/stats/trend?days=7
    private static async Task<IResult> GetTrend(
        int? days,
        AdminDbContext db,
        CancellationToken ct)
    {
        var points = await QueryTrendAsync(db, days ?? DefaultTrendDays, ct);

        var data = new StatsTrendResponse(points);
        return Results.Json(
            ApiResult.Ok(data),
            AppJsonContext.Default.ApiResponseStatsTrendResponse);
    }

    // Shared with GET /api/export/overview.
    internal static async Task<TrendPointResponse[]> QueryTrendAsync(AdminDbContext db, int days, CancellationToken ct)
    {
        var d = Math.Clamp(days, 1, MaxTrendDays);
        var startDate = DateTime.UtcNow.Date.AddDays(-d + 1);
        var endDateExclusive = startDate.AddDays(d);

        // Aggregate in the database and restrict to the requested date range
        var grouped = await db.Users
            .AsNoTracking()
            .Where(u => u.CreatedAt >= startDate && u.CreatedAt < endDateExclusive)
            .GroupBy(u => u.CreatedAt.Date)
            .Select(g => new { Date = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Date, x => x.Count, ct);

        // Fill all dates in the range (including zero-count days)
        var points = new TrendPointResponse[d];
        for (var i = 0; i < d; i++)
        {
            var date = startDate.AddDays(i);
            grouped.TryGetValue(date, out var count);
            points[i] = new TrendPointResponse(date.ToString("yyyy-MM-dd"), count);
        }

        return points;
    }
}
