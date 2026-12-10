using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.LiveBlocks;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Features.Collaboration;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using Xunit;
using static Atlas.Server.Tests.Boards.BoardsFixture;

namespace Atlas.Server.Tests.Boards;

/// <summary>
/// F2: a board block's live document, <c>board-item:{ItemId}:{Generation}</c>. Opening a block starts it from the block's
/// props.block; only a writer of the board joins it; its store keeps each update once and it goes with its block.
/// </summary>
public sealed class BoardItemDocumentTests
{
    /// <summary>The board block editor's schema: the page editor's plugins without the password references a block refuses.</summary>
    internal static readonly MarkdownDocumentSchema Schema = new(CollaborationSchema.KnownHostSchemas[^1].Version, "rich",
        CollaborationSchema.KnownHostSchemas[^1].Plugins.Where(plugin => plugin.Id != "secrets").ToArray());

    internal static BoardChange Code(Guid id, string text) => new("create", Item: new BoardItemInput(id, "block", 0, 0, 320, 200, 0,
        Props: new JsonObject { ["block"] = new JsonObject { ["type"] = "codeBlock", ["attrs"] = new JsonObject { ["language"] = null },
            ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = text }) } }));

    [PostgreSqlFact]
    public async Task Opening_a_block_starts_its_document_from_its_block_and_only_a_writer_of_the_board_joins_it()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));

        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));
        Assert.Equal($"board-item:{item:N}:{session.Generation:N}", session.DocumentId);
        Assert.Equal(session.DocumentId, (await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema))).DocumentId);
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => f.As<BoardItemCollaborationSession>(f.Reader, new OpenBoardItemCollaboration(board, item, Schema)))).Status);
        Assert.Equal(404, (await Assert.ThrowsAsync<ApiException>(() => f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, Guid.NewGuid(), Schema)))).Status);

        Assert.True((await AuthorizeAsync(f, session.DocumentId, f.Writer))!.CanWrite);
        Assert.False((await AuthorizeAsync(f, session.DocumentId, f.Reader))!.CanRead);
        Assert.False((await AuthorizeAsync(f, $"board-item:{item:N}:{Guid.NewGuid():N}", f.Writer))!.CanRead);
        var options = f.Host.Services.GetRequiredService<MarkdownSyncOptions>();
        Assert.Equal((BoardItemDocumentKind.MaxDocumentBytes, $"board-item:{item:D}"), (options.MaxDocumentBytesOf(session.DocumentId), options.ColorScope(session.DocumentId)));

        // Unseeded, the store offers the block as the seed; the server's seed makes it the document's state.
        var unseeded = await Store(f).LoadAsync(session.DocumentId, default);
        Assert.Null(unseeded!.Snapshot);
        Assert.Equal("codeBlock", unseeded.SeedEditorJson!.Value.GetProperty("content")[0].GetProperty("type").GetString());
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default);
        var seeded = await Store(f).LoadAsync(session.DocumentId, default);
        Assert.NotNull(seeded!.Snapshot);
        Assert.Equal(Schema.Plugins.Count, seeded.Schema!.Plugins.Count);
    }

    [PostgreSqlFact]
    public async Task The_store_keeps_each_update_once_and_the_document_goes_with_its_block()
    {
        await using var f = await BoardsFixture.SharedAsync();
        var board = await f.CreateBoardAsync();
        var item = Guid.NewGuid();
        await f.ApplyAsync(f.Writer, board, Code(item, "const a = 1"));
        var session = await f.As<BoardItemCollaborationSession>(f.Writer, new OpenBoardItemCollaboration(board, item, Schema));
        await f.Host.Services.GetRequiredService<BoardItemSeeds>().EnsureAsync(session, Schema, default);
        var store = Store(f);
        var update = Guid.NewGuid();

        var first = await store.AppendUpdateAsync(session.DocumentId, update, f.Writer.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 1 }, default);
        var again = await store.AppendUpdateAsync(session.DocumentId, update, f.Writer.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 1 }, default);
        Assert.Equal((1L, false, 1L, true), (first.Sequence, first.Duplicate, again.Sequence, again.Duplicate));
        await Assert.ThrowsAnyAsync<Exception>(() => store.AppendUpdateAsync(session.DocumentId, Guid.NewGuid(), f.Reader.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 2 }, default));
        Assert.Single((await store.LoadAsync(session.DocumentId, default))!.Updates);
        Assert.Throws<FormatException>(() => store.LoadAsync(session.DocumentId.ToUpperInvariant().Replace("BOARD-ITEM", "board-item"), default).GetAwaiter().GetResult());

        await f.ApplyAsync(f.Writer, board, new BoardChange("delete", ItemId: item));
        Assert.True(await store.HasExternalChangeAsync(session.DocumentId, default));
        await Assert.ThrowsAsync<DocumentSupersededException>(() => store.AppendUpdateAsync(session.DocumentId, Guid.NewGuid(), f.Writer.Id.ToString(), DateTimeOffset.UtcNow, new byte[] { 3 }, default));
        Assert.False((await AuthorizeAsync(f, session.DocumentId, f.Writer))!.CanRead);
    }

    internal static IDocumentStore Store(BoardsFixture f) => f.Host.Services.GetRequiredService<IDocumentStore>();

    internal static async Task<CollaboratorAuthorization?> AuthorizeAsync(BoardsFixture f, string documentId, UserAccount user)
    {
        await using var scope = f.Host.Services.CreateAsyncScope();
        var authorizer = scope.ServiceProvider.GetRequiredKeyedService<ICollaborationDocumentAuthorizer>(BoardItemDocumentKind.Name);
        return await authorizer.AuthorizeAsync(documentId, user.Id, null, default);
    }
}
