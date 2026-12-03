using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;
using Tigercat.Admin.Api.Data.Entities;

namespace Tigercat.Admin.Api.Data;

public class AdminDbContext : DbContext
{
    public AdminDbContext(DbContextOptions<AdminDbContext> options) : base(options)
    {
    }

    public DbSet<UserEntity> Users => Set<UserEntity>();
    public DbSet<SessionEntity> Sessions => Set<SessionEntity>();
    public DbSet<RoleEntity> Roles => Set<RoleEntity>();
    public DbSet<PermissionEntity> Permissions => Set<PermissionEntity>();
    public DbSet<UserRoleEntity> UserRoles => Set<UserRoleEntity>();
    public DbSet<RolePermissionEntity> RolePermissions => Set<RolePermissionEntity>();
    public DbSet<SystemSettingEntity> SystemSettings => Set<SystemSettingEntity>();
    public DbSet<MenuSchemaEntity> MenuSchemas => Set<MenuSchemaEntity>();
    public DbSet<MediaResourceEntity> MediaResources => Set<MediaResourceEntity>();
    public DbSet<MediaReferenceEntity> MediaReferences => Set<MediaReferenceEntity>();
    public DbSet<AdminNotificationEntity> AdminNotifications => Set<AdminNotificationEntity>();
    public DbSet<AdminTaskEntity> AdminTasks => Set<AdminTaskEntity>();
    public DbSet<TicketEntity> Tickets => Set<TicketEntity>();
    public DbSet<TicketMessageEntity> TicketMessages => Set<TicketMessageEntity>();
    public DbSet<ChatMessageEntity> ChatMessages => Set<ChatMessageEntity>();
    public DbSet<CommentEntity> Comments => Set<CommentEntity>();
    public DbSet<ProjectEntity> Projects => Set<ProjectEntity>();
    public DbSet<ProjectMemberEntity> ProjectMembers => Set<ProjectMemberEntity>();
    public DbSet<ProjectActivityEntity> ProjectActivities => Set<ProjectActivityEntity>();
    public DbSet<CalendarEventEntity> CalendarEvents => Set<CalendarEventEntity>();
    public DbSet<ContentArticleEntity> ContentArticles => Set<ContentArticleEntity>();
    public DbSet<JobEntity> Jobs => Set<JobEntity>();
    public DbSet<ImportJobEntity> ImportJobs => Set<ImportJobEntity>();

    internal static bool IsUniqueViolation(DbUpdateException error, string table, string column) =>
        error.InnerException switch
        {
            PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg =>
                pg.TableName == table && pg.ConstraintName == $"IX_{table}_{column}",
            // SQLite reports the indexed columns in the message for SQLITE_CONSTRAINT_UNIQUE.
            SqliteException { SqliteExtendedErrorCode: 2067 } sqlite =>
                sqlite.Message.Contains($"'UNIQUE constraint failed: {table}.{column}'", StringComparison.Ordinal),
            _ => false
        };

    internal bool IsUniqueViolationOnTable(DbUpdateException error, string table)
    {
        if (error.InnerException is PostgresException pg)
        {
            // EF writes to the table on the search path. A trigger can write to a namesake in another schema.
            return pg.SqlState == PostgresErrorCodes.UniqueViolation && pg.TableName == table && pg.SchemaName is { } schema &&
                Database.SqlQuery<bool>($"""SELECT pg_table_is_visible(format('%I.%I', {schema}, {table})::regclass) AS "Value" """).Single();
        }

        // SQLITE_CONSTRAINT_UNIQUE and SQLITE_CONSTRAINT_PRIMARYKEY both identify duplicate keys.
        if (error.InnerException is not SqliteException { SqliteExtendedErrorCode: 2067 or 1555 } sqlite)
            return false;

        var columnPrefix = $"'UNIQUE constraint failed: {table}.";
        if (sqlite.Message.Contains(columnPrefix, StringComparison.Ordinal))
        {
            // SQLite leaves identifiers unquoted. Check the first indexed column even for composite keys.
            return Database.SqlQuery<string>($"SELECT name FROM pragma_table_xinfo({table})").AsEnumerable().Any(column =>
                sqlite.Message.EndsWith($"{columnPrefix}{column}'.", StringComparison.Ordinal) ||
                sqlite.Message.Contains($"{columnPrefix}{column}, {table}.", StringComparison.Ordinal));
        }

        // For an expression index SQLite reports the index name instead of table.column.
        return sqlite.Message.Contains("'UNIQUE constraint failed: index '", StringComparison.Ordinal) &&
            Database.SqlQuery<string>($"SELECT name FROM pragma_index_list({table})").AsEnumerable()
                .Any(index => sqlite.Message.EndsWith($"'UNIQUE constraint failed: index '{index}''.", StringComparison.Ordinal));
    }

