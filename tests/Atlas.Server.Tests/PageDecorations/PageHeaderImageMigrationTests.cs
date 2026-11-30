using Npgsql;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.PageDecorations;

/// <summary>Migration 2026120160 over an installation's rows (plan §7a): every space keeps the header image off and every decorated page
/// inherits it, so the update shows no image on any existing page and keeps its icon.</summary>
public sealed class PageHeaderImageMigrationTests
{
    private const long Version = 2026120160;
    private const string Writer = "00000000-0000-0000-0000-000000000001", Space = "00000000-0000-0000-0000-00000000000a",
        Page = "00000000-0000-0000-0000-0000000000a1";

    [PostgreSqlFact]
    public async Task Existing_spaces_and_decorated_pages_change_nothing()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_page_header_upgrade_");
        await Atlas.Server.Tests.Events.OutboxTests.ApplyBeforeAsync(schema.ConnectionString, Version);
        await ExecuteAsync(schema.ConnectionString, $"""
            INSERT INTO "UserAccount"("Id","Username","DisplayName","IsWikiAdmin","IsActive","SecurityStamp") VALUES ('{Writer}','writer','Writer',false,true,'stamp');
            INSERT INTO "Space"("Id","Name","Icon","Color") VALUES('{Space}','First','book-open','blue');
            INSERT INTO "Page"("Id","SpaceId","OwnerId","Version") VALUES ('{Page}','{Space}','{Writer}',1);
            INSERT INTO "PageDecoration"("PageId","RevisionId","Icon","Color") VALUES ('{Page}',gen_random_uuid(),'server','teal-2');
            """);

        await AtlasMigrations.MigrateAsync(schema.ConnectionString);

        Assert.Equal("Off", await ScalarAsync(schema.ConnectionString, $"""SELECT "PageHeaderImage" FROM "Space" WHERE "Id"='{Space}'"""));
        Assert.Equal("server|teal-2|Inherit|||False", await ScalarAsync(schema.ConnectionString, $"""
            SELECT concat_ws('|',"Icon","Color","HeaderImage",coalesce("HeaderCatalogKey",''),coalesce("HeaderAttachmentId"::text,''),
              initcap("HeaderTinted"::text)) FROM "PageDecoration" WHERE "PageId"='{Page}'
            """));
        // The checks hold: an unknown setting, or a drawing without its key, is refused.
        await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(schema.ConnectionString, $"""UPDATE "Space" SET "PageHeaderImage"='Auto' WHERE "Id"='{Space}'"""));
        await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(schema.ConnectionString, $"""UPDATE "PageDecoration" SET "HeaderImage"='Catalog' WHERE "PageId"='{Page}'"""));
    }

    private static async Task<object?> ScalarAsync(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        return await command.ExecuteScalarAsync();
    }

    private static Task ExecuteAsync(string connectionString, string sql) => ScalarAsync(connectionString, sql);
}
