using System.Buffers.Binary;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Tigercat.Admin.Api.Media;

public static partial class MediaImageMetadata
{
    public static async Task<ImageDimensions?> TryReadDimensionsAsync(
        byte[] bytes,
        string contentType,
        CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();

        if (bytes.Length == 0 || !MediaFileRules.IsImageContentType(contentType))
        {
            return null;
        }

        if (string.Equals(contentType, "image/png", StringComparison.OrdinalIgnoreCase))
        {
            return TryReadPng(bytes);
        }

        if (string.Equals(contentType, "image/jpeg", StringComparison.OrdinalIgnoreCase))
        {
            return TryReadJpeg(bytes);
        }

        if (string.Equals(contentType, "image/gif", StringComparison.OrdinalIgnoreCase))
        {
            return TryReadGif(bytes);
        }

        if (string.Equals(contentType, "image/webp", StringComparison.OrdinalIgnoreCase))
        {
            return TryReadWebp(bytes);
        }

        if (string.Equals(contentType, "image/svg+xml", StringComparison.OrdinalIgnoreCase))
        {
            return await TryReadSvgAsync(bytes, ct);
        }

        return null;
    }

    private static ImageDimensions? TryReadPng(ReadOnlySpan<byte> bytes)
    {
        ReadOnlySpan<byte> signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        if (bytes.Length < 24 || !bytes[..8].SequenceEqual(signature))
        {
            return null;
        }

        return new ImageDimensions(
            BinaryPrimitives.ReadInt32BigEndian(bytes.Slice(16, 4)),
            BinaryPrimitives.ReadInt32BigEndian(bytes.Slice(20, 4)));
    }

    private static ImageDimensions? TryReadGif(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 10 ||
            !(bytes[..6].SequenceEqual("GIF87a"u8) || bytes[..6].SequenceEqual("GIF89a"u8)))
        {
            return null;
        }

