using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Tests.Collaboration;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Microsoft.AspNetCore.Mvc.Testing.Handlers;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static Atlas.Server.Tests.Boards.BoardItemDocumentTests;

namespace Atlas.Server.Tests.Boards;

/// <summary>
/// F2 review and audit: a batch into a block someone types in takes nothing before its rights are known, never discards typing it cannot
/// save, changes only what its author changed; the documents a batch ends are told after the live write released its gates; a block's
/// receipts are bounded in bytes; trashing a board ends its blocks' sessions at once; a batch into a block an editor still seeds succeeds.
/// </summary>
public sealed class BoardItemLiveWriteTests
{
    [PostgreSqlFact]
    public async Task A_batch_from_someone_who_may_not_edit_the_board_takes_and_writes_nothing_of_a_live_block()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var live = await LiveBlockAsync(site);
        var typed = System.Diagnostics.Stopwatch.StartNew();
        await TypeAsync(site.Services, live.Session, live.AdminId, "const a = 2"); // typing not yet in the block: what a refused batch must not take
        using var reader = site.Client();
        await BoardLiveHttpTests.AddReaderAsync(site, live.Admin, reader, live.Space);
        var other = await BoardAsync(live.Admin, live.Space);

        Assert.Equal(HttpStatusCode.Forbidden, (await SetBlockAsync(reader, live.Board, live.Item, "const r = 1")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await SetBlockAsync(live.Admin, other, live.Item, "const o = 1")).StatusCode);

