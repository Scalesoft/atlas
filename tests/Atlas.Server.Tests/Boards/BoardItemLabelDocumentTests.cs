using System.Net;
using System.Text.Json;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static Atlas.Server.Tests.Boards.BoardItemDocumentTests;

namespace Atlas.Server.Tests.Boards;

/// <summary>
/// F3 (labels): a frame's and a group's name and a connector's label are live documents of the same kind as a note's text, edited in the
/// editor's one-line profile. What people type reaches the item's text as one line, as the web's inline editor writes it.
/// </summary>
public sealed class BoardItemLabelDocumentTests
{
    [Theory]
    [InlineData("connector", "# Fáze **1**\n\n- druhý řádek\n", "Fáze **1** druhý řádek")]
    [InlineData("group", "Tým\tA\n", "Tým    A")]
    [InlineData("frame", "> Plán\n\n1. krok\n", "Plán krok")]
    [InlineData("note", "# Nadpis\n\ntext\n", "# Nadpis\n\ntext")]
    public void A_labels_projection_becomes_one_line_as_the_inline_editor_writes_it(string kind, string markdown, string text)
        => Assert.Equal(text, BoardItemText.FromProjection(kind, markdown));

    [Fact]
    public void A_label_longer_than_a_label_is_not_written_and_a_frame_takes_what_the_board_takes()
    {
        Assert.Null(BoardItemText.FromProjection("connector", new string('a', 201)));
        Assert.Null(BoardItemText.FromProjection("group", new string('a', 201)));
        // A frame's name is one line, but as long as the board takes it (BoardEditing.Text): a name set by MCP never sticks.
        Assert.Equal(300, BoardItemText.FromProjection("frame", new string('a', 300))!.Length);
        // Only ASCII digits open a numbered item, as the web reads them (flattenInlineMarkdown).
        Assert.Equal("٣. krok", BoardItemText.FromProjection("connector", "٣. krok"));
    }

    [PostgreSqlFact]
    public async Task What_people_type_in_a_connectors_label_reaches_it_as_one_line()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_board_blocks_", settings => settings["Modules:Boards:Enabled"] = "true", shared: true);
        using var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var adminId = Guid.Parse((await AtlasHttpSite.Json(await admin.GetAsync("/api/auth/me"), HttpStatusCode.OK))["id"]!.GetValue<string>());
        var space = await AtlasHttpSite.OwnSpaceAsync(admin);
        var board = Guid.Parse((await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/spaces/{space}/boards", new { title = "Plan" }),
            HttpStatusCode.Created))["id"]!.GetValue<string>());
        var (a, b, connector) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/operations", new BoardBatchRequest(Guid.NewGuid(), [
            new BoardChange("create", Item: new BoardItemInput(a, "note", 0, 0, 160, 120, 0, Text: "A")),
            new BoardChange("create", Item: new BoardItemInput(b, "note", 400, 0, 160, 120, 1, Text: "B")),
            new BoardChange("create", Item: new BoardItemInput(connector, "connector", 0, 0, 8, 8, 2, Text: "dál", From: a, To: b, Props: BoardsFixture.Elbow())),
        ])), HttpStatusCode.OK);
        var opened = await AtlasHttpSite.Json(await AtlasHttpSite.SendAsync(admin, HttpMethod.Post, $"/api/boards/{board}/items/{connector}/collaboration",
            new { schema = Schema }), HttpStatusCode.OK);
        var documentId = opened["documentId"]!.GetValue<string>();
        var store = site.Services.GetRequiredService<IDocumentStore>();
        Assert.Equal("dál", (await store.LoadAsync(documentId, default))!.SeedMarkdown);

        var authority = site.Services.GetRequiredService<ILiveWriteAuthority>();
        var writer = site.Services.GetRequiredService<LiveDocumentWriter>();
        using (var seed = Document(["dál"]))
        {
            Assert.True(await writer.SeedAsync(documentId, Schema, token => authority.SeedAsync(Schema, seed.RootElement, token), default));
        }
        // Typed across two lines (a paste): the label stays one line.
        await using (var hold = await writer.HoldAsync(documentId, default))
        {
            using var target = Document(["dál", "a zpět"]);
            var update = await authority.WriteAsync(hold!.Schema ?? Schema, hold.Snapshot, hold.Updates, target.RootElement, hold.Sequence + 1, default);
            await hold.AppendAsync(new CollabUser(adminId.ToString(), "Autor"), update, new UpdateOrigin("web"), default);
        }
        await using (var scope = site.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<BoardItemPropagation>().RunAsync(BoardItemDocumentId.Parse(documentId), default);
        }

        var written = Assert.Single((await AtlasHttpSite.Json(await admin.GetAsync($"/api/boards/{board}/operations?after=1"), HttpStatusCode.OK))["batches"]!.AsArray())!;
        Assert.Equal("dál a zpět", written["changes"]![0]!["text"]!.GetValue<string>());
    }

    private static JsonDocument Document(string[] paragraphs) => JsonDocument.Parse(JsonSerializer.Serialize(new
    {
        type = "doc",
        content = paragraphs.Select(text => new { type = "paragraph", content = new object[] { new { type = "text", text } } }).ToArray(),
    }));
}
