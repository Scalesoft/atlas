using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Backups.Archive;
using Atlas.Server.Features.Collaboration;
using Atlas.Server.Features.Collaboration.Commands;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Tests.ApiActivity;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Wolverine;
using Xunit;

namespace Atlas.Server.Tests.Collaboration;

/// <summary>
/// 5.5 (SYNC-1): a write that replaces the live document never deletes text the server acknowledged. What the actor typed and nothing
/// saved yet becomes their revision first, then the write runs, at the version its client read before that.
/// </summary>
public sealed class AcknowledgedEditsTests
{
    /// <summary>The live log takes it, a revision does not (Rules.RequireMarkdownSize).</summary>
    private static readonly string OverLimit = new('a', 1_000_001);

    [PostgreSqlFact]
    public async Task Trash_of_a_subtree_keeps_what_the_actor_typed_in_its_pages()
    {
        await using var f = await Fixture.CreateAsync();
        var root = await f.PageAsync("Kořen");
        var child = await f.PageAsync("Dítě", root);
        await f.TypeAsync(root, "Napsáno v kořeni.");
        await f.TypeAsync(child, "Napsáno v dítěti.");

        var tree = await f.TreeVersionAsync();
        await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Post, $"/api/pages/{root}/trash",
            new { includeSubtree = true, expectedTreeVersion = tree, expectedVersion = 1 }), HttpStatusCode.OK);

        await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Post, $"/api/pages/{root}/untrash",
            new { includeSubtree = true, expectedTreeVersion = await f.TreeVersionAsync() }), HttpStatusCode.OK);
        Assert.Equal("Napsáno v kořeni.", await f.TextAsync(root));
        Assert.Equal("Napsáno v dítěti.", await f.TextAsync(child));
    }

    [PostgreSqlFact]
    public async Task Trash_of_a_space_keeps_what_the_actor_typed()
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        await f.TypeAsync(page, "Napsáno.");

        Assert.Equal(HttpStatusCode.NoContent, (await f.SendAsync(HttpMethod.Post, $"/api/spaces/{f.SpaceId}/trash", new { name = f.SpaceName })).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await f.SendAsync(HttpMethod.Post, $"/api/spaces/{f.SpaceId}/restore", new { })).StatusCode);
        Assert.Equal("Napsáno.", await f.TextAsync(page));
    }

    [PostgreSqlTheory]
    [InlineData("restore")]
    [InlineData("source")]
    [InlineData("save")]
    public async Task A_write_that_replaces_the_page_keeps_what_the_actor_typed_in_its_history(string write)
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        var first = (Guid)(await f.Site.ScalarAsync("SELECT \"Id\" FROM \"PageRevision\" WHERE \"PageId\"=@page", ("page", page)))!;
        await f.TypeAsync(page, "Napsáno.");

        var content = Fixture.Rich("Nahrazeno.");
        var response = write switch
        {
            "restore" => await f.SendAsync(HttpMethod.Post, $"/api/pages/{page}/restore", new { revisionId = first, expectedVersion = 1 }),
            "source" => await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}/source", new { contentJson = content, expectedVersion = 1 }),
            _ => await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}", new { title = "Stránka", contentJson = content, expectedVersion = 1 })
        };

        Assert.Equal(3, (await AtlasHttpSite.Json(response, HttpStatusCode.OK))["version"]!.GetValue<int>());
        Assert.Equal(write == "restore" ? "Text." : "Nahrazeno.", await f.TextAsync(page));
        Assert.Equal($"2:web:{f.UserId}:Napsáno.", await f.Site.ScalarAsync("""
            SELECT "Version" || ':' || "Channel" || ':' || "AuthorId" || ':' || trim(both E'\n' from "Markdown") FROM "PageRevision" WHERE "PageId"=@page AND "Version"=2
            """, ("page", page)));
    }

    /// <summary>The version read before the checkpoint is accepted only when nothing but the checkpoint moved the page since.</summary>
    [PostgreSqlFact]
    public async Task A_stale_version_stays_a_conflict_and_the_typed_text_waits_in_the_log()
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}",
            new { title = "Stránka", contentJson = Fixture.Rich("Text. Druhá verze."), expectedVersion = 1 }), HttpStatusCode.OK);
        await f.TypeAsync(page, "Napsáno.");

        var refused = await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}/source",
            new { contentJson = Fixture.Rich("Nahrazeno."), expectedVersion = 1 }), HttpStatusCode.Conflict);

        Assert.Equal("version_conflict", refused["code"]!.GetValue<string>());
        Assert.Equal(1L, await f.UnsavedAsync(page));
    }

    /// <summary>A write refused before it reaches the live document changes nothing, so the confirmed one goes at the same version.</summary>
    [PostgreSqlFact]
    public async Task Trash_that_asks_about_subpages_leaves_the_version_its_confirmation_names()
    {
        await using var f = await Fixture.CreateAsync();
        var root = await f.PageAsync("Kořen");
        await f.PageAsync("Dítě", root);
        await f.TypeAsync(root, "Napsáno.");
        var tree = await f.TreeVersionAsync();
        Task<HttpResponseMessage> TrashAsync(bool includeSubtree)
            => f.SendAsync(HttpMethod.Post, $"/api/pages/{root}/trash", new { includeSubtree, expectedTreeVersion = tree, expectedVersion = 1 });

        var asked = await AtlasHttpSite.Json(await TrashAsync(false), HttpStatusCode.Conflict);

        Assert.Equal("subtree_confirmation_required", asked["code"]!.GetValue<string>());
        await AtlasHttpSite.Json(await TrashAsync(true), HttpStatusCode.OK);
        Assert.Equal("Napsáno.", await f.TextAsync(root));
    }

    /// <summary>What nobody can store (a text over the limit) must not refuse its own author for ever: the write
    /// replaces it, as they asked. A colleague's still refuses.</summary>
    [PostgreSqlTheory]
    [InlineData("trash", true)]
    [InlineData("restore", true)]
    [InlineData("trash", false)]
    public async Task Own_edits_that_cannot_be_stored_do_not_block_the_write_for_ever(string write, bool own)
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        var first = (Guid)(await f.Site.ScalarAsync("SELECT \"Id\" FROM \"PageRevision\" WHERE \"PageId\"=@page", ("page", page)))!;
        var author = own ? f.UserId : await f.ColleagueAsync(page);
        await f.TypeAsync(page, OverLimit, author);

        var response = write == "trash"
            ? await f.SendAsync(HttpMethod.Post, $"/api/pages/{page}/trash", new { includeSubtree = false, expectedTreeVersion = await f.TreeVersionAsync(), expectedVersion = 1 })
            : await f.SendAsync(HttpMethod.Post, $"/api/pages/{page}/restore", new { revisionId = first, expectedVersion = 1 });

        Assert.Equal(own ? HttpStatusCode.OK : HttpStatusCode.Conflict, response.StatusCode);
    }

    /// <summary>The server's own checkpoint of such content ends without a failure: every retry would refuse the same, and each message became
    /// a dead letter the administrator was asked to look at. The text waits in the log; the editor tells its author.</summary>
    [PostgreSqlFact]
    public async Task A_checkpoint_of_edits_that_cannot_be_stored_is_no_failed_message()
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        await f.TypeAsync(page, OverLimit);
        var generation = (Guid)(await f.Site.ScalarAsync("SELECT \"Generation\" FROM \"PageCollaboration\" WHERE \"PageId\"=@page", ("page", page)))!;
        await using var scope = f.Site.Services.CreateAsyncScope();

        await scope.ServiceProvider.GetRequiredService<IMessageBus>().InvokeAsync(new CheckpointLivePage(page, generation)); // does not throw

        Assert.Equal(1L, await f.Site.ScalarAsync("SELECT count(*) FROM \"CollaborationUpdate\" WHERE \"PageId\"=@page", ("page", page)));
    }

    /// <summary>One request is one entry of the audit, however many times the write ran; a refused one is there too.</summary>
    [PostgreSqlFact]
    public async Task The_api_audits_a_write_over_the_actors_own_typing_once()
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        var refused = await f.PageAsync("Kolegova");
        await f.TypeAsync(page, "Napsáno.");
        await f.TypeAsync(refused, "Napsal kolega.", await f.ColleagueAsync(refused));
        using var api = await f.ApiAsync();

        foreach (var (id, expected) in new[] { (page, HttpStatusCode.OK), (refused, HttpStatusCode.Conflict) })
        {
            var response = await api.PostAsJsonAsync($"/api/v1/pages/{id}/trash",
                new { includeSubtree = false, expectedTreeVersion = await f.TreeVersionAsync(), expectedVersion = 1 });
            Assert.Equal(expected, response.StatusCode);
        }

        Assert.Equal("page.trash:ok,page.trash:collaboration_unsaved", await f.Site.ScalarAsync("""
            SELECT string_agg("Operation" || ':' || "Outcome", ',' ORDER BY "Id") FROM "ApiActivity" WHERE "ActorId"=@actor
            """, ("actor", f.UserId)));
    }

    /// <summary>The last to type was deactivated: nobody of the page's authors stores their text any more, so the restoring administrator does.</summary>
    [PostgreSqlFact]
    public async Task A_restore_of_an_archive_stores_what_a_deactivated_person_typed()
    {
        await using var f = await Fixture.CreateAsync("acknowledged-restore");
        var page = await f.PageAsync("Stránka");
        var import = f.Site.Services.GetRequiredService<WikiBackupImport>();
        using var archive = await f.Site.Services.GetRequiredService<WikiBackupArchive>().CreateAsync("full", default);
        var gone = await f.ColleagueAsync(page);
        await f.TypeAsync(page, "Napsáno.", gone);
        await f.Site.ScalarAsync("UPDATE \"UserAccount\" SET \"IsActive\"=false WHERE \"Id\"=@user", ("user", gone));

        await using var zip = File.OpenRead(archive.Path);
        await import.ImportAsync(zip, "restore", f.UserId, default);

        Assert.Equal("Text.", await f.TextAsync(page));
        Assert.Equal(1L, await f.Site.ScalarAsync("SELECT count(*) FROM \"PageRevision\" WHERE \"PageId\"=@page AND \"Version\"=2 AND \"Markdown\" LIKE 'Napsáno.%'", ("page", page)));
    }

    /// <summary>SYNC-2: the restore of an archive over existing pages stores what anyone typed in them first, as every other write.</summary>
    [PostgreSqlFact]
    public async Task A_restore_of_an_archive_keeps_what_was_typed_in_its_pages()
    {
        // A site of its own: an archive holds every page of the installation and the restore writes them all.
        await using var f = await Fixture.CreateAsync("acknowledged-restore");
        var page = await f.PageAsync("Stránka");
        var import = f.Site.Services.GetRequiredService<WikiBackupImport>();
        using var archive = await f.Site.Services.GetRequiredService<WikiBackupArchive>().CreateAsync("full", default);
        await f.TypeAsync(page, "Napsáno.");

        await using var zip = File.OpenRead(archive.Path);
        await import.ImportAsync(zip, "restore", f.UserId, default);

        Assert.Equal("Text.", await f.TextAsync(page));
        Assert.Equal(1L, await f.Site.ScalarAsync("SELECT count(*) FROM \"PageRevision\" WHERE \"PageId\"=@page AND \"Version\"=2 AND \"Markdown\" LIKE 'Napsáno.%'", ("page", page)));
    }

    private sealed class Fixture : IAsyncDisposable
    {
        private static readonly YjsDocumentMaterializer Reader = new(HostDocumentValidator.Instance.Schema);
        private static readonly YjsDocumentWriter Writer = new(HostDocumentValidator.Instance.Schema);

        private static readonly MarkdownDocumentSchema HostSchema = new(HostDocumentValidator.Instance.Schema.SchemaRevision, HostDocumentValidator.Instance.Schema.Profile,
            HostDocumentValidator.Instance.Schema.Plugins.Values.Select(plugin => new MarkdownSchemaPlugin(plugin.Id, plugin.Version)).ToArray());

        private readonly HttpClient m_client;

        private Fixture(AtlasHttpSite site, HttpClient client, Guid userId, string spaceId, string spaceName)
            => (Site, m_client, UserId, SpaceId, SpaceName) = (site, client, userId, spaceId, spaceName);

        public AtlasHttpSite Site { get; }
        public Guid UserId { get; }
        public string SpaceId { get; }
        public string SpaceName { get; }

        public static async Task<Fixture> CreateAsync(string? sharedAs = null)
        {
            var site = await AtlasHttpSite.CreateAsync("atlas_acknowledged_", sharedAs: sharedAs);
            var client = site.Client();
            var account = await site.CompleteSetupAsync(client);
            var name = TestLogin.For("Prostor");
            var space = await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(client, HttpMethod.Post, "/api/spaces", new { name }), HttpStatusCode.OK);
            return new Fixture(site, client, Guid.Parse(account["id"]!.GetValue<string>()), space["id"]!.GetValue<string>(), name);
        }

        public Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, object body) => AtlasHttpSite.SendAsync(m_client, method, path, body);

        public async Task<Guid> PageAsync(string title, Guid? parentId = null)
            => Guid.Parse((await AtlasHttpSite.Json(await SendAsync(HttpMethod.Post, "/api/pages",
                new { spaceId = SpaceId, parentId, title, contentJson = Rich("Text."), markdown = "" }), HttpStatusCode.OK))["id"]!.GetValue<string>());

        public async Task<long> TreeVersionAsync()
            => (await AtlasHttpSite.Json(await m_client.GetAsync($"/api/spaces/{SpaceId}/tree"), HttpStatusCode.OK))["version"]!.GetValue<long>();

        public async Task<string> TextAsync(Guid page)
            => ((string)(await Site.ScalarAsync("SELECT \"Markdown\" FROM \"PageRevision\" WHERE \"PageId\"=@page AND \"ActiveTo\" IS NULL", ("page", page)))!).Trim();

        /// <summary>A colleague who writes in the space and in <paramref name="page"/>, published so that they see it.</summary>
        public async Task<Guid> ColleagueAsync(Guid page)
        {
            await AtlasHttpSite.Json(await SendAsync(HttpMethod.Post, $"/api/pages/{page}/publish", new { expectedVersion = 1 }), HttpStatusCode.OK);
            var (id, web) = await ApiActivityTests.InviteAsync(Site, m_client, "colleague");
            web.Dispose();
            Assert.Equal(HttpStatusCode.NoContent, (await SendAsync(HttpMethod.Put, $"/api/spaces/{SpaceId}/access",
                new { userId = id, role = "Writer", expectedVersion = (string?)null })).StatusCode);
            return Guid.Parse(id);
        }

        /// <summary>A client of the actor's personal API token.</summary>
        public async Task<HttpClient> ApiAsync()
            => (await ApiActivityTests.IssueTokenAsync(Site, m_client, UserId.ToString(), "write", ["read", "write"])).Client;

        /// <summary>How many acknowledged updates no revision holds.</summary>
        public async Task<long> UnsavedAsync(Guid page)
            => (long)(await Site.ScalarAsync("SELECT \"Sequence\" - coalesce(\"LastSavedSequence\", 0) FROM \"PageCollaboration\" WHERE \"PageId\"=@page", ("page", page)))!;

        /// <summary>Typing as the relay acknowledges it, the actor's unless <paramref name="author"/>: the page's one paragraph becomes <paramref name="text"/> in the live log.</summary>
        public async Task TypeAsync(Guid page, string text, Guid? author = null)
        {
            Assert.True(await Site.Services.GetRequiredService<LiveSeeds>().EnsureAsync(page, default));
            var generation = (Guid)(await Site.ScalarAsync("SELECT \"Generation\" FROM \"PageCollaboration\" WHERE \"PageId\"=@page", ("page", page)))!;
            await using var hold = await Site.Services.GetRequiredService<LiveDocumentWriter>().HoldAsync(new WikiDocumentId(page, generation).ToString(), default);
            var before = JsonDocument.Parse(Reader.Materialize(hold!.Snapshot, hold.Updates.Select(update => (ReadOnlyMemory<byte>)update)))
                .RootElement.GetProperty("content")[0].GetProperty("content")[0].GetProperty("text").GetString()!;
            using var target = JsonDocument.Parse(Rich(text));
            Assert.NotEqual(before, text);
            // As a browser writes it: nothing but the relay looks at it, so it may be over the limit of a revision.
            var update = Writer.Write(hold.Snapshot, hold.Updates.Select(update => (ReadOnlyMemory<byte>)update), target.RootElement.GetProperty("document"), 4711).Update;
            await hold.AppendAsync(new CollabUser((author ?? UserId).ToString(), "Autor"), update, null!, default);
        }

        public static string Rich(string text)
            => $$$"""{"format":"atlas-rich","version":1,"document":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"{{{text}}}"}]}]}}""";

        public async ValueTask DisposeAsync()
        {
            m_client.Dispose();
            await Site.DisposeAsync();
        }
    }
}
