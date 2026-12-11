using System.Net;
using System.Text.Json;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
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
        var frame = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Item(note, "note", "Ahoj **světe**"), Item(frame, "frame", "Plán"));

        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, note, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default); // nothing for the server to seed

        var unseeded = await Store(f).LoadAsync(session.DocumentId, default);
        Assert.Null(unseeded!.Snapshot);
        Assert.Null(unseeded.SeedEditorJson);
        Assert.Equal("Ahoj **světe**", unseeded.SeedMarkdown);
        Assert.True((await AuthorizeAsync(f, session.DocumentId, f.Writer))!.CanWrite);
        // A frame's title is one line, edited as before.
        Assert.Equal(404, (await Assert.ThrowsAsync<ApiException>(() => f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, frame, Schema)))).Status);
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
    /// then the written text ends the document, and its editors rejoin from it (their unacknowledged keys go back in: createUnsentEdits).</summary>
    [PostgreSqlFact]
    public async Task A_text_written_while_someone_types_in_the_note_saves_their_typing_first_and_ends_the_document()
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
        var store = site.Services.GetRequiredService<IDocumentStore>();
        Assert.True(await store.HasExternalChangeAsync(session.DocumentId, default));
        var next = await OpenAsync(admin, board, note);
        Assert.NotEqual(session.Generation, next.Generation);
        Assert.Equal("Jiný", (await store.LoadAsync(next.DocumentId, default))!.SeedMarkdown);
    }

    private static BoardChange Item(Guid id, string kind, string text) => new("create", Item: new BoardItemInput(id, kind, 0, 0, 200, 200, 0, Text: text));

    private static async Task<(HttpClient Admin, Guid AdminId, Guid Board, Guid Note)> NoteAsync(AtlasHttpSite site, string text)
    {
        var admin = site.Client();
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