        return new ImageDimensions(
            BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(6, 2)),
            BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(8, 2)));
    }

    private static ImageDimensions? TryReadJpeg(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 4 || bytes[0] != 0xff || bytes[1] != 0xd8)
        {
            return null;
        }

        var index = 2;
        while (index + 9 < bytes.Length)
        {
            if (bytes[index] != 0xff)
            {
                index++;
                continue;
            }

            var marker = bytes[index + 1];
            index += 2;

            // Any marker may be preceded by fill bytes, which are repeated 0xFF.
            if (marker == 0xff)
            {
                index--;
                continue;
            }

            if (marker is 0xd8 or 0xd9)
            {
                continue;
            }

            if (index + 2 > bytes.Length)
            {
                return null;
            }

            var segmentLength = BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(index, 2));
            if (segmentLength < 2 || index + segmentLength > bytes.Length)
            {
                return null;
            }

            if (marker is >= 0xc0 and <= 0xcf and not 0xc4 and not 0xc8 and not 0xcc)
            {
                if (segmentLength < 7)
                {
                    return null;
                }

                return new ImageDimensions(
                    BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(index + 5, 2)),
                    BinaryPrimitives.ReadUInt16BigEndian(bytes.Slice(index + 3, 2)));
            }

            index += segmentLength;
        }

        return null;
    }

    private static ImageDimensions? TryReadWebp(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 30 ||
            !bytes[..4].SequenceEqual("RIFF"u8) ||
            !bytes.Slice(8, 4).SequenceEqual("WEBP"u8))
        {
            return null;
        }

        var chunk = bytes.Slice(12, 4);
        if (chunk.SequenceEqual("VP8 "u8))
        {
            return new ImageDimensions(
                BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(26, 2)) & 0x3fff,
                BinaryPrimitives.ReadUInt16LittleEndian(bytes.Slice(28, 2)) & 0x3fff);
        }

        if (chunk.SequenceEqual("VP8L"u8))
        {
            var b0 = bytes[21];
            var b1 = bytes[22];
            var b2 = bytes[23];
            var b3 = bytes[24];

            // width - 1 and height - 1 are 14-bit little-endian fields.
            var width = 1 + (((b1 & 0x3f) << 8) | b0);
            var height = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
            return new ImageDimensions(width, height);
        }

        if (chunk.SequenceEqual("VP8X"u8))
        {
            var width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
            var height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
            return new ImageDimensions(width, height);
        }

        return null;
    }

    private static async Task<ImageDimensions?> TryReadSvgAsync(byte[] bytes, CancellationToken ct)
    {
        var text = Encoding.UTF8.GetString(bytes);
        await Task.CompletedTask.WaitAsync(ct);

        // Only the root element counts, so the width, height and viewBox of inner
        // elements and other names such as stroke-width are ignored.
        var afterProlog = text.AsSpan(SvgPrologRegex().Match(text).Length);
        var rootTags = SvgRootTagRegex().EnumerateMatches(afterProlog);
        if (!rootTags.MoveNext())
        {
            return null;
        }

        // Empty means the attribute is absent.
        ReadOnlySpan<char> width = default;
        ReadOnlySpan<char> height = default;
        ReadOnlySpan<char> viewBox = default;
        var tag = afterProlog[..rootTags.Current.Length];
        foreach (var attribute in SvgAttributeRegex().EnumerateMatches(tag))
        {
            // A match is whitespace, the name, "=" and the quoted value.
            var nameAndValue = tag.Slice(attribute.Index + 1, attribute.Length - 1);
            var equalsIndex = nameAndValue.IndexOf('=');
            var name = nameAndValue[..equalsIndex].TrimEnd();
            var value = nameAndValue[(equalsIndex + 1)..].TrimStart()[1..^1];
            if (name.Equals("width", StringComparison.OrdinalIgnoreCase))
            {
                width = width.IsEmpty ? value : width;
            }
            else if (name.Equals("height", StringComparison.OrdinalIgnoreCase))
            {
                height = height.IsEmpty ? value : height;
            }
            else if (name.Equals("viewBox", StringComparison.OrdinalIgnoreCase))
            {
                viewBox = viewBox.IsEmpty ? value : viewBox;
            }
        }

        var widthValue = TryReadSvgNumber(NormalizeSvgAttributeValue(width));
        var heightValue = TryReadSvgNumber(NormalizeSvgAttributeValue(height));
        // Validate a declared viewBox even when explicit pixel dimensions take precedence.
        ImageDimensions? viewBoxSize = null;
        Span<Range> parts = stackalloc Range[5];
        viewBox = NormalizeSvgAttributeValue(viewBox);
        if (viewBox.SplitAny(parts, [' ', '\t', '\r', '\n', ','], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) == 4)
        {
            if (!double.TryParse(viewBox[parts[2]], NumberStyles.Float, CultureInfo.InvariantCulture, out var viewBoxWidth) ||
                !double.TryParse(viewBox[parts[3]], NumberStyles.Float, CultureInfo.InvariantCulture, out var viewBoxHeight))
            {
                throw new InvalidDataException("图片内容无效");
            }

            viewBoxSize = new ImageDimensions(ToPixelSize(viewBoxWidth), ToPixelSize(viewBoxHeight));
        }

        return widthValue.HasValue && heightValue.HasValue
            ? new ImageDimensions(widthValue.Value, heightValue.Value)
            : viewBoxSize;
    }

    // XML normalizes literal whitespace and expands character references and the five
    // predefined entities in attribute values. Each replacement is scanned only once,
    // and a value without any is returned as it is.
    private static ReadOnlySpan<char> NormalizeSvgAttributeValue(ReadOnlySpan<char> value)
    {
        if (value.IndexOfAny(['&', '\t', '\r', '\n']) < 0)
        {
            return value;
        }

        var index = 0;
        while (index < value.Length && !IsSvgReplacement(value, index))
        {
            index++;
        }

        if (index == value.Length)
        {
            return value;
        }

        // The builder grows with the result, which is never longer than the value.
        var normalized = new StringBuilder();
        normalized.Append(value[..index]);
        while (index < value.Length)
        {
            var current = value[index];
            if (current == '&' && TryReadSvgReference(value, index, out var referenceLength, out var codePoint))
            {
                if (codePoint <= char.MaxValue)
                {
                    normalized.Append((char)codePoint);
                }
                else
                {
                    normalized.Append(char.ConvertFromUtf32(codePoint));
                }

                index += referenceLength;
                continue;
            }

            if (current is '\r' or '\n')
            {
                normalized.Append(' ');
                index += current == '\r' && index + 1 < value.Length && value[index + 1] == '\n' ? 2 : 1;
            }
            else
            {
                normalized.Append(current == '\t' ? ' ' : current);
                index++;
            }
        }

        return normalized.ToString();
    }

    // True when the character at index is literal whitespace or starts a character
    // reference or a predefined entity, all of which the normalization replaces.
    private static bool IsSvgReplacement(ReadOnlySpan<char> value, int index) =>
        value[index] is '\t' or '\r' or '\n'
        || (value[index] == '&' && TryReadSvgReference(value, index, out _, out _));

    private static bool TryReadSvgReference(ReadOnlySpan<char> value, int index, out int length, out int codePoint)
    {
        length = 0;
        codePoint = 0;
        if (value[index] != '&')
        {
            return false;
        }

        var rest = value[index..];
        if (rest.StartsWith("&lt;", StringComparison.Ordinal)) { length = 4; codePoint = '<'; return true; }
        if (rest.StartsWith("&gt;", StringComparison.Ordinal)) { length = 4; codePoint = '>'; return true; }
        if (rest.StartsWith("&amp;", StringComparison.Ordinal)) { length = 5; codePoint = '&'; return true; }
        if (rest.StartsWith("&apos;", StringComparison.Ordinal)) { length = 6; codePoint = '\''; return true; }
        if (rest.StartsWith("&quot;", StringComparison.Ordinal)) { length = 6; codePoint = '"'; return true; }

        if (value.Length - index < 3 || value[index + 1] != '#')
        {
            return false;
        }

        var position = index + 2;
        var hexadecimal = value[position] is 'x' or 'X';
        if (hexadecimal)
        {
            position++;
        }

        var digitStart = position;
        while (position < value.Length)
        {
            var digit = value[position];
            var digitValue = digit is >= '0' and <= '9' ? digit - '0'
                : digit is >= 'a' and <= 'f' ? digit - 'a' + 10
                : digit is >= 'A' and <= 'F' ? digit - 'A' + 10
                : -1;
            if (digitValue < 0 || (!hexadecimal && digitValue > 9))
            {
                break;
            }

            // Once the value is out of range, no further multiplication is needed.
            if (codePoint <= 0x10FFFF)
            {
                codePoint = codePoint * (hexadecimal ? 16 : 10) + digitValue;
            }

            position++;
        }

        if (position == digitStart || position == value.Length || value[position] != ';' ||
            codePoint is not ('\t' or '\n' or '\r' or >= 0x20 and <= 0xD7FF or >= 0xE000 and <= 0xFFFD or >= 0x10000 and <= 0x10FFFF))
        {
            return false;
        }

        length = position + 1 - index;
        return true;
    }

    // Only unitless or px lengths are pixel sizes. em, % and friends depend on context.
    private static int? TryReadSvgNumber(ReadOnlySpan<char> value)
    {
        const string pixelUnit = "px";
        var trimmed = value.Trim();
        var number = trimmed.EndsWith(pixelUnit, StringComparison.OrdinalIgnoreCase) ? trimmed[..^pixelUnit.Length] : trimmed;
        // TryParse accepts trailing whitespace on Infinity and NaN even without AllowTrailingWhite.
        if (number.IsEmpty || char.IsWhiteSpace(number[^1]))
        {
            return null;
        }

        return double.TryParse(
                   number,
                   NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint | NumberStyles.AllowExponent,
                   CultureInfo.InvariantCulture,
                   out var parsed)
            ? ToPixelSize(parsed)
            : null;
    }

    private static int ToPixelSize(double value)
    {
        var rounded = Math.Round(value);
        if (!double.IsFinite(value) || value > int.MaxValue || rounded < 1)
        {
            throw new InvalidDataException("图片内容无效");
        }

        return (int)rounded;
    }

    // All three expressions run without backtracking, so the time grows linearly with
    // the file size whatever the input.

    // Whitespace, comments, processing instructions and the document type declaration
    // may precede the root element. A processing instruction ends at its first "?>", so
    // its data may contain "?" and ">". Quoted text inside the declaration is skipped
    // whole, so a "]" or ">" in it does not end what encloses it.
    [GeneratedRegex("""\A(?:[\s\uFEFF]|<!--[\s\S]*?-->|<\?(?:[^?]|\?+[^?>])*\?+>|<!DOCTYPE(?:[^>"'\[]|"[^"]*"|'[^']*'|\[(?:<!--[\s\S]*?-->|<\?(?:[^?]|\?+[^?>])*\?+>|"[^"]*"|'[^']*'|<![A-Za-z]|[^<'"'\]])*\])*>)*""", RegexOptions.NonBacktracking)]
    private static partial Regex SvgPrologRegex();

    // Matches where it starts, which is right after the prolog. The local name must be
    // exactly svg; a namespace prefix as in <svg:svg> is optional.
    [GeneratedRegex("""\A<(?:[^\s:>/]+:)?svg(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?/?>""", RegexOptions.NonBacktracking)]
    private static partial Regex SvgRootTagRegex();

    // A match is whitespace, the name, "=" and the quoted value.
    [GeneratedRegex("""\s[^\s=/>"']+\s*=\s*(?:"[^"]*"|'[^']*')""", RegexOptions.NonBacktracking)]
    private static partial Regex SvgAttributeRegex();
}

public record ImageDimensions(int Width, int Height);
