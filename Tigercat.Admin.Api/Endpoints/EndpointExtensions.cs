using System.Collections;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Metadata;
using Tigercat.Admin.Api.Auth;
using Tigercat.Admin.Api.Common;
using Tigercat.Admin.Api.Serialization;

namespace Tigercat.Admin.Api.Endpoints;

public static class EndpointExtensions
{
    public static IEndpointRouteBuilder MapEndpoint<TEndpoint>(this IEndpointRouteBuilder app)
        where TEndpoint : IEndpointDefinition, new()
    {
        // A group convention runs before the RequireLogin and RequirePermission filters that each endpoint
        // adds to itself, so the NUL check precedes both.
        var group = app.MapGroup(string.Empty).AddEndpointFilter(new RequestNulFilter());
        new TEndpoint().DefineEndpoints(group);
        return app;
    }

    /// <summary>
    /// Username of the current request. Falls back to "unknown" when the session did not
    /// set it, which is the value audit events record as the operator.
    /// </summary>
    internal static string GetOperatorUsername(this HttpContext httpContext)
    {
        return httpContext.Items.TryGetValue(AuthConstants.UsernameItemKey, out var operatorName) &&
            operatorName is string username
            ? username
            : "unknown";
    }
}

// PostgreSQL rejects U+0000 in text values (SQLSTATE 22021), which surfaces as a 500. Refuse it for what an
// endpoint actually receives. The query string is checked in Program.cs. A JSON body is checked after model
// binding has deserialized it into the endpoint's argument, so the body is read once and a JSON member that
// binds to nothing is never inspected. The upload endpoint checks the parsed form the same way.
internal static class RequestNulCheck
{
    internal const string Message = "请求参数不能包含 NUL 字符";

    internal static IResult Reject() => Results.Json(
        ApiResult.Fail(Message, 400),
        AppJsonContext.Default.ApiResponseObject,
        statusCode: 400);

    internal static bool ContainsNul(IQueryCollection query) =>
        query.Any(pair => ContainsNul(pair.Key) || pair.Value.Any(ContainsNul));

    internal static bool ContainsNul(IFormCollection form) =>
        form.Any(pair => ContainsNul(pair.Key) || pair.Value.Any(ContainsNul)) ||
        form.Files.Any(file => ContainsNul(file.Name) || ContainsNul(file.FileName) || ContainsNul(file.ContentType));

    internal static bool ContainsNul(object? value)
    {
        return value switch
        {
            null => false,
            string text => ContainsNul(text),
            JsonElement element => JsonContainsNul(element),
            // Keys are strings too, such as those of the notification meta.
            IDictionary dictionary => dictionary.Keys.Cast<object?>().Any(ContainsNul) ||
                                       dictionary.Values.Cast<object?>().Any(ContainsNul),
            IEnumerable items => items.Cast<object?>().Any(ContainsNul),
            // Value types are left alone. Recursing into them never ends, DateTime.Date returns another
            // DateTime, and every request type of this API is a reference type.
            _ when value.GetType().IsValueType => false,
            _ => value.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance)
                .Where(property => property.GetIndexParameters().Length == 0)
                .Any(property => ContainsNul(property.GetValue(value))),
        };
    }

    private static bool ContainsNul(string? text) => text?.Contains('\0') == true;

    private static bool JsonContainsNul(JsonElement element)
    {
        return element.ValueKind switch
        {
            JsonValueKind.String => TextContainsNul(element.GetString),
            JsonValueKind.Object => element.EnumerateObject()
                .Any(property => TextContainsNul(() => property.Name) || JsonContainsNul(property.Value)),
            JsonValueKind.Array => element.EnumerateArray().Any(JsonContainsNul),
            _ => false,
        };
    }

    // GetString() and JsonProperty.Name throw InvalidOperationException for text that cannot be decoded to
    // UTF-16, such as a lone surrogate. Model binding answers 400 for it, so it is skipped here.
    private static bool TextContainsNul(Func<string?> text)
    {
        try
        {
            return ContainsNul(text());
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }
}

// Runs after model binding and before the login and permission filters of the endpoint, so a JSON body
// with NUL is refused the same way for authenticated and unauthenticated callers. The argument to check
// is the one the endpoint's request type describes, which is the parameter model binding filled from the body.
internal sealed class RequestNulFilter : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var requestType = context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<IAcceptsMetadata>()?.RequestType;
        var body = context.Arguments.FirstOrDefault(argument => requestType?.IsInstanceOfType(argument) == true);
        if (body is not null && RequestNulCheck.ContainsNul(body))
        {
            return RequestNulCheck.Reject();
        }

        return await next(context);
    }
}