        // The outbox writes the typing into the block on its own 3 s after it (BoardItemPropagationHandler.Delay): a run slower than that
        // (a loaded machine) sees that batch, the typist's own; never one of the refused writes.
        var batches = (await BatchesAsync(live.Admin, live.Board)).AsArray();
        var lastSaved = await LastSavedAsync(site, live);
        if (typed.Elapsed < TimeSpan.FromSeconds(3))
        {
            Assert.Empty(batches);
            Assert.Equal(0L, lastSaved);
        }
        Assert.All(batches, batch => Assert.Equal("const a = 2", batch!["changes"]![0]!["props"]!["block"]!["content"]![0]!["text"]!.GetValue<string>()));
    }

    [PostgreSqlFact]
    public async Task A_write_into_a_block_whose_typing_cannot_be_saved_is_refused_and_the_typing_stays()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var live = await LiveBlockAsync(site);
        var tooLong = "// " + new string('x', 70 * 1024); // over a block's 64 KB, within its document's 1 MiB
        await TypeAsync(site.Services, live.Session, live.AdminId, tooLong);

        var refused = await SetBlockAsync(live.Admin, live.Board, live.Item, "const b = 9");

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal("collaboration_unsaved", (await AtlasHttpSite.Json(refused, HttpStatusCode.Conflict))["code"]!.GetValue<string>());
        Assert.Contains(tooLong, await MaterializedAsync(site, live.Session));
        Assert.Empty((await BatchesAsync(live.Admin, live.Board)).AsArray());
    }

    /// <summary>SYNC-3: the undo of a delete gives back what was typed, not only what had reached the block; typing the block cannot take
    /// neither refuses the delete nor goes with it.</summary>
    [PostgreSqlTheory]
    [InlineData(0)]
    [InlineData(70 * 1024)] // over a block's 64 KB, within its document's 1 MiB
    public async Task Deleting_a_block_and_undoing_it_keeps_what_was_typed_in_it(int padding)
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var live = await LiveBlockAsync(site);
        var typed = "const typed = 2 //" + new string('x', padding);
        await TypeAsync(site.Services, live.Session, live.AdminId, typed);

        await ApplyAsync(live, new BoardChange("delete", ItemId: live.Item));
        await ApplyAsync(live, new BoardChange("restore", ItemId: live.Item));

        var reopened = await OpenAsync(live.Admin, live.Board, live.Item);
        Assert.Contains(typed, await MaterializedAsync(site, new BoardItemCollaborationSession(reopened, BoardItemDocumentId.Parse(reopened).Generation)));
    }

    /// <summary>SYNC-10: a batch beside the document waits for an edit being stored, and never deletes the document over it.</summary>
    [PostgreSqlFact]
    public async Task A_batch_beside_a_document_that_just_got_an_edit_is_refused_and_the_edit_stays()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));
        await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));

        await using var connection = new Npgsql.NpgsqlConnection(f.Host.ConnectionString);
        await connection.OpenAsync();
        await using var append = await connection.BeginTransactionAsync();
        await using (var command = new Npgsql.NpgsqlCommand($"""
            SELECT 1 FROM "BoardItem" WHERE "Id" = '{item}' FOR UPDATE;
            UPDATE "BoardItemCollaboration" SET "Sequence" = 1 WHERE "ItemId" = '{item}';
            """, connection, append))
        {
            await command.ExecuteNonQueryAsync();
        }
        var write = f.ApplyAsync(f.Writer, board,
            new BoardChange("set", ItemId: item, Props: (JsonObject)Code(item, "const b = 9").Item!.Props!.DeepClone()));
        await Task.WhenAny(write, Task.Delay(TimeSpan.FromSeconds(1)));
        await append.CommitAsync();

        Assert.Equal("collaboration_unsaved", (await Assert.ThrowsAsync<ApiException>(() => write)).Code);
        Assert.Equal(1L, await OutboxTests.ScalarAsync(f.Host.ConnectionString, $"""SELECT "Sequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{item}'"""));
    }

    [PostgreSqlFact]
    public async Task A_whole_block_from_a_view_that_lags_the_typing_changes_only_what_its_author_changed()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var live = await LiveBlockAsync(site);
        await TypeAsync(site.Services, live.Session, live.AdminId, "const a = 2");

        // A requirement's controls at rest, MCP: the whole block as the author's view holds it (the text before the typing), one attribute changed.
        await AtlasHttpSite.Json(await SetBlockAsync(live.Admin, live.Board, live.Item, "const a = 1", language: "js"), HttpStatusCode.OK);

        var last = (await BatchesAsync(live.Admin, live.Board)).AsArray()[^1]!["changes"]![0]!["props"]!["block"]!;
        Assert.Equal(("js", "const a = 2"), (last["attrs"]!["language"]!.GetValue<string>(), last["content"]![0]!["text"]!.GetValue<string>()));
        var document = await MaterializedAsync(site, live.Session);
        Assert.Contains("const a = 2", document);
        Assert.Contains("\"js\"", document);
    }

    [PostgreSqlFact]
    public async Task Trashing_a_board_ends_its_blocks_sessions_at_once_and_a_batch_into_a_block_an_editor_still_seeds_goes_through()
    {
        // Its own site: the browser seeds (the server's seed off), so a joined editor is still seeding when the batch comes.
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_block_hub_", settings => settings["Modules:Boards:Enabled"] = "true",
            configureServices: CollaborationContentGuardHttpTests.BrowserSeeds);
        var cookies = new CookieContainer();
        using var admin = site.CreateDefaultClient(CollaborationContentGuardHttpTests.BaseAddress, new CookieContainerHandler(cookies));
        await site.CompleteSetupAsync(admin);
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = await BoardAsync(admin, space);
        var (seeding, watched) = (Guid.NewGuid(), Guid.NewGuid());
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Code(seeding, "const s = 1"), Code(watched, "const w = 1")], Schema)), HttpStatusCode.OK);
        await using var seeder = CollaborationContentGuardHttpTests.Connect(site, cookies);
        await using var editor = CollaborationContentGuardHttpTests.Connect(site, cookies);
        var access = new List<(bool CanRead, bool CanWrite)>();
        editor.On<string, bool, bool>("DocumentAccessChanged", (_, canRead, canWrite) => { lock (access) access.Add((canRead, canWrite)); });
        await seeder.StartAsync();
        await editor.StartAsync();
        Assert.True((await seeder.InvokeAsync<JoinResult>("JoinDocumentWithSchema", await OpenAsync(admin, board, seeding), Schema)).IsSnapshotter);
        await editor.InvokeAsync<JoinResult>("JoinDocumentWithSchema", await OpenAsync(admin, board, watched), Schema);

        // The editor that joined first seeds the block (never pushed here): a batch meanwhile ends the document instead of failing.
        await AtlasHttpSite.Json(await SetBlockAsync(admin, board, seeding, "const s = 2"), HttpStatusCode.OK);

        Assert.Equal(HttpStatusCode.NoContent, (await AtlasHttpSite.SendAsync(admin, HttpMethod.Delete, $"/api/boards/{board}")).StatusCode);
        var clock = System.Diagnostics.Stopwatch.StartNew();
        while (clock.Elapsed < TimeSpan.FromSeconds(5))
        {
            lock (access) { if (access.Count > 0) break; }
            await Task.Delay(50);
        }
        lock (access) Assert.Equal((false, false), Assert.Single(access));
    }

    [PostgreSqlFact]
    public async Task A_propagation_of_a_generation_that_ended_writes_nothing_and_a_live_write_hears_of_the_documents_its_batch_ended()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var (item, ended) = (Guid.NewGuid(), Guid.NewGuid());
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"), Code(ended, "const e = 1"));
        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, ended, Schema));

        using (BoardItemPropagationScope.Use(new BoardItemDocumentId(item, Guid.NewGuid()), 1))
        {
            Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => f.ApplyAsync(f.Writer, board,
                new BoardChange("set", ItemId: item, Props: (JsonObject)Code(item, "const old = 0").Item!.Props!.DeepClone())))).Status);
        }

        using var scope = BoardItemLiveWriteScope.Use();
        await f.ApplyAsync(f.Writer, board, new BoardChange("delete", ItemId: ended));
        Assert.Equal([session.DocumentId], scope.Dropped);
    }

    /// <summary>The batch of a live write and its update of the held document commit together: a process that dies right after the
    /// commit, before the update reaches the document in memory, leaves a durable document that already holds the written block, so
    /// the next keystroke cannot write the older block back.</summary>
    [PostgreSqlFact]
    public async Task A_live_writes_batch_and_its_update_of_the_document_commit_together()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));
        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default);
        var id = BoardItemDocumentId.Parse(session.DocumentId);

        await using (var hold = await f.Host.Services.GetRequiredService<LiveDocumentWriter>().HoldAsync(session.DocumentId, default))
        using (var scope = BoardItemLiveWriteScope.Use(f.Writer.Id, f.Host.Services.GetRequiredService<ILiveWriteAuthority>()))
        {
            scope.Hold(id, hold!);
            await f.ApplyAsync(f.Writer, board, new BoardChange("set", ItemId: item, Props: (JsonObject)Code(item, "const b = 9").Item!.Props!.DeepClone()));
            // The process ends here: the update never reaches the document in memory.
        }

        var stored = await Store(f).LoadAsync(session.DocumentId, default);
        var materialized = await f.Host.Services.GetRequiredService<ILiveWriteAuthority>().CheckpointAsync(Schema, stored!.Snapshot!,
            stored.Updates.Select(update => update.Update.ToArray()).ToArray(), stored.Seq, default);
        Assert.Contains("const b = 9", materialized.Projections.EditorJson.GetRawText());
        Assert.Equal((1L, 1L), ((long)(await OutboxTests.ScalarAsync(f.Host.ConnectionString,
            $"""SELECT "Sequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{item}'"""))!, (long)(await OutboxTests.ScalarAsync(f.Host.ConnectionString,
            $"""SELECT "LastSavedSequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{item}'"""))!));
    }

    [PostgreSqlFact]
    public async Task A_blocks_receipts_are_bounded_in_bytes_and_never_its_unsaved_tail()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));
        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default);
        var store = Store(f);
        for (var index = 0; index < 6; index++)
        {
            await store.AppendUpdateAsync(session.DocumentId, Guid.NewGuid(), f.Writer.Id.ToString(), DateTimeOffset.UtcNow, new byte[300 * 1024], default);
        }

        await store.FlushAsync(session.DocumentId, new DocSnapshot([1], 6, CollaborationContentGuardHttpTests.Projections(6, [1])), default);

        var kept = (string)(await OutboxTests.ScalarAsync(f.Host.ConnectionString, $"""
            SELECT string_agg("Sequence"::text, ',' ORDER BY "Sequence") || ':' || sum(octet_length("Payload"))
            FROM "BoardItemCollaborationUpdate" WHERE "ItemId" = '{item}'
            """))!;
        Assert.Equal($"4,5,6:{3 * 300 * 1024}", kept);
    }

    /// <summary>Plan § 3: a tab of an older release would drop what a newer plugin keeps in a block (a diagram's layout and curve), so a
    /// web batch that writes a block names its editor's schema, and one without it or with another is refused for a reload, as a page's
    /// live document refuses it (SCHEMA_MISMATCH). What writes no block goes through.</summary>
    [PostgreSqlFact]
    public async Task A_web_batch_that_writes_a_block_from_an_older_editor_is_refused_for_a_reload()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        using var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var board = await BoardAsync(admin, await AtlasHttpSite.OwnSpaceAsync(admin));
        var item = Guid.NewGuid();
        var older = Schema with { Plugins = Schema.Plugins.Select((plugin, index) => index == 0 ? plugin with { Version = plugin.Version - 1 } : plugin).ToArray() };

        foreach (var schema in new[] { null, older })
        {
            var refused = await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
                new BoardBatchRequest(Guid.NewGuid(), [Code(item, "const a = 1")], schema));
            Assert.Equal("schema_mismatch", (await AtlasHttpSite.Json(refused, HttpStatusCode.Conflict))["code"]!.GetValue<string>());
        }
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Code(item, "const a = 1")], Schema)), HttpStatusCode.OK);
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("move", ItemId: item, X: 40, Y: 0, Width: 320, Height: 200)])), HttpStatusCode.OK);
    }

    private sealed record LiveBlock(HttpClient Admin, Guid AdminId, string Space, Guid Board, Guid Item, BoardItemCollaborationSession Session);

    /// <summary>A board with a code block whose live document is open and seeded, on a shared site.</summary>
    private static async Task<LiveBlock> LiveBlockAsync(AtlasHttpSite site)
    {
        var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var adminId = Guid.Parse((await AtlasHttpSite.Json(await admin.GetAsync("/api/auth/me"), HttpStatusCode.OK))["id"]!.GetValue<string>());
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = await BoardAsync(admin, space);
        var item = Guid.NewGuid();
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Code(item, "const a = 1")], Schema)), HttpStatusCode.OK);
        var documentId = await OpenAsync(admin, board, item);
        return new LiveBlock(admin, adminId, space, board, item, new BoardItemCollaborationSession(documentId, BoardItemDocumentId.Parse(documentId).Generation));
    }

    private static async Task<Guid> BoardAsync(HttpClient admin, string space)
        => Guid.Parse((await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/spaces/{space}/boards", new { title = "Plan" }),
            HttpStatusCode.Created))["id"]!.GetValue<string>());

    private static async Task<string> OpenAsync(HttpClient client, Guid board, Guid item)
        => (await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(client, HttpMethod.Post, $"/api/boards/{board}/items/{item}/collaboration", new { schema = Schema }),
            HttpStatusCode.OK))["documentId"]!.GetValue<string>();

    private static Task<HttpResponseMessage> SetBlockAsync(HttpClient client, Guid board, Guid item, string text, string? language = null)
    {
        var block = (JsonObject)Code(item, text).Item!.Props!["block"]!.DeepClone();
        block["attrs"]!["language"] = language;
        return AtlasHttpSite.SendAsync(client, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: item, Props: new JsonObject { ["block"] = block })], Schema));
    }

    private static async Task ApplyAsync(LiveBlock live, BoardChange change) => await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(live.Admin,
        HttpMethod.Post, $"/api/boards/{live.Board}/operations", new BoardBatchRequest(Guid.NewGuid(), [change], Schema)), HttpStatusCode.OK);

    private static async Task<JsonNode> BatchesAsync(HttpClient client, Guid board)
        => (await AtlasHttpSite.Json(await client.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!;

    private static async Task<object?> LastSavedAsync(AtlasHttpSite site, LiveBlock live) => await OutboxTests.ScalarAsync(site.ConnectionString,
        $"""SELECT "LastSavedSequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{live.Item}'""");

    /// <summary>A person's edit as the hub admits one: the live document turned into a code block of <paramref name="text"/>.</summary>
    private static async Task TypeAsync(IServiceProvider services, BoardItemCollaborationSession session, Guid author, string text)
    {
        var authority = services.GetRequiredService<ILiveWriteAuthority>();
        await using var hold = await services.GetRequiredService<LiveDocumentWriter>().HoldAsync(session.DocumentId, default);
        var target = JsonSerializer.SerializeToElement(new { type = "doc", content = new object[]
        {
            new { type = "codeBlock", attrs = new { language = (string?)null }, content = new[] { new { type = "text", text } } },
            new { type = "paragraph" },
        } });
        var update = await authority.WriteAsync(hold!.Schema ?? Schema, hold.Snapshot, hold.Updates, target, hold.Sequence + 1, default);
        await hold.AppendAsync(new CollabUser(author.ToString(), "Autor"), update, new UpdateOrigin("web"), default);
    }

    private static async Task<string> MaterializedAsync(AtlasHttpSite site, BoardItemCollaborationSession session)
    {
        var stored = await site.Services.GetRequiredService<IDocumentStore>().LoadAsync(session.DocumentId, default);
        var snapshot = await site.Services.GetRequiredService<ILiveWriteAuthority>().CheckpointAsync(Schema, stored!.Snapshot!,
            stored.Updates.Select(update => update.Update.ToArray()).ToArray(), stored.Seq, default);
        return snapshot.Projections.EditorJson.GetRawText();
    }
}
