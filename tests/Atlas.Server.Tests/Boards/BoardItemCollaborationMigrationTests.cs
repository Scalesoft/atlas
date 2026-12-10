using Npgsql;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Boards;

/// <summary>Migration 2026121010 over a board that already has blocks: their live documents start empty, belong to the item, and
/// go when the item goes (the board's purge deletes items, so it deletes their documents with them).</summary>
public sealed class BoardItemCollaborationMigrationTests
{
    private const long Version = 2026121010;

    [PostgreSqlFact]
    public async Task A_blocks_document_belongs_to_its_item_and_its_log_to_its_generation()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_board_item_collab_upgrade_");
        await OutboxTests.ApplyBeforeAsync(schema.ConnectionString, Version);
        await ExecuteAsync(schema.ConnectionString, """
            INSERT INTO "UserAccount"("Id","Username","DisplayName","IsWikiAdmin","IsActive","SecurityStamp")
              VALUES('00000000-0000-0000-0000-000000000001','writer','Writer',false,true,'stamp');
            INSERT INTO "Space"("Id","Name","Icon","Color") VALUES('00000000-0000-0000-0000-00000000000a','First','book-open','blue');
            INSERT INTO "Board"("Id","SpaceId","Title","Sequence","CreatedAt","CreatedBy","UpdatedAt","IsTrashed","SortOrder") VALUES
              ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000a','Plan',2,now(),'00000000-0000-0000-0000-000000000001',now(),false,1024);
            INSERT INTO "BoardItem"("Id","BoardId","Kind","X","Y","Width","Height","Z","Version","IsDeleted","PropsJson") VALUES
              ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','block',0,0,320,200,0,1,false,
               '{"block":{"type":"codeBlock","attrs":{"language":null},"content":[{"type":"text","text":"a"}]}}'),
              ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000b1','block',400,0,320,200,1,2,false,
               '{"block":{"type":"codeBlock","attrs":{"language":null},"content":[{"type":"text","text":"b"}]}}');
            """);

        await AtlasMigrations.MigrateAsync(schema.ConnectionString);

        Assert.Equal(0L, await ScalarAsync(schema.ConnectionString, """SELECT count(*) FROM "BoardItemCollaboration" """));
        await ExecuteAsync(schema.ConnectionString, """
            INSERT INTO "BoardItemCollaboration"("ItemId","Generation","Sequence","UpdatedAt") VALUES
              ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d1',1,now()),
              ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000d2',0,now());
            INSERT INTO "BoardItemCollaborationUpdate"("ItemId","Generation","Sequence","ClientUpdateId","UserId","ReceivedAt","Payload") VALUES
              ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d1',1,gen_random_uuid(),
               '00000000-0000-0000-0000-000000000001',now(),'\x01');
            """);
        var foreign = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(schema.ConnectionString, """
            INSERT INTO "BoardItemCollaborationUpdate"("ItemId","Generation","Sequence","ClientUpdateId","UserId","ReceivedAt","Payload") VALUES
              ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000d2',1,gen_random_uuid(),
               '00000000-0000-0000-0000-000000000001',now(),'\x01')
            """));
        Assert.Equal("FK_BoardItemCollaborationUpdate_Document", foreign.ConstraintName);

        await ExecuteAsync(schema.ConnectionString, """DELETE FROM "BoardItem" WHERE "Id"='00000000-0000-0000-0000-0000000000c1'""");
        Assert.Equal("c2,0", await ScalarAsync(schema.ConnectionString, """
            SELECT string_agg(right("ItemId"::text,2),',') || ',' || (SELECT count(*) FROM "BoardItemCollaborationUpdate") FROM "BoardItemCollaboration"
            """));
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