    // Values are always written as UTC. SQLite reads DateTime back with Kind=Unspecified, which
    // serializes without a time zone marker and makes clients parse it as local time. Marking
    // every DateTime as UTC at the provider boundary keeps the output identical on all providers.
    // This must not add model metadata: the shared migration snapshot is provider-neutral.
    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        // Properties<DateTime>() 也匹配 DateTime? 属性，可空属性同样回落为这个转换器。
        configurationBuilder.Properties<DateTime>().HaveConversion<UtcDateTimeConverter>();
    }

    private sealed class UtcDateTimeConverter() : ValueConverter<DateTime, DateTime>(
        value => value,
        value => DateTime.SpecifyKind(value, DateTimeKind.Utc));

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // User
        modelBuilder.Entity<UserEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.Username).IsUnique();
            entity.Property(e => e.Username).IsRequired().HasMaxLength(50);
            entity.Property(e => e.PasswordHash).IsRequired().HasMaxLength(128);
            entity.Property(e => e.DisplayName).HasMaxLength(100);
            entity.Property(e => e.Status).HasConversion<int>();
            entity.Property(e => e.TwoFactorEnabled).HasDefaultValue(false);
            entity.HasOne(e => e.AvatarMedia)
                .WithMany()
                .HasForeignKey(e => e.AvatarMediaId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        // Session
        modelBuilder.Entity<SessionEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.Token).IsUnique();
            entity.Property(e => e.Token).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Username).IsRequired().HasMaxLength(50);
        });

        // Role
        modelBuilder.Entity<RoleEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.Name).IsUnique();
            entity.Property(e => e.Name).IsRequired().HasMaxLength(50);
            entity.Property(e => e.Description).HasMaxLength(200);
        });

        // Permission
        modelBuilder.Entity<PermissionEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.Code).IsUnique();
            entity.Property(e => e.Code).IsRequired().HasMaxLength(100);
            entity.Property(e => e.Description).HasMaxLength(200);
        });

        // UserRole (many-to-many join table)
        modelBuilder.Entity<UserRoleEntity>(entity =>
        {
            entity.HasKey(e => new { e.UserId, e.RoleId });

            entity.HasOne(e => e.User)
                .WithMany(u => u.UserRoles)
                .HasForeignKey(e => e.UserId);

            entity.HasOne(e => e.Role)
                .WithMany(r => r.UserRoles)
                .HasForeignKey(e => e.RoleId);
        });

        // RolePermission (many-to-many join table)
        modelBuilder.Entity<RolePermissionEntity>(entity =>
        {
            entity.HasKey(e => new { e.RoleId, e.PermissionId });

            entity.HasOne(e => e.Role)
                .WithMany(r => r.RolePermissions)
                .HasForeignKey(e => e.RoleId);

            entity.HasOne(e => e.Permission)
                .WithMany(p => p.RolePermissions)
                .HasForeignKey(e => e.PermissionId);
        });

        // SystemSetting
        modelBuilder.Entity<SystemSettingEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.Key).IsUnique();
            entity.Property(e => e.Key).IsRequired().HasMaxLength(100);
            entity.Property(e => e.Value).IsRequired().HasMaxLength(2000);
            entity.Property(e => e.Description).HasMaxLength(500);
        });

        // MenuSchema
        modelBuilder.Entity<MenuSchemaEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.Property(e => e.SchemaJson).IsRequired();
        });

        // MediaResource
        modelBuilder.Entity<MediaResourceEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.OriginalFileName).IsRequired().HasMaxLength(255);
            entity.Property(e => e.StoredFileName).IsRequired().HasMaxLength(255);
            entity.Property(e => e.StorageProvider).HasMaxLength(50);
            entity.Property(e => e.StorageKey).HasMaxLength(500);
            entity.Property(e => e.ContentType).IsRequired().HasMaxLength(100);
            entity.Property(e => e.Extension).HasMaxLength(20);
            entity.Property(e => e.Sha256Hash).HasMaxLength(64);
            entity.HasIndex(e => new { e.Sha256Hash, e.SizeBytes });
            entity.Property(e => e.UploadedBy).HasMaxLength(50);
            entity.Property(e => e.AnnotationsJson).IsRequired().HasMaxLength(64000).HasDefaultValue("[]");
        });

        // MediaReference
        modelBuilder.Entity<MediaReferenceEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.ReferenceType, e.ReferenceKey }).IsUnique();
            entity.Property(e => e.ReferenceType).IsRequired().HasMaxLength(50);
            entity.Property(e => e.ReferenceKey).IsRequired().HasMaxLength(100);
            entity.Property(e => e.DisplayName).HasMaxLength(200);

            entity.HasOne(e => e.MediaResource)
                .WithMany(m => m.References)
                .HasForeignKey(e => e.MediaResourceId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // AdminNotification
        modelBuilder.Entity<AdminNotificationEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.GroupKey, e.Read, e.CreatedAt });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.GroupKey).IsRequired().HasMaxLength(30);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(120);
            entity.Property(e => e.Description).IsRequired().HasMaxLength(1000);
            entity.Property(e => e.ToastType).IsRequired().HasMaxLength(20);
            entity.Property(e => e.LinkUrl).HasMaxLength(500);
            entity.Property(e => e.MetadataJson).IsRequired().HasMaxLength(2000);
        });

        // AdminTask
        modelBuilder.Entity<AdminTaskEntity>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.Status, e.DueAt });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(120);
            entity.Property(e => e.Description).HasMaxLength(1000);
            entity.Property(e => e.Assignee).IsRequired().HasMaxLength(80);
            entity.Property(e => e.Priority).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(20);
            entity.Property(e => e.BlockedReason).HasMaxLength(500);
            entity.Property(e => e.CompletionNote).HasMaxLength(500);
            entity.Property(e => e.CreatedBy).HasMaxLength(50);
        });

        modelBuilder.Entity<TicketEntity>(entity =>
        {
            entity.ToTable("Tickets");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.Status, e.UpdatedAt });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(120);
            // Holds the display name, which must fit the same 100 characters as Users.DisplayName.
            entity.Property(e => e.Requester).IsRequired().HasMaxLength(100);
            entity.Property(e => e.Category).IsRequired().HasMaxLength(40);
            entity.Property(e => e.Priority).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Description).IsRequired().HasMaxLength(2000);
            entity.HasMany(e => e.Messages)
                .WithOne(m => m.Ticket)
                .HasForeignKey(m => m.TicketId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TicketMessageEntity>(entity =>
        {
            entity.ToTable("TicketMessages");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.TicketId, e.CreatedAt });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Content).IsRequired().HasMaxLength(2000);
            entity.Property(e => e.Direction).IsRequired().HasMaxLength(20);
        });

        modelBuilder.Entity<ChatMessageEntity>(entity =>
        {
            entity.ToTable("ChatMessages");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => e.CreatedAt);
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Content).IsRequired().HasMaxLength(2000);
            entity.Property(e => e.Direction).IsRequired().HasMaxLength(20);
        });

        modelBuilder.Entity<CommentEntity>(entity =>
        {
            entity.ToTable("Comments");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.TargetType, e.TargetId, e.CreatedAt });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.TargetType).IsRequired().HasMaxLength(20);
            entity.Property(e => e.TargetId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Body).IsRequired().HasMaxLength(2000);
            // Holds the display name, which must fit the same 100 characters as Users.DisplayName.
            entity.Property(e => e.UserName).IsRequired().HasMaxLength(100);
        });

        modelBuilder.Entity<ProjectEntity>(entity =>
        {
            entity.ToTable("Projects");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => e.Status);
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Name).IsRequired().HasMaxLength(120);
            entity.Property(e => e.Summary).IsRequired().HasMaxLength(500);
            entity.Property(e => e.Owner).IsRequired().HasMaxLength(80);
            entity.Property(e => e.Department).IsRequired().HasMaxLength(80);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(20);
            entity.Property(e => e.StartAt).IsRequired().HasMaxLength(10);
            entity.Property(e => e.EndAt).IsRequired().HasMaxLength(10);
            entity.HasMany(e => e.Members)
                .WithOne(m => m.Project)
                .HasForeignKey(m => m.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasMany(e => e.Activities)
                .WithOne(a => a.Project)
                .HasForeignKey(a => a.ProjectId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ProjectMemberEntity>(entity =>
        {
            entity.ToTable("ProjectMembers");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.ProjectId, e.PublicId }).IsUnique();
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Name).IsRequired().HasMaxLength(80);
            entity.Property(e => e.Role).IsRequired().HasMaxLength(40);
            entity.Property(e => e.Color).IsRequired().HasMaxLength(20);
        });

        modelBuilder.Entity<ProjectActivityEntity>(entity =>
        {
            entity.ToTable("ProjectActivities");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => new { e.ProjectId, e.PublicId }).IsUnique();
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Label).IsRequired().HasMaxLength(80);
            entity.Property(e => e.Content).IsRequired().HasMaxLength(500);
            entity.Property(e => e.Color).IsRequired().HasMaxLength(20);
        });

        modelBuilder.Entity<CalendarEventEntity>(entity =>
        {
            entity.ToTable("CalendarEvents");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => new { e.Date, e.Start });
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Date).IsRequired().HasMaxLength(10);
            entity.Property(e => e.Start).IsRequired().HasMaxLength(5);
            entity.Property(e => e.End).IsRequired().HasMaxLength(5);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(120);
            entity.Property(e => e.Type).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Location).IsRequired().HasMaxLength(200);
        });

        modelBuilder.Entity<ContentArticleEntity>(entity =>
        {
            entity.ToTable("ContentArticles");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Title).IsRequired().HasMaxLength(120);
            entity.Property(e => e.EditorType).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Body).IsRequired().HasMaxLength(20000);
            // ContentEndpoints serializes these with the default JSON encoder, which writes every
            // non-ASCII character as \uXXXX. One item is at most 40 * 6 + 2 characters.
            // 12 tags: 12 * 242 + 11 commas + 2 brackets = 2917. 8 column levels: 1945.
            entity.Property(e => e.TagsJson).IsRequired().HasMaxLength(2917);
            entity.Property(e => e.Category).IsRequired().HasMaxLength(40);
            entity.Property(e => e.ColumnJson).IsRequired().HasMaxLength(1945);
        });

        modelBuilder.Entity<JobEntity>(entity =>
        {
            entity.ToTable("Jobs");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => e.Status);
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Name).IsRequired().HasMaxLength(120);
            entity.Property(e => e.Cron).IsRequired().HasMaxLength(64);
            entity.Property(e => e.Timeout).IsRequired().HasMaxLength(16);
            entity.Property(e => e.BatchSize).IsRequired().HasMaxLength(16);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(20);
            entity.Property(e => e.LastRun).IsRequired().HasMaxLength(40);
            entity.Property(e => e.NextRun).IsRequired().HasMaxLength(40);
            entity.Property(e => e.Start).IsRequired().HasMaxLength(10);
            entity.Property(e => e.End).IsRequired().HasMaxLength(10);
            entity.Property(e => e.Color).IsRequired().HasMaxLength(20);
        });

        modelBuilder.Entity<ImportJobEntity>(entity =>
        {
            entity.ToTable("ImportJobs");
            entity.HasKey(e => e.Id);
            entity.HasIndex(e => e.PublicId).IsUnique();
            entity.HasIndex(e => e.Status);
            entity.Property(e => e.PublicId).IsRequired().HasMaxLength(32);
            entity.Property(e => e.Source).IsRequired().HasMaxLength(500);
            entity.Property(e => e.TargetJson).IsRequired().HasMaxLength(500);
            entity.Property(e => e.MappingsJson).IsRequired().HasMaxLength(2000);
            entity.Property(e => e.Mode).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Conflict).IsRequired().HasMaxLength(20);
            entity.Property(e => e.Status).IsRequired().HasMaxLength(20);
            entity.Property(e => e.ResultMessage).HasMaxLength(500);
            entity.Property(e => e.RowsJson).IsRequired().HasDefaultValue("[]");
            entity.Property(e => e.Operator).IsRequired().HasMaxLength(50).HasDefaultValue("");
        });

        // The shared migrations carry provider-neutral column types. Keep the
        // PostgreSQL identity annotation identical for every runtime provider so
        // the same model snapshot does not produce false pending-model changes.
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            var idProperty = entityType.FindPrimaryKey()?.Properties
                .SingleOrDefault(property => property.Name == "Id" && property.ClrType == typeof(int));
            idProperty?.SetAnnotation(
                "Npgsql:ValueGenerationStrategy",
                NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);
        }
    }
}
