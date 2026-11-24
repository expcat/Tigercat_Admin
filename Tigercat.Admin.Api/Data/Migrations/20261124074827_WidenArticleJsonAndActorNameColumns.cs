using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tigercat.Admin.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class WidenArticleJsonAndActorNameColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Only PostgreSQL limits these columns. SQLite stores them as TEXT either way, and its
            // migrations rebuild a table for any AlterColumn, dropping the AUTOINCREMENT counter
            // back to the largest remaining Id, so deleted Ids would be handed out again.
            if (migrationBuilder.ActiveProvider != "Npgsql.EntityFrameworkCore.PostgreSQL")
            {
                return;
            }

            migrationBuilder.AlterColumn<string>(
                name: "Requester",
                table: "Tickets",
                maxLength: 100,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 80);

            migrationBuilder.AlterColumn<string>(
                name: "TagsJson",
                table: "ContentArticles",
                maxLength: 2917,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 1000);

            migrationBuilder.AlterColumn<string>(
                name: "ColumnJson",
                table: "ContentArticles",
                maxLength: 1945,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 500);

            migrationBuilder.AlterColumn<string>(
                name: "UserName",
                table: "Comments",
                maxLength: 100,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 80);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Same provider check as Up: a rebuild on SQLite would reuse deleted Ids.
            if (migrationBuilder.ActiveProvider != "Npgsql.EntityFrameworkCore.PostgreSQL")
            {
                return;
            }

            migrationBuilder.AlterColumn<string>(
                name: "Requester",
                table: "Tickets",
                maxLength: 80,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 100);

            migrationBuilder.AlterColumn<string>(
                name: "TagsJson",
                table: "ContentArticles",
                maxLength: 1000,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 2917);

            migrationBuilder.AlterColumn<string>(
                name: "ColumnJson",
                table: "ContentArticles",
                maxLength: 500,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 1945);

            migrationBuilder.AlterColumn<string>(
                name: "UserName",
                table: "Comments",
                maxLength: 80,
                nullable: false,
                oldClrType: typeof(string),
                oldMaxLength: 100);
        }
    }
}
