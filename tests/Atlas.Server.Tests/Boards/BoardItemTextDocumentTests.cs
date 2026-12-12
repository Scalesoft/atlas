using System.Net;
using System.Text.Json;
using Atlas.Server.Tests.Collaboration;
using Microsoft.AspNetCore.Mvc.Testing.Handlers;
using Microsoft.AspNetCore.SignalR.Client;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static Atlas.Server.Tests.Boards.BoardItemDocumentTests;

namespace Atlas.Server.Tests.Boards;

/// <summary>
/// F3: the text of a note, a text and a shape is a live document of the same kind as a block's (<c>board-item</c>). Its first editor
/// seeds it from the item's Markdown; what people type reaches the item's text as their batch; a text written beside it saves the typing
/// first and ends the document, whose editors rejoin from the new text.
/// </summary>
public sealed class BoardItemTextDocumentTests
{
    [PostgreSqlFact]
    public async Task Opening_a_note_offers_its_text_as_the_seed_of_its_first_editor()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var note = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Item(note, "note", "Ahoj **světe**"));

        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, note, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default); // nothing for the server to seed

        var unseeded = await Store(f).LoadAsync(session.DocumentId, default);
        Assert.Null(unseeded!.Snapshot);
        Assert.Null(unseeded.SeedEditorJson);
        Assert.Equal("Ahoj **světe**", unseeded.SeedMarkdown);
        Assert.True((await AuthorizeAsync(f, session.DocumentId, f.Writer))!.CanWrite);
    }

    [PostgreSqlFact]
    public async Task What_people_type_in_a_note_reaches_its_text_as_their_batch()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj");
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");

        // A tab as people paste it: the item's text takes it as the board does (cleanBoardText), never a batch the board refuses.
        await TypeAsync(site.Services, session, adminId, "Ahoj\tsvěte");
        await using (var scope = site.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<BoardItemPropagation>().RunAsync(BoardItemDocumentId.Parse(session.DocumentId), default);
        }

        var written = Assert.Single((await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!.AsArray())!;
        Assert.Equal(adminId.ToString(), written["authorId"]!.GetValue<string>());
        Assert.Equal("Ahoj    světe", written["changes"]![0]!["text"]!.GetValue<string>());
        Assert.True((await site.Services.GetRequiredService<IDocumentStore>().HasExternalChangeAsync(session.DocumentId, default)) is false);
    }

    /// <summary>The board's Zpět, MCP or an editor without a session write a note someone types in: the typing is saved first, as theirs;
    /// then the written text reaches the document as one more collaborator's edit, and the document goes on.</summary>
    [PostgreSqlFact]
    public async Task A_text_written_while_someone_types_in_the_note_saves_their_typing_first_and_reaches_their_document_live()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj");
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");
        await TypeAsync(site.Services, session, adminId, "Ahoj 2");

        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: note, Text: "Jiný")])), HttpStatusCode.OK);

        var batches = (await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!.AsArray();
        Assert.Equal(["Ahoj 2", "Jiný"], batches.Select(batch => batch!["changes"]![0]!["text"]!.GetValue<string>()));
        Assert.False(await site.Services.GetRequiredService<IDocumentStore>().HasExternalChangeAsync(session.DocumentId, default));
        Assert.Equal("Jiný", await ProjectedAsync(site, session));
        Assert.Equal(2L, await OutboxTests.ScalarAsync(site.ConnectionString,
            $"""SELECT "LastSavedSequence" FROM "BoardItemCollaboration" WHERE "ItemId" = '{note}' AND "Generation" = '{session.Generation}'"""));
    }

    /// <summary>A text written beside the document is read as the editor writes board text: what the document projects is the text
    /// as written, marks, highlights, lists, page links and contact chips alike, so its propagation writes it back unchanged.</summary>
    [PostgreSqlFact]
    public async Task A_text_written_beside_the_document_reaches_it_as_written()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj");
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");
        await TypeAsync(site.Services, session, adminId, "Ahoj!"); // someone types in it: the write reaches the document live
        var text = $"# Plán\n\n**Tučně**, *kurzíva* a ==zvýraznění==\n\n- [Stránka](#/pages/{Guid.NewGuid()})\n- [Jana Nová](a-contact:?name=Jana%20Nová)";

        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: note, Text: text)])), HttpStatusCode.OK);

        Assert.Equal(text, await ProjectedAsync(site, session));
    }

    /// <summary>(5.4) Typing the board can never store (longer than the item takes) does not shut the note to every later write: a write
    /// that replaces its text goes through, and the document takes the written text.</summary>
    [PostgreSqlFact]
    public async Task A_note_whose_typing_is_over_the_limit_takes_a_text_written_beside_it()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj");
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");
        await TypeAsync(site.Services, session, adminId, new string('a', 4001));

        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: note, Text: "Kratší")])), HttpStatusCode.OK);

        var batches = (await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!.AsArray();
        Assert.Equal(["Kratší"], batches.Select(batch => batch!["changes"]![0]!["text"]!.GetValue<string>()));
        Assert.Equal("Kratší", await ProjectedAsync(site, session));
    }

    /// <summary>Over the limit is also where an editor stands while shortening a pasted text: with someone in the document, a written text
    /// would wipe what they are trimming, so it is refused as before (409) until they leave or shorten it.</summary>
    [PostgreSqlFact]
    public async Task A_note_someone_is_still_in_refuses_a_text_written_beside_its_typing_over_the_limit()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var cookies = new CookieContainer();
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj", site.CreateDefaultClient(CollaborationContentGuardHttpTests.BaseAddress, new CookieContainerHandler(cookies)));
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");
        await TypeAsync(site.Services, session, adminId, new string('a', 4001));
        await using var peer = CollaborationContentGuardHttpTests.Connect(site, cookies);
        await peer.StartAsync();
        await peer.InvokeAsync<JoinResult>("JoinDocumentWithSchema", session.DocumentId, Schema); // as the block editor joins it

        var refused = await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: note, Text: "Kratší")]));

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal(new string('a', 4001), await ProjectedAsync(site, session));
    }

    /// <summary>A text the server would read otherwise than the editor (here a board link, which the server's reader keeps only as text) is
    /// not written into the open document: the document ends as before, and its editors read the text again with the editor's reader.</summary>
    [PostgreSqlFact]
    public async Task A_text_the_server_reads_differently_ends_the_document_instead_of_changing_it()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        var (admin, adminId, board, note) = await NoteAsync(site, "Ahoj");
        var session = await OpenAsync(admin, board, note);
        await SeedAsync(site.Services, session, "Ahoj");
        await TypeAsync(site.Services, session, adminId, "Ahoj 2");

        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [new BoardChange("set", ItemId: note, Text: $"[Tabule](#/boards/{board})")])), HttpStatusCode.OK);

        Assert.True(await site.Services.GetRequiredService<IDocumentStore>().HasExternalChangeAsync(session.DocumentId, default));
    }

    /// <summary>The live document's text as its propagation would write it into the item.</summary>
    private static async Task<string?> ProjectedAsync(AtlasHttpSite site, BoardItemCollaborationSession session)
    {
        var stored = await site.Services.GetRequiredService<IDocumentStore>().LoadAsync(session.DocumentId, default);
        var snapshot = await site.Services.GetRequiredService<ILiveWriteAuthority>().CheckpointAsync(Schema, stored!.Snapshot!,
            stored.Updates.Select(update => update.Update.ToArray()).ToArray(), stored.Seq, default);
        return snapshot.Projections.Markdown.TrimEnd();
    }

    private static BoardChange Item(Guid id, string kind, string text) => new("create", Item: new BoardItemInput(id, kind, 0, 0, 200, 200, 0, Text: text));

    private static async Task<(HttpClient Admin, Guid AdminId, Guid Board, Guid Note)> NoteAsync(AtlasHttpSite site, string text, HttpClient? client = null)
    {
        var admin = client ?? site.Client();
        await site.CompleteSetupAsync(admin);
        var adminId = Guid.Parse((await AtlasHttpSite.Json(await admin.GetAsync("/api/auth/me"), HttpStatusCode.OK))["id"]!.GetValue<string>());
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = Guid.Parse((await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/spaces/{space}/boards", new { title = "Plan" }),
            HttpStatusCode.Created))["id"]!.GetValue<string>());
        var note = Guid.NewGuid();
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations",
            new BoardBatchRequest(Guid.NewGuid(), [Item(note, "note", text)])), HttpStatusCode.OK);
        return (admin, adminId, board, note);
    }

    private static async Task<BoardItemCollaborationSession> OpenAsync(HttpClient client, Guid board, Guid item)
    {
        var opened = await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(client, HttpMethod.Post, $"/api/boards/{board}/items/{item}/collaboration",
            new { schema = Schema }), HttpStatusCode.OK);
        return new BoardItemCollaborationSession(opened["documentId"]!.GetValue<string>(), Guid.Parse(opened["generation"]!.GetValue<string>()));
    }

    private static JsonDocument Paragraph(string text)
        => JsonDocument.Parse(JsonSerializer.Serialize(new { type = "doc", content = new object[] { new { type = "paragraph", content = new object[] { new { type = "text", text } } } } }));

    /// <summary>The document as its first editor seeds it from the item's Markdown (the browser does; here the server, from the same paragraph).</summary>
    private static async Task SeedAsync(IServiceProvider services, BoardItemCollaborationSession session, string text)
    {
        var authority = services.GetRequiredService<ILiveWriteAuthority>();
        using var seed = Paragraph(text);
        Assert.True(await services.GetRequiredService<LiveDocumentWriter>().SeedAsync(session.DocumentId, Schema, token => authority.SeedAsync(Schema, seed.RootElement, token), default));
    }

    /// <summary>A person's edit as the hub admits one: the note's paragraph turned into <paramref name="text"/>.</summary>
    private static async Task TypeAsync(IServiceProvider services, BoardItemCollaborationSession session, Guid author, string text)
    {
        var authority = services.GetRequiredService<ILiveWriteAuthority>();
        await using var hold = await services.GetRequiredService<LiveDocumentWriter>().HoldAsync(session.DocumentId, default);
        using var target = Paragraph(text);
        var update = await authority.WriteAsync(hold!.Schema ?? Schema, hold.Snapshot, hold.Updates, target.RootElement, hold.Sequence + 1, default);
        await hold.AppendAsync(new CollabUser(author.ToString(), "Autor"), update, new UpdateOrigin("web"), default);
    }
}
