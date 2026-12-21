using System.Net;
using System.Text.Json;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Backups.Archive;
using Atlas.Server.Features.Collaboration;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atlas.Server.Tests.Collaboration;

/// <summary>
/// 5.5 (SYNC-1): a write that replaces the live document never deletes text the server acknowledged. What the actor typed and nothing
/// saved yet becomes their revision first, then the write runs, at the version its client read before that.
/// </summary>
public sealed class AcknowledgedEditsTests
{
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
    public async Task A_stale_version_stays_a_conflict_and_the_typed_text_is_saved_all_the_same()
    {
        await using var f = await Fixture.CreateAsync();
        var page = await f.PageAsync("Stránka");
        await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}",
            new { title = "Stránka", contentJson = Fixture.Rich("Text. Druhá verze."), expectedVersion = 1 }), HttpStatusCode.OK);
        await f.TypeAsync(page, "Napsáno.");

        var refused = await AtlasHttpSite.Json(await f.SendAsync(HttpMethod.Put, $"/api/pages/{page}/source",
            new { contentJson = Fixture.Rich("Nahrazeno."), expectedVersion = 1 }), HttpStatusCode.Conflict);

        Assert.Equal("version_conflict", refused["code"]!.GetValue<string>());
        Assert.Equal("Napsáno.", await f.TextAsync(page));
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

        /// <summary>The actor's typing as the relay acknowledges it: the page's one paragraph becomes <paramref name="text"/> in the live log.</summary>
        public async Task TypeAsync(Guid page, string text)
        {
            Assert.True(await Site.Services.GetRequiredService<LiveSeeds>().EnsureAsync(page, default));
            var generation = (Guid)(await Site.ScalarAsync("SELECT \"Generation\" FROM \"PageCollaboration\" WHERE \"PageId\"=@page", ("page", page)))!;
            await using var hold = await Site.Services.GetRequiredService<LiveDocumentWriter>().HoldAsync(new WikiDocumentId(page, generation).ToString(), default);
            var before = JsonDocument.Parse(Reader.Materialize(hold!.Snapshot, hold.Updates.Select(update => (ReadOnlyMemory<byte>)update)))
                .RootElement.GetProperty("content")[0].GetProperty("content")[0].GetProperty("text").GetString()!;
            using var target = JsonDocument.Parse(Rich(text));
            Assert.NotEqual(before, text);
            var update = await Site.Services.GetRequiredService<ILiveWriteAuthority>().WriteAsync(HostSchema, hold.Snapshot, hold.Updates,
                target.RootElement.GetProperty("document"), hold.Sequence + 1, default);
            await hold.AppendAsync(new CollabUser(UserId.ToString(), "Autor"), update, null!, default);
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
