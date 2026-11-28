using Microsoft.EntityFrameworkCore;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.Endpoints;

public class ApprovalsEndpoints : IEndpointDefinition
{
    public void DefineEndpoints(IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/approvals")
            .WithTags("Approvals");

        group.MapGet("", GetApprovals)
            .RequireLogin()
            .WithName("GetApprovals");

        group.MapGet("/contacts", GetApprovalContacts)
            .RequireLogin()
            .WithName("GetApprovalContacts");

        group.MapPost("/resolve", ResolveApprovers)
            .RequireLogin()
            .WithName("ResolveApprovers");

        group.MapGet("/{id}", GetApproval)
            .RequireLogin()
            .WithName("GetApproval");

        group.MapPost("", CreateApproval)
            .RequireLogin()
            .WithName("CreateApproval");

        group.MapPost("/{id}/actions", ApplyApprovalAction)
            .RequireLogin()
            .WithName("ApplyApprovalAction");
    }

    private static IResult GetApprovalContacts(ApprovalStore store)
        => Results.Json(
            ApiResult.Ok(store.ListContacts()),
            AppJsonContext.Default.ApiResponseApprovalContactsResponse);

    private static IResult ResolveApprovers(ResolveApproversRequest request, ApprovalStore store)
        => Results.Json(
            ApiResult.Ok(store.ResolveApprovers(request)),
            AppJsonContext.Default.ApiResponseResolveApproversResponse);

    private static IResult GetApprovals(
        string? lane,
        string? keyword,
        int? page,
        int? pageSize,
        HttpContext httpContext,
        ApprovalStore store)
    {
        try
        {
            var username = CurrentUsername(httpContext);
            var (items, total, p, ps) = store.List(username, lane, keyword, page, pageSize);
            return Results.Json(
                ApiResult.Ok(new PagedResponse<ApprovalListItemResponse>(items, total, p, ps)),
                AppJsonContext.Default.ApiResponsePagedResponseApprovalListItemResponse);
        }
        catch (ApprovalStoreException ex)
        {
            return Results.Json(
                ApiResult.Fail<PagedResponse<ApprovalListItemResponse>>(ex.Message, ex.Status),
                AppJsonContext.Default.ApiResponsePagedResponseApprovalListItemResponse,
                statusCode: ex.Status);
        }
    }

    private static IResult GetApproval(string id, ApprovalStore store)
    {
        var detail = store.Get(id);
        if (detail is null)
        {
            return ApprovalNotFound();
        }

        return Results.Json(
            ApiResult.Ok(detail),
            AppJsonContext.Default.ApiResponseApprovalDetailResponse);
    }

    private static IResult CreateApproval(
        CreateApprovalRequest request,
        HttpContext httpContext,
        ApprovalStore store)
    {
        var result = store.Create(request, CurrentUsername(httpContext));
        if (!result.Ok)
        {
            return MutationError(result);
        }

        return Results.Json(
            ApiResult.Ok(result.Detail!),
            AppJsonContext.Default.ApiResponseApprovalDetailResponse,
            statusCode: 201);
    }

    private static async Task<IResult> ApplyApprovalAction(
        string id,
        ApprovalActionRequest request,
        HttpContext httpContext,
        ApprovalStore store,
        AdminDbContext db,
        CancellationToken ct)
    {
        var result = await store.ApplyActionAsync(
            id,
            request,
            CurrentUsername(httpContext),
            async (ticketId, ticketStatus, token) =>
            {
                if (!string.IsNullOrWhiteSpace(ticketId) && !string.IsNullOrWhiteSpace(ticketStatus))
                {
                    var ticket = await db.Tickets.FirstOrDefaultAsync(item => item.PublicId == ticketId, token);
                    if (ticket is not null && ApprovalStore.ShouldAdvanceTicketStatus(ticket.Status, ticketStatus))
                    {
                        ticket.Status = ticketStatus;
                        ticket.UpdatedAt = DateTime.UtcNow;
                        await db.SaveChangesAsync(token);
                    }
                }
            },
            ct);
        if (!result.Ok)
        {
            return MutationError(result);
        }

        return Results.Json(
            ApiResult.Ok(result.Detail!),
            AppJsonContext.Default.ApiResponseApprovalDetailResponse);
    }

    private static IResult MutationError(ApprovalMutation result)
    {
        return Results.Json(
            ApiResult.Fail<ApprovalDetailResponse>(result.Message, result.Status),
            AppJsonContext.Default.ApiResponseApprovalDetailResponse,
            statusCode: result.Status);
    }

    private static IResult ApprovalNotFound()
        => Results.Json(
            ApiResult.Fail<ApprovalDetailResponse>("审批实例不存在", 404),
            AppJsonContext.Default.ApiResponseApprovalDetailResponse,
            statusCode: 404);

    private static string CurrentUsername(HttpContext httpContext)
    {
        if (httpContext.Request.Headers.TryGetValue("X-Demo-Actor", out var demoActor))
        {
            var user = MockDirectory.FindUser(demoActor.ToString());
            if (user is not null)
            {
                return user.Username;
            }
        }

        return httpContext.Items.TryGetValue(AuthConstants.UsernameItemKey, out var operatorObj) &&
               operatorObj is string operatorName
            ? operatorName
            : "unknown";
    }
}
