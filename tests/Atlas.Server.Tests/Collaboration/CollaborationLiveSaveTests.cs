using System.Text.Json;
using Atlas.Server.Features.Pages.Contracts;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Collaboration;

/// <summary>COL2-11: a writer of a live session saves after another writer of the same session saved (or published) meanwhile.</summary>
public sealed class CollaborationLiveSaveTests
{
    [PostgreSqlFact]
    public async Task A_live_save_over_a_version_saved_by_the_same_session_is_no_conflict_but_a_title_or_foreign_save_still_is()
    {
        await using var f = await CollaborationFixture.CreateAsync();
        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1), default);
        // A saves the live document: version 2, the session's checkpoint.
        Assert.Equal(2, (await f.Pages.SaveAsync(f.Page.Id, new("Živě", f.Page.ContentJson, "", 1, opened.Generation), f.Writer, default)).Version);
        // B still knows version 1. Its live save holds what A saved, so it goes through.
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [2]);
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(2), default);
        Assert.Equal(2, (await f.Pages.SaveAsync(f.Page.Id, new("Živě", f.Page.ContentJson, "", 1, opened.Generation), f.Writer, default)).Version);
        // The title is not live: an older title would undo A's, so that stays a conflict.
        Assert.Equal("version_conflict", (await Assert.ThrowsAsync<ApiException>(() =>
            f.Pages.SaveAsync(f.Page.Id, new("Starý název", f.Page.ContentJson, "", 1, opened.Generation), f.Writer, default))).Code);
        // Without the session's generation the version guard is unchanged.
        Assert.Equal("version_conflict", (await Assert.ThrowsAsync<ApiException>(() =>
            f.Pages.SaveAsync(f.Page.Id, new("Živě", f.Page.ContentJson, "", 1), f.Writer, default))).Code);
    }

    /// <summary>
    /// storage-export e2e: a writer's editor rejoins after an API save (which declares no plugins) and checkpoints the same document with
    /// the editor's plugin declarations. That changes nothing: no new revision supersedes the saved one (the PDF autosync exports it).
    /// </summary>
    [PostgreSqlFact]
    public async Task A_live_save_of_the_stored_document_with_the_editors_plugin_declarations_is_no_new_revision()
    {
        await using var f = await CollaborationFixture.CreateAsync();
        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1), default);
        var declared = f.Page.ContentJson.Replace("\"version\":1,", "\"version\":1,\"plugins\":[{\"id\":\"toc\",\"version\":1}],");
        Assert.NotEqual(f.Page.ContentJson, declared);

        Assert.Equal(1, (await f.Pages.SaveAsync(f.Page.Id, new("Initial", declared, "", 1, opened.Generation), f.Writer, default)).Version);
        Assert.Equal(1, await f.RevisionCount());
    }

    /// <summary>
    /// 5.4 UI audit: a page that ends with a block (a code block, an OpenAPI specification) opened by a writer was saved as a new
    /// revision with nobody typing. The session is seeded with the document as the editor opens it (BrowserSeed: the trailing paragraph,
    /// the table repair, the chart references), and its checkpoint is that document: the same page, no revision.
    /// </summary>
    [PostgreSqlFact]
    public async Task A_live_save_of_the_stored_document_as_the_editor_opens_it_is_no_new_revision()
    {
        await using var f = await CollaborationFixture.CreateAsync();
        const string Blocks = "{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Kód:\"}]},"
            + "{\"type\":\"codeBlock\",\"attrs\":{\"language\":\"ts\"},\"content\":[{\"type\":\"text\",\"text\":\"const a = 1\"}]}";
        string Document(string content) => "{\"type\":\"doc\",\"content\":[" + content + "]}";
        string Envelope(string content) => "{\"format\":\"atlas-rich\",\"version\":1,\"document\":" + Document(content) + "}";
        var stored = await f.Pages.SaveAsync(f.Page.Id, new("Initial", Envelope(Blocks), "", f.Page.Version), f.Writer, default);
        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        const string Opened = Blocks + ",{\"type\":\"paragraph\"}";
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1, Document(Opened)), default);

        var seeded = Envelope(Opened);
        Assert.Equal(stored.Version, (await f.Pages.SaveAsync(f.Page.Id, new("Initial", seeded, "", stored.Version, opened.Generation), f.Writer, default)).Version);
        Assert.Equal(2, await f.RevisionCount());
    }

    /// <summary>
    /// 5.4 release candidate: a page stored by an older release, opened by a writer, was saved as a new revision with nobody typing. The
    /// editor holds the same document in its own form: the current envelope and plugin declarations, no attribute at its default (a
    /// heading's level 1, a link's target and rel), adjacent text with the same marks as one node, a paragraph after a final list. Only a
    /// change of the content itself (here a heading's level) is a new revision.
    /// </summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_live_save_of_a_page_stored_by_an_older_release_is_a_new_revision_only_when_its_content_changed(bool changed)
    {
        await using var f = await CollaborationFixture.CreateAsync();
        const string Link = """{"type":"link","attrs":{"href":"https://example.test/accounts","target":"_blank","rel":"noopener noreferrer"}}""";
        const string Legacy = """{"format":"scalesoft-rich","version":1,"document":{"type":"doc","content":[""" +
            """{"type":"heading","attrs":{"level":1,"headingId":"nasazeni"},"content":[{"type":"text","text":"Nasazení"}]},""" +
            """{"type":"paragraph","content":[{"type":"text","text":"Účet "},{"type":"text","marks":[""" + Link + """],"text":"\\uzivatel"},""" +
            """{"type":"text","marks":[""" + Link + """],"text":" např. ab"}]},""" +
            """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Krok"}]}]}]}""" +
            """]},"plugins":[{"id":"heading-anchors","version":1}]}""";
        using (var session = f.Host.OpenSession())
        {
            var current = await session.QueryOver<PageRevision>().Where(x => x.PageId == f.Page.Id && x.ActiveTo == null).SingleOrDefaultAsync();
            current.ContentJson = Legacy;
            await session.FlushAsync();
        }
        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        var heading = changed ? """{"level":2,"headingId":"nasazeni"}""" : """{"headingId":"nasazeni"}""";
        var document = """{"type":"doc","content":[""" +
            """{"type":"heading","attrs":""" + heading + ""","content":[{"type":"text","text":"Nasazení"}]},""" +
            """{"type":"paragraph","content":[{"type":"text","text":"Účet "},""" +
            """{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/accounts"}}],"text":"\\uzivatel např. ab"}]},""" +
            """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Krok"}]}]}]},""" +
            """{"type":"paragraph"}]}""";
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1, document), default);

        var live = """{"format":"atlas-rich","version":1,"plugins":[{"id":"heading-anchors","version":2}],"document":""" + document + "}";
        Assert.Equal(f.Page.Version + (changed ? 1 : 0),
            (await f.Pages.SaveAsync(f.Page.Id, new("Initial", live, "", f.Page.Version, opened.Generation), f.Writer, default)).Version);
    }

    /// <summary>
    /// A page the 5.4 release candidate rewrote on open: its published revision in an older release's form, its current one the same
    /// document as the editor holds it (another envelope, a paragraph after the final block), so readers saw „changes to publish“ nobody
    /// made. The next unchanged save (a writer's editor checkpointing on open) carries the publication over to the current revision, its
    /// content as it is; a real unpublished change stays unpublished.
    /// </summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task An_unchanged_save_of_a_revision_equal_to_the_published_one_publishes_it_and_a_real_draft_stays_unpublished(bool draft)
    {
        await using var f = await CollaborationFixture.CreateAsync();
        const string Blocks = """{"type":"heading","attrs":{"level":1,"headingId":"nasazeni"},"content":[{"type":"text","text":"Nasazení"}]},""" +
            """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Krok"}]}]}]}""";
        var published = await f.Pages.SaveAsync(f.Page.Id, new("Initial",
            """{"format":"scalesoft-rich","version":1,"document":{"type":"doc","content":[""" + Blocks + """]},"plugins":[{"id":"heading-anchors","version":1}]}""",
            "", f.Page.Version), f.Writer, default);
        published = await f.Pages.PublishAsync(f.Page.Id, new PublishPageRequest(published.Version), f.Writer, default);
        var text = draft ? "Krok a další" : "Krok";
        var document = """{"type":"doc","content":[{"type":"heading","attrs":{"headingId":"nasazeni"},"content":[{"type":"text","text":"Nasazení"}]},""" +
            """{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":""" + JsonSerializer.Serialize(text) +
            """}]}]}]},{"type":"paragraph"}]}""";
        var editor = """{"format":"atlas-rich","version":1,"plugins":[{"id":"heading-anchors","version":2}],"document":""" + document + "}";
        // The rewrite as it happened: a revision of the same document in the editor's form, not published.
        var current = await f.Pages.SaveAsync(f.Page.Id, new("Initial", editor, "", published.Version), f.Writer, default);
        Assert.Equal(published.Version + 1, current.Version);
        Guid? Published() { using var session = f.Host.OpenSession(); return session.Get<Page>(f.Page.Id).PublishedRevisionId; }
        var before = Published();

        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1, document), default);
        Assert.Equal(current.Version, (await f.Pages.SaveAsync(f.Page.Id, new("Initial", editor, "", current.Version, opened.Generation), f.Writer, default)).Version);

        using var check = f.Host.OpenSession();
        var head = check.QueryOver<PageRevision>().Where(x => x.PageId == f.Page.Id && x.ActiveTo == null).SingleOrDefault();
        Assert.Equal(editor, head.ContentJson);
        Assert.Equal(draft ? before : head.Id, Published());
    }

    /// <summary>
    /// The same document in another form is no change, but a setting that differs only by being null is one where null is not the
    /// attribute's default: concealed content that never conceals again (its default 1500 ms), a link that opens in place (its default
    /// a new tab).
    /// </summary>
    [Theory]
    [InlineData("""{"type":"concealedContent","attrs":{"reveal":"button"},"content":[{"type":"paragraph","content":[{"type":"text","text":"Tajenka"}]}]}""",
        """{"type":"concealedContent","attrs":{"reveal":"button","reconcealAfterMs":null},"content":[{"type":"paragraph","content":[{"type":"text","text":"Tajenka"}]}]}""")]
    [InlineData("""{"type":"paragraph","content":[{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/a"}}],"text":"Odkaz"}]}""",
        """{"type":"paragraph","content":[{"type":"text","marks":[{"type":"link","attrs":{"href":"https://example.test/a","target":null}}],"text":"Odkaz"}]}""")]
    public async Task A_save_that_sets_an_attribute_to_null_where_null_is_not_its_default_is_a_new_revision(string before, string after)
    {
        await using var f = await CollaborationFixture.CreateAsync();
        string Envelope(string block) => """{"format":"atlas-rich","version":1,"plugins":[{"id":"concealed","version":2}],"document":{"type":"doc","content":[""" + block + "]}}";
        var stored = await f.Pages.SaveAsync(f.Page.Id, new("Initial", Envelope(before), "", f.Page.Version), f.Writer, default);

        Assert.Equal(stored.Version + 1, (await f.Pages.SaveAsync(f.Page.Id, new("Initial", Envelope(after), "", stored.Version), f.Writer, default)).Version);
    }

    /// <summary>
    /// Campaign 2026-11-05: the snapshotter went quiet after an update. A save waits (collaboration_pending, nothing stored) and goes through,
    /// with nothing of the log lost, once the next snapshotter (MarkdownSyncHub.TakeSnapshotterFromPassivePeer) stores a snapshot covering it.
    /// </summary>
    [PostgreSqlFact]
    public async Task A_save_waits_while_the_last_update_has_no_snapshot_and_goes_through_once_the_next_snapshotter_stores_one()
    {
        await using var f = await CollaborationFixture.CreateAsync();
        var opened = await f.Store.OpenAsync(f.Page.Id, f.Writer);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [1]);
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(1), default);
        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [2]); // the snapshotter's own update; then it falls silent

        for (var attempt = 0; attempt < 3; attempt++)
        {
            Assert.Equal("collaboration_pending", (await Assert.ThrowsAsync<ApiException>(() =>
                f.Pages.SaveAsync(f.Page.Id, new("Initial", f.Page.ContentJson, "", 1, opened.Generation), f.Writer, default))).Code);
        }
        Assert.Equal(1, await f.RevisionCount());

        await f.Append(opened.DocumentId, System.Guid.NewGuid(), [3]); // the next writer's update takes the role…
        await f.Store.FlushAsync(opened.DocumentId, CollaborationFixture.Snapshot(3), default); // …and its snapshot covers all three
        await f.Pages.SaveAsync(f.Page.Id, new("Initial", f.Page.ContentJson, "", 1, opened.Generation), f.Writer, default);
        using var session = f.Host.OpenSession();
        var state = await session.GetAsync<PageCollaboration>(f.Page.Id);
        Assert.Equal((3L, 3L), (state.Sequence, state.LastSavedSequence));
    }
}
