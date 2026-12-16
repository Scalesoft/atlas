using Atlas.Server.Features.Pages;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atlas.Server.Tests.Pages;

/// <summary>
/// Migration 2026121330 and the job pages.publication-heal over pages the 5.4 release candidate rewrote on open: a page published in an older
/// release's form whose working revision is the same document as the editor holds it (another envelope and plugin declarations, no default
/// attributes, merged text, a paragraph after the final list), a page with a real unpublished change, one renamed and not published, and one
/// whose working revision is the published one. The run moves the publication of the first to its working revision, keeping its publisher and
/// channel and closing the old record, and changes nothing else; a second run changes nothing.
/// </summary>
public sealed class PublicationHealMigrationTests
{
    private const string Writer = "00000000-0000-0000-0000-0000000000a1", Publisher = "00000000-0000-0000-0000-0000000000a2",
        Space = "00000000-0000-0000-0000-0000000000b1";

    private static string Legacy(string step) => """{"format":"scalesoft-rich","version":1,"document":{"type":"doc","content":[""" +
        """{"type":"heading","attrs":{"level":1,"headingId":"nasazeni"},"content":[{"type":"text","text":"Nasazení"}]},""" +
        """{"type":"paragraph","content":[{"type":"text","text":"Účet "},""" +
        """{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/a","target":"_blank","rel":"noopener noreferrer"}}],"text":"\\uzivatel"},""" +
        """{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/a","target":"_blank","rel":"noopener noreferrer"}}],"text":" např. ab"}]},""" +
        """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":""" + "\"" + step + "\"" +
        """}]}]}]}]},"plugins":[{"id":"heading-anchors","version":1}]}""";

    private static string Editor(string step) => """{"format":"atlas-rich","version":1,"plugins":[{"id":"heading-anchors","version":2},{"id":"toc","version":1}],"document":""" +
        """{"type":"doc","content":[{"type":"heading","attrs":{"headingId":"nasazeni"},"content":[{"type":"text","text":"Nasazení"}]},""" +
        """{"type":"paragraph","content":[{"type":"text","text":"Účet "},""" +
        """{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/a"}}],"text":"\\uzivatel např. ab"}]},""" +
        """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":""" + "\"" + step + "\"" +
        """}]}]}]},{"type":"paragraph"}]}}""";

