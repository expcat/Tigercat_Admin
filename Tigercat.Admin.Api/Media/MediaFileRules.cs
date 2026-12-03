using Microsoft.AspNetCore.StaticFiles;

namespace Tigercat.Admin.Api.Media;

public static class MediaFileRules
{
    private static readonly Dictionary<string, string> DefaultContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".gif"] = "image/gif",
        [".webp"] = "image/webp",
        [".svg"] = "image/svg+xml",
        [".pdf"] = "application/pdf",
        [".txt"] = "text/plain",
        [".csv"] = "text/csv",
        [".json"] = "application/json",
        [".xls"] = "application/vnd.ms-excel",
        [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };

    private static readonly FileExtensionContentTypeProvider KnownTypes = new();

    public static readonly string[] DefaultAllowedContentTypes = DefaultContentTypes.Values.Distinct().ToArray();
    public static readonly string[] DefaultAllowedExtensions = DefaultContentTypes.Keys.ToArray();

    public static bool IsAllowedContentType(string contentType, MediaOptions? options = null)
    {
        var allowed = options?.AllowedContentTypes is { Length: > 0 }
            ? options.AllowedContentTypes
            : DefaultAllowedContentTypes;

        return allowed.Any(type => string.Equals(type, contentType, StringComparison.OrdinalIgnoreCase));
    }

    public static bool IsAllowedExtension(string extension, MediaOptions? options = null)
    {
        if (string.IsNullOrWhiteSpace(extension))
        {
            return false;
        }

        var allowed = options?.AllowedExtensions is { Length: > 0 }
            ? options.AllowedExtensions
            : DefaultAllowedExtensions;

        return allowed.Any(value =>
            string.Equals(NormalizeExtension(value), extension, StringComparison.OrdinalIgnoreCase));
    }

    public static bool IsExtensionAllowedForContentType(string contentType, string extension)
    {
        return (DefaultContentTypes.TryGetValue(extension, out var expected) ||
                KnownTypes.Mappings.TryGetValue(extension, out expected)) &&
            string.Equals(expected, contentType, StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsImageContentType(string contentType)
    {
        return contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase);
    }

    public static string NormalizeExtension(string? extension)
    {
        if (string.IsNullOrWhiteSpace(extension))
        {
            return string.Empty;
        }

        var value = extension.Trim().ToLowerInvariant();
        if (!value.StartsWith('.'))
        {
            value = $".{value}";
        }

        return value.Length <= 20 && value.All(c => char.IsLetterOrDigit(c) || c == '.')
            ? value
            : string.Empty;
    }
}
