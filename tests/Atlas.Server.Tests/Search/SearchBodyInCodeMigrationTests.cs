using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using Atlas.Server.Features.Search;
using Atlas.Server.Features.Search.Domain;
using Atlas.Server.Platform.Content;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Tests.Platform;
using Npgsql;
using Xunit;

namespace Atlas.Server.Tests.Search;

public sealed class SearchBodyInCodeMigrationTests
{
    /// <summary>Migration 2026121310 over a 5.4 development installation: a page whose Markdown carries its specification has the
    /// document the database wrote until then (the specification twice), a plain page the same document either way. The migration
    /// queues search.documents-rebuild, whose run writes the specification once and leaves the plain page's document as it was; a
    /// second run changes nothing.</summary>
    [PostgreSqlFact]
    public async Task Migration_2026121310_queues_the_rebuild_that_indexes_a_carried_specification_once()
    {
        const string Owner = "00000000-0000-0000-0000-0000000000a1", Space = "00000000-0000-0000-0000-0000000000a2",
            ApiPage = "00000000-0000-0000-0000-0000000000a3", ApiRevision = "00000000-0000-0000-0000-0000000000a4",
            PlainPage = "00000000-0000-0000-0000-0000000000a5", PlainRevision = "00000000-0000-0000-0000-0000000000a6";
        await using var schema = await DisposableSchema.CreateAsync("atlas_search_body_migration_");
        await Events.OutboxTests.ApplyBeforeAsync(schema.ConnectionString, 2026121310);
        var markdown = EditorMarkdownWriter.Write(new JsonObject
        {
            ["type"] = "doc", ["content"] = new JsonArray(RichNodes.Node("paragraph", RichNodes.Text("Popis API")), SearchBodyTests.Api(SearchBodyTests.Spec)),
        });
        Assert.Contains("```a-openapi", markdown, StringComparison.Ordinal);
        var content = SearchBodyTests.Content(RichNodes.Node("paragraph", RichNodes.Text("Popis API")), SearchBodyTests.Api(SearchBodyTests.Spec));
        var plain = SearchBodyTests.Content(RichNodes.Node("paragraph", RichNodes.Text("Jen text")));
        await using (var connection = new NpgsqlConnection(schema.ConnectionString))
        {
            await connection.OpenAsync();
            await using var seed = new NpgsqlCommand($"""
                INSERT INTO "UserAccount"("Id","Username","DisplayName","IsWikiAdmin","IsActive","SecurityStamp") VALUES('{Owner}','owner','Owner',false,true,'stamp');
                INSERT INTO "Space"("Id","Name","Icon","Color") VALUES('{Space}','Space','book-open','blue');
                INSERT INTO "Page"("Id","SpaceId","OwnerId","Version") VALUES('{ApiPage}','{Space}','{Owner}',1),('{PlainPage}','{Space}','{Owner}',1);
                INSERT INTO "PageRevision"("Id","PageId","Version","Title","ContentJson","Markdown","AuthorId","ActiveFrom","Channel")
                  VALUES('{ApiRevision}','{ApiPage}',1,'API',@content,@markdown,'{Owner}','2026-12-01T00:00:00Z','web'),
                        ('{PlainRevision}','{PlainPage}',1,'Plain',@plain,'Jen text','{Owner}','2026-12-01T00:00:00Z','web');
                UPDATE "Page" SET "PublishedRevisionId"='{ApiRevision}' WHERE "Id"='{ApiPage}';
                UPDATE "Page" SET "PublishedRevisionId"='{PlainRevision}' WHERE "Id"='{PlainPage}';
                """, connection);
            seed.Parameters.AddWithValue("content", content);
            seed.Parameters.AddWithValue("markdown", markdown);
            seed.Parameters.AddWithValue("plain", plain);
            await seed.ExecuteNonQueryAsync();
        }
        // The documents as the 5.4 development build wrote them: the body of the statement before 2026121310.
        await SearchRebuild.AllAsync(schema.ConnectionString);
        await using (var connection = new NpgsqlConnection(schema.ConnectionString))
        {
            await connection.OpenAsync();
            await using var stale = new NpgsqlCommand($"""
                UPDATE "SearchDocument" SET "Body"=({SearchBodyTests.StoredBodySql}) WHERE "PageId"='{ApiPage}'
                """, connection);
            stale.Parameters.AddWithValue("markdown", markdown);
            stale.Parameters.AddWithValue("content", content);
            await stale.ExecuteNonQueryAsync();
        }
        const string Body = "SELECT \"Body\" FROM \"SearchDocument\" WHERE \"PageId\"='" + ApiPage + "'";
        Assert.Equal(2, ((string)(await Events.OutboxTests.ScalarAsync(schema.ConnectionString, Body))!).Split("Seznam faktur").Length - 1);
        const string Documents = """
            SELECT string_agg(d."PageId" || '|' || d."Body" || '|' || d."Vector"::text || '|' || w."Vector"::text, E'\n' ORDER BY d."PageId")
            FROM "SearchDocument" d JOIN "WorkingSearchDocument" w ON w."PageId"=d."PageId"
            """;
        const string PlainDocument = "SELECT \"Body\" || \"Vector\"::text FROM \"SearchDocument\" WHERE \"PageId\"='" + PlainPage + "'";
        var plainBefore = await Events.OutboxTests.ScalarAsync(schema.ConnectionString, PlainDocument);

        await using var host = await AtlasTestHost.CreateAsync(schema);
        Assert.Equal("1,Aktualizace na verzi 5.4 (specifikace OpenAPI ve vyhledávání jednou)", await Events.OutboxTests.ScalarAsync(host.ConnectionString, $"""
            SELECT count(*) || ',' || min("Reason") FROM "JobRun" WHERE "JobId"='{SearchDocumentsRebuildJob.JobId}' AND "State"='queued'
            """));
        var runner = host.Services.GetRequiredService<IJobRunner>();
        await runner.RunToEndAsync(SearchDocumentsRebuildJob.JobId, "Test");

        Assert.Equal(SearchText.Body(markdown, content), await Events.OutboxTests.ScalarAsync(host.ConnectionString, Body));
        Assert.Equal(1, ((string)(await Events.OutboxTests.ScalarAsync(host.ConnectionString, Body))!).Split("Seznam faktur").Length - 1);
        Assert.Equal(plainBefore, await Events.OutboxTests.ScalarAsync(host.ConnectionString, PlainDocument));
        var rebuilt = await Events.OutboxTests.ScalarAsync(host.ConnectionString, Documents);
        await runner.RunToEndAsync(SearchDocumentsRebuildJob.JobId, "Test again");
        Assert.Equal(rebuilt, await Events.OutboxTests.ScalarAsync(host.ConnectionString, Documents));
    }
}