    [PostgreSqlFact]
    public async Task Migration_2026121330_moves_the_publication_of_a_page_rewritten_on_open_and_leaves_drafts_content_and_history()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_publication_heal_");
        await OutboxTests.ApplyBeforeAsync(schema.ConnectionString, 2026121330);
        var (healed, draft, renamed, plain) = (Page(1), Page(2), Page(3), Page(4));
        var rows = new List<string>();
        var publications = new List<string>();
        foreach (var (page, title, working) in new[] { (healed, "Nasazení", Editor("Krok")), (draft, "Nasazení", Editor("Krok a další")), (renamed, "Nové jméno", Editor("Krok")) })
        {
            rows.Add($"('{Revision(page, 1)}','{page}',1,'Nasazení','{Legacy("Krok")}','md','{Writer}','2026-09-01T10:00:00Z','2026-12-16T12:00:00Z','legacy')");
            rows.Add($"('{Revision(page, 2)}','{page}',2,'{title}','{working}','md','{Writer}','2026-12-16T12:00:00Z',NULL,'web')");
            publications.Add($"('{Publication(page)}','{page}','{Revision(page, 1)}','{Publisher}','2026-09-01T10:00:00Z','legacy')");
        }
        rows.Add($"('{Revision(plain, 1)}','{plain}',1,'Hotová','{Legacy("Krok")}','md','{Writer}','2026-09-01T10:00:00Z',NULL,'legacy')");
        publications.Add($"('{Publication(plain)}','{plain}','{Revision(plain, 1)}','{Publisher}','2026-09-01T10:00:00Z','legacy')");
        await OutboxTests.ExecuteAsync(schema.ConnectionString, $"""
            INSERT INTO "UserAccount"("Id","Username","DisplayName","IsWikiAdmin","IsActive","SecurityStamp") VALUES
              ('{Writer}','writer','Writer',false,true,'stamp'), ('{Publisher}','publisher','Publisher',false,true,'stamp');
            INSERT INTO "Space"("Id","Name","Icon","Color") VALUES('{Space}','First','book-open','blue');
            INSERT INTO "Page"("Id","SpaceId","OwnerId","Version") VALUES ('{healed}','{Space}','{Writer}',2), ('{draft}','{Space}','{Writer}',2),
              ('{renamed}','{Space}','{Writer}',2), ('{plain}','{Space}','{Writer}',1);
            INSERT INTO "PageRevision"("Id","PageId","Version","Title","ContentJson","Markdown","AuthorId","ActiveFrom","ActiveTo","Channel") VALUES
              {string.Join(",\n", rows)};
            INSERT INTO "PagePublication"("Id","PageId","RevisionId","PublisherId","ActiveFrom","Channel") VALUES {string.Join(",\n", publications)};
            UPDATE "Page" p SET "PublishedRevisionId" = x."RevisionId" FROM "PagePublication" x WHERE x."PageId" = p."Id";
            """);
        await using var host = await AtlasTestHost.CreateAsync(schema, modules: TestModules.AllEnabled);
        Assert.Equal("1,Aktualizace na verzi 5.4 (publikace stránek otevřených bez úprav)", await OutboxTests.ScalarAsync(host.ConnectionString, $"""
            SELECT count(*) || ',' || min("Reason") FROM "JobRun" WHERE "JobId"='{PublicationHealJob.JobId}' AND "State"='queued'
            """));
        var runner = host.Services.GetRequiredService<IJobRunner>();
        async Task<string> Run() => (string)(await OutboxTests.ScalarAsync(host.ConnectionString, $"""
            SELECT concat_ws(',', "State", "Progress"->>'pages', "Progress"->>'healed') FROM "JobRun" WHERE "Id"={await runner.RunToEndAsync(PublicationHealJob.JobId, "Test")}
            """))!;
        // Every page's published revision, its open publication (revision, publisher, channel) and how many it has had, and all content.
        async Task<string> State() => (string)(await OutboxTests.ScalarAsync(host.ConnectionString, """
            SELECT string_agg(concat_ws('|', p."Id", p."PublishedRevisionId", o."RevisionId", o."PublisherId", o."Channel",
              (SELECT count(*) FROM "PagePublication" x WHERE x."PageId" = p."Id"),
              (SELECT string_agg(md5(r."ContentJson") || r."Title" || coalesce(r."ActiveTo"::text, '-'), ';' ORDER BY r."Version") FROM "PageRevision" r WHERE r."PageId" = p."Id")), E'\n' ORDER BY p."Id")
            FROM "Page" p LEFT JOIN "PagePublication" o ON o."PageId" = p."Id" AND o."ActiveTo" IS NULL
            """))!;
        var before = await State();

        Assert.Equal("succeeded,4,1", await Run());
        var after = await State();
        var expected = before.Replace($"{healed}|{Revision(healed, 1)}|{Revision(healed, 1)}|{Publisher}|legacy|1",
            $"{healed}|{Revision(healed, 2)}|{Revision(healed, 2)}|{Publisher}|legacy|2", StringComparison.Ordinal);
        Assert.NotEqual(before, expected);
        Assert.Equal(expected, after);

        Assert.Equal("succeeded,4,0", await Run());
        Assert.Equal(after, await State());
    }

    private static string Page(int n) => $"00000000-0000-0000-0000-0000000001{n:00}";
    private static string Revision(string page, int version) => page[..^4] + $"2{page[^2..]}{version}";
    private static string Publication(string page) => page[..^4] + $"3{page[^2..]}0";
}
