using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tigercat.Admin.Api.Data;
using Tigercat.Admin.Api.Data.Entities;
using Tigercat.Admin.Api.EventBus;
using Xunit;

namespace Tigercat.Admin.Api.Tests;

// The tests in this file build their own data and never use the provider fixtures, so they
// run once instead of once per database provider.
public class DbInitializerPermissionSeedTests
{
    [Fact]
    public async Task InitializeAsync_BackfillsMissingPermissionsForExistingAdminRole()
    {
        var options = new DbContextOptionsBuilder<AdminDbContext>()
            .UseInMemoryDatabase($"legacy-permissions-{Guid.NewGuid():N}")
            .Options;

        await using var db = new AdminDbContext(options);

        var adminRole = new RoleEntity
        {
            Name = "Admin",
            Description = "Legacy admin role"
        };
        var legacyPermission = new PermissionEntity
        {
            Code = "dashboard:view",
            Description = "查看仪表盘"
        };

        db.Roles.Add(adminRole);
        db.Roles.AddRange(new RoleEntity { Name = "Editor" }, new RoleEntity { Name = "Viewer" }, new RoleEntity { Name = "Demo" });
        db.Permissions.Add(legacyPermission);
        db.SystemSettings.Add(new SystemSettingEntity { Key = DbInitializer.PermissionSeedVersionKey, Value = "2026.09.08.1" });
        await db.SaveChangesAsync();

        db.RolePermissions.Add(new RolePermissionEntity
        {
            RoleId = adminRole.Id,
            PermissionId = legacyPermission.Id
        });
        await db.SaveChangesAsync();

        await DbInitializer.InitializeAsync(db);

        var allPermissionCodes = await db.Permissions
            .Select(p => p.Code)
            .ToArrayAsync();
        var adminPermissionCodes = await db.RolePermissions
            .Where(rp => rp.RoleId == adminRole.Id)
            .Join(db.Permissions, rp => rp.PermissionId, p => p.Id, (_, p) => p.Code)
            .ToArrayAsync();
        var seedVersion = await db.SystemSettings
            .Where(s => s.Key == DbInitializer.PermissionSeedVersionKey)
            .Select(s => s.Value)
            .SingleAsync();

        Assert.Equal(DbInitializer.PermissionSeedVersion, seedVersion);
        Assert.Equal(allPermissionCodes.Length, adminPermissionCodes.Length);
        Assert.Contains("audit:export", adminPermissionCodes);
        Assert.Contains("task:edit", adminPermissionCodes);
        Assert.Contains("job:execute", adminPermissionCodes);

        var roleGrants = await db.Roles
            .Select(role => new
            {
                role.Name,
                Codes = role.RolePermissions.Select(rp => rp.Permission.Code).ToArray()
            })
            .ToDictionaryAsync(role => role.Name, role => role.Codes);
        Assert.True(roleGrants["Editor"].Contains("job:view"));
        Assert.True(roleGrants["Editor"].Contains("job:edit"));
        Assert.False(roleGrants["Editor"].Contains("job:execute"));
        Assert.Equal(["job:view"], roleGrants["Viewer"].Where(code => code.StartsWith("job:", StringComparison.Ordinal)).ToArray());
        Assert.DoesNotContain(roleGrants["Demo"], code => code.StartsWith("job:", StringComparison.Ordinal));
    }
}

public class EventDataSanitizerTests
{
    [Fact]
    public void EventEnvelope_RemovesSensitiveAuditFields()
    {
        var envelope = EventEnvelope.Create(
            "security.test",
            new Dictionary<string, object?>
            {
                ["username"] = "admin",
                ["password"] = "secret",
                ["accessToken"] = "token",
                ["authorizationHeader"] = "Bearer token",
            });

        Assert.Contains("username", envelope.Data.Keys);
        Assert.DoesNotContain("password", envelope.Data.Keys);
        Assert.DoesNotContain("accessToken", envelope.Data.Keys);
        Assert.DoesNotContain("authorizationHeader", envelope.Data.Keys);
    }

    [Fact]
    public void EventEnvelope_RemovesNestedSensitiveAuditFields()
    {
        var envelope = EventEnvelope.Create(
            "security.test",
            new Dictionary<string, object?>
            {
                ["username"] = "admin",
                ["profile"] = new Dictionary<string, object?>
                {
                    ["displayName"] = "管理员",
                    ["refreshToken"] = "secret"
                },
                ["items"] = new object?[]
                {
                    new Dictionary<string, object?>
                    {
                        ["name"] = "safe",
                        ["clientSecret"] = "secret"
                    }
                }
            });

        var profile = Assert.IsType<Dictionary<string, object?>>(envelope.Data["profile"]);
        var items = Assert.IsType<object?[]>(envelope.Data["items"]);
        var firstItem = Assert.IsType<Dictionary<string, object?>>(items[0]);

        Assert.Contains("displayName", profile.Keys);
        Assert.DoesNotContain("refreshToken", profile.Keys);
        Assert.Contains("name", firstItem.Keys);
        Assert.DoesNotContain("clientSecret", firstItem.Keys);
    }

    [Fact]
    public void EventDataSanitizer_RemovesJsonElementSensitiveAuditFields()
    {
        var payload = JsonSerializer.Deserialize<Dictionary<string, object?>>(
            """
            {
              "username": "admin",
              "authorization": "Bearer token",
              "profile": {
                "displayName": "管理员",
                "refreshToken": "secret"
              },
              "items": [
                {
                  "name": "safe",
                  "apiKey": "secret"
                }
              ]
            }
            """);

        Assert.NotNull(payload);
        var sanitized = EventDataSanitizer.SanitizeData(payload);
        var profile = Assert.IsType<Dictionary<string, object?>>(sanitized["profile"]);
        var items = Assert.IsType<object?[]>(sanitized["items"]);
        var firstItem = Assert.IsType<Dictionary<string, object?>>(items[0]);

        Assert.Contains("username", sanitized.Keys);
        Assert.DoesNotContain("authorization", sanitized.Keys);
        Assert.Contains("displayName", profile.Keys);
        Assert.DoesNotContain("refreshToken", profile.Keys);
        Assert.Contains("name", firstItem.Keys);
        Assert.DoesNotContain("apiKey", firstItem.Keys);
    }

    [Fact]
    public void EventDataSanitizer_RemovesLegacyDictionarySensitiveAuditFields()
    {
        var payload = new Dictionary<string, object?>
        {
            ["metadata"] = new System.Collections.Hashtable
            {
                ["name"] = "safe",
                ["accessToken"] = "secret",
            },
        };

        var sanitized = EventDataSanitizer.SanitizeData(payload);
        var metadata = Assert.IsType<Dictionary<string, object?>>(sanitized["metadata"]);

        Assert.Contains("name", metadata.Keys);
        Assert.DoesNotContain("accessToken", metadata.Keys);
    }
}
