using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Features.Boards.LiveBlocks.Queries;
using Atlas.Server.Platform.Identity;
using Atlas.Server.Platform.Validation;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static Atlas.Server.Tests.Boards.BoardItemDocumentTests;

namespace Atlas.Server.Tests.Boards;

/// <summary>
/// F2: what people type in a block's live document reaches its props.block as one batch of the last writer, and the document goes
/// on; a props.block written beside the document (an older editor, a delete) ends the document, which the next open starts again
/// from the new block.
/// </summary>
public sealed class BoardItemPropagationTests
{
    [PostgreSqlFact]
    public async Task What_people_type_reaches_the_blocks_props_block_as_their_batch_and_the_document_goes_on()
    {
        // The real pipeline: the batch runs as the person who typed (ActingAccount), as the outbox runs it.
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        using var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var adminId = Guid.Parse((await AtlasHttpSite.Json(await admin.GetAsync("/api/auth/me"), HttpStatusCode.OK))["id"]!.GetValue<string>());
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = Guid.Parse((await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/spaces/{space}/boards", new { title = "Plan" }),
            HttpStatusCode.Created))["id"]!.GetValue<string>());
        var item = Guid.NewGuid();
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Code(item, "const a = 1")], Schema)), HttpStatusCode.OK);
        var opened = await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/items/{item}/collaboration",
            new { schema = Schema }), HttpStatusCode.OK);
        var session = new BoardItemCollaborationSession(opened["documentId"]!.GetValue<string>(), Guid.Parse(opened["generation"]!.GetValue<string>()));

        await TypeAsync(site.Services, session, adminId, "const a = 2");
        await StoreSnapshotAsync(site.Services, session); // as the flush service does each second: the document in memory drops its log
        await using (var scope = site.Services.CreateAsyncScope())
        {
            var propagation = scope.ServiceProvider.GetRequiredService<BoardItemPropagation>();
            await propagation.RunAsync(BoardItemDocumentId.Parse(session.DocumentId), default);
            await propagation.RunAsync(BoardItemDocumentId.Parse(session.DocumentId), default); // nothing unsaved: no second batch
        }

        var batches = await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK);
        var written = Assert.Single(batches["batches"]!.AsArray())!;
        Assert.Equal(adminId.ToString(), written["authorId"]!.GetValue<string>());
        Assert.Equal("const a = 2", written["changes"]![0]!["props"]!["block"]!["content"]![0]!["text"]!.GetValue<string>());
        Assert.Equal(1L, await OutboxTests.ScalarAsync(site.ConnectionString,
            $"""SELECT "LastSavedSequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{item}' AND "Generation" = '{session.Generation}'"""));
    }

    [PostgreSqlFact]
    public async Task A_props_block_written_beside_the_document_ends_it_and_the_next_open_starts_from_the_new_block()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));
        var session = await OpenSeededAsync(f, board, item);

        await f.ApplyAsync(f.Admin, board, new BoardChange("set", ItemId: item, Props: (JsonObject)Code(item, "const b = 1").Item!.Props!.DeepClone()));

        Assert.False((await AuthorizeAsync(f, session.DocumentId, f.Writer))!.CanRead);
        Assert.True(await Store(f).HasExternalChangeAsync(session.DocumentId, default));
        var next = await OpenSeededAsync(f, board, item);
        Assert.NotEqual(session.Generation, next.Generation);
        var seeded = await Store(f).LoadAsync(next.DocumentId, default);
        Assert.Contains("const b = 1", await MaterializedAsync(f, next, seeded!));
    }

    /// <summary>The board's Zpět, MCP or an older editor write a block someone is typing in: the typing is saved first, as theirs, then
    /// the write reaches the document as one more collaborator's edit; the document goes on (analysis § 2.3, „živý zápis zvenku“).</summary>
    [PostgreSqlFact]
    public async Task A_block_written_while_someone_types_in_it_saves_their_typing_and_reaches_their_document_live()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        using var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var adminId = Guid.Parse((await AtlasHttpSite.Json(await admin.GetAsync("/api/auth/me"), HttpStatusCode.OK))["id"]!.GetValue<string>());
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = Guid.Parse((await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/spaces/{space}/boards", new { title = "Plan" }),
            HttpStatusCode.Created))["id"]!.GetValue<string>());
        var item = Guid.NewGuid();
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Code(item, "const a = 1")], Schema)), HttpStatusCode.OK);
        var opened = await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/items/{item}/collaboration",
            new { schema = Schema }), HttpStatusCode.OK);
        var session = new BoardItemCollaborationSession(opened["documentId"]!.GetValue<string>(), Guid.Parse(opened["generation"]!.GetValue<string>()));
        await TypeAsync(site.Services, session, adminId, "const a = 2");

        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: item, Props: (JsonObject)Code(item, "const b = 9").Item!.Props!.DeepClone())], Schema)), HttpStatusCode.OK);

        var batches = (await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!.AsArray();
        Assert.Equal(["const a = 2", "const b = 9"], batches.Select(batch => batch!["changes"]![0]!["props"]!["block"]!["content"]![0]!["text"]!.GetValue<string>()));
        var stored = await site.Services.GetRequiredService<IDocumentStore>().LoadAsync(session.DocumentId, default);
        Assert.Equal(2, stored!.Seq);
        var materialized = await site.Services.GetRequiredService<ILiveWriteAuthority>().CheckpointAsync(Schema, stored.Snapshot!,
            stored.Updates.Select(update => update.Update.ToArray()).ToArray(), stored.Seq, default);
        Assert.Contains("const b = 9", materialized.Projections.EditorJson.GetRawText());
        Assert.Equal(2L, await OutboxTests.ScalarAsync(site.ConnectionString,
            $"""SELECT "LastSavedSequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{item}' AND "Generation" = '{session.Generation}'"""));
    }

    /// <summary>As LiveCheckpoints: the newest author who lost the board meanwhile hands the propagation to the next one of the tail.</summary>
    [PostgreSqlFact]
    public async Task The_propagation_writes_as_the_newest_author_of_the_tail_who_may_still_write_the_board()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var (first, last) = (await f.Host.SeedUserAsync("first"), await f.Host.SeedUserAsync("last"));
        var space = await f.Host.SeedSpaceAsync("Tail", (first, SpaceRole.Writer), (last, SpaceRole.Writer));
        var board = await f.CreateBoardAsync(first, space);
        var item = Guid.NewGuid();
        await f.ApplyAsync(first, board, Code(item, "const a = 1"));
        var session = await f.As<BoardItemCollaborationSession>(first, new OpenBoardItemCollaboration(board, item, Schema));
        await Store(f).AppendUpdateAsync(session.DocumentId, Guid.NewGuid(), first.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 1 }, default);
        await Store(f).AppendUpdateAsync(session.DocumentId, Guid.NewGuid(), last.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 2 }, default);

        Assert.Equal(last.Id, (await f.Host.InvokeAsync<BoardItemHead?>(new GetBoardItemHead(item, session.Generation)))!.Author);
        await f.Host.CloseAccessAsync(AccessAuditLog.SpaceGrant, "\"UserId\"=:id", last.Id);

        var head = await f.Host.InvokeAsync<BoardItemHead?>(new GetBoardItemHead(item, session.Generation));
        Assert.Equal((first.Id, first.SecurityStamp), (head!.Author, head.AuthorStamp));
    }

    private static async Task<BoardItemCollaborationSession> OpenSeededAsync(BoardsFixture f, Guid board, Guid item)
    {
        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default);
        return session;
    }

    /// <summary>A person's edit as the hub admits one: an update of the live document turning it into a code block of
    /// <paramref name="text"/>, with the empty paragraph a writable editor keeps after it.</summary>
    private static async Task TypeAsync(IServiceProvider services, BoardItemCollaborationSession session, Guid author, string text)
    {
        var authority = services.GetRequiredService<ILiveWriteAuthority>();
        await using var hold = await services.GetRequiredService<LiveDocumentWriter>().HoldAsync(session.DocumentId, default);
        using var target = JsonDocument.Parse($$"""{"type":"doc","content":[{"type":"codeBlock","attrs":{"language":null},"content":[{"type":"text","text":"{{text}}"}]},{"type":"paragraph"}]}""");
        var update = await authority.WriteAsync(hold!.Schema ?? Schema, hold.Snapshot, hold.Updates, target.RootElement, hold.Sequence + 1, default);
        await hold.AppendAsync(new CollabUser(author.ToString(), "Autor"), update, new UpdateOrigin("web"), default);
    }

    /// <summary>The head's snapshot stored, as DocumentFlushService stores it: the live document then holds no log below it.</summary>
    private static async Task StoreSnapshotAsync(IServiceProvider services, BoardItemCollaborationSession session)
    {
        var authority = services.GetRequiredService<ILiveWriteAuthority>();
        await using var hold = await services.GetRequiredService<LiveDocumentWriter>().HoldAsync(session.DocumentId, default);
        await hold!.AdoptAsync(await authority.CheckpointAsync(hold.Schema ?? Schema, hold.Snapshot, hold.Updates, hold.Sequence, default), default);
    }

    private static async Task<string> MaterializedAsync(BoardsFixture f, BoardItemCollaborationSession session, StoredDocument stored)
    {
        var snapshot = await f.Host.Services.GetRequiredService<ILiveWriteAuthority>().CheckpointAsync(Schema, stored.Snapshot!,
            stored.Updates.Select(update => update.Update.ToArray()).ToArray(), stored.Seq, default);
        return snapshot.Projections.EditorJson.GetRawText();
    }
}
