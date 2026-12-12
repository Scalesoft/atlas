using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Domain;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Features.Boards.LiveBlocks.Queries;
using Atlas.Server.Features.Collaboration;
using Atlas.Server.Platform.Validation;
using Wolverine;

namespace Atlas.Server.Features.Boards.LiveBlocks;

/// <summary>A board block's live document id, <c>board-item:{ItemId:N}:{Generation:N}</c>, in its canonical form only.</summary>
public readonly record struct BoardItemDocumentId(Guid ItemId, Guid Generation)
{
    public override string ToString() => $"{BoardItemDocumentKind.Name}:{ItemId:N}:{Generation:N}";

    public static bool TryParse(string? value, out BoardItemDocumentId id)
    {
        id = default;
        if (value?.Split(':') is not [BoardItemDocumentKind.Name, var item, var generation]
            || !Guid.TryParseExact(item, "N", out var itemId) || itemId == Guid.Empty
            || !Guid.TryParseExact(generation, "N", out var generationId) || generationId == Guid.Empty)
        {
            return false;
        }
        id = new BoardItemDocumentId(itemId, generationId);
        return id.ToString() == value;
    }

    public static BoardItemDocumentId Parse(string value)
        => TryParse(value, out var id) ? id : throw new FormatException("Invalid collaboration document identifier.");
}

/// <summary>
/// A board block's live document (F2) as a <see cref="CollaborationDocumentKind"/>: its state in BoardItemCollaboration
/// (<see cref="BoardItemCollaborationStore"/>), access from the board (<see cref="BoardItemDocumentAuthorizer"/>). No reserved-node
/// guard: the dispatcher refuses every password reference of a kind without one, as a block refuses them (BoardProps).
/// </summary>
public static class BoardItemDocumentKind
{
    public const string Name = "board-item";

    /// <summary>The Yjs state with its pending log: room for a block's 64 KB node (BoardProps.MaxBlockBytes) and its editing history.</summary>
    public const long MaxDocumentBytes = 1024 * 1024;

    /// <summary>A block's collaborators keep their colours across the block's generations.</summary>
    public static string ColorScope(string documentId)
        => BoardItemDocumentId.TryParse(documentId, out var id) ? $"{Name}:{id.ItemId:D}" : documentId;

    public static IServiceCollection AddBoardItemDocumentKind(this IServiceCollection services)
    {
        services.AddKeyedSingleton<IDocumentStore, BoardItemCollaborationStore>(Name);
        services.AddKeyedScoped<ICollaborationDocumentAuthorizer, BoardItemDocumentAuthorizer>(Name);
        services.AddSingleton<BoardItemSeeds>();
        services.AddScoped<BoardItemPropagation>();
        services.AddScoped<BoardItemLiveWrites>();
        return services;
    }
}

/// <summary>
/// F3: the items whose text is a live document of this kind. Its first editor seeds it from the item's Markdown, and what people type
/// reaches the item's text (<see cref="BoardItemPropagation"/>): a note's, a text's and a shape's several lines, a frame's and a group's
/// name and a connector's label one line, as the editor's one-line profile writes it.
/// </summary>
public static partial class BoardItemText
{
    public static bool IsLive(string kind) => kind is BoardItemKinds.Note or BoardItemKinds.Text or BoardItemKinds.Shape
        or BoardItemKinds.Frame or BoardItemKinds.Group or BoardItemKinds.Connector;

    /// <summary>A name or a label: one line, as the web's inline editor keeps it.</summary>
    public static bool IsLine(string kind) => kind is BoardItemKinds.Frame or BoardItemKinds.Group or BoardItemKinds.Connector;

    /// <summary>A text document's Markdown as the board takes the item's text (the web's cleanBoardText): a tab is four spaces, CR LF and a
    /// lone CR a line break, every other control and bidirectional character goes, the end is trimmed; a name or a label is its lines
    /// without their block markup, joined by spaces (flattenInlineMarkdown). Null when longer than the item's text may be (a label's
    /// <see cref="BoardEditing.MaxLabel"/>, a text's <see cref="BoardEditing.MaxText"/> characters).</summary>
    public static string? FromProjection(string kind, string markdown)
    {
        var lines = markdown.Replace("\r\n", "\n").Replace('\r', '\n');
        if (IsLine(kind))
        {
            lines = string.Join(' ', lines.Split('\n').Select(line => BlockStart().Replace(line, "", 1).Trim()).Where(line => line.Length > 0));
        }
        var text = new string(lines.Replace("\t", "    ").Where(c => (c == '\n' || !char.IsControl(c)) && !Rules.IsBidiControl(c)).ToArray()).TrimEnd();
        // A frame's name is one line on the web, but the board takes as long a name as a text (BoardEditing.Text).
        return text.Length <= (kind is BoardItemKinds.Connector or BoardItemKinds.Group ? BoardEditing.MaxLabel : BoardEditing.MaxText) ? text : null;
    }

    /// <summary>Block markup at a line's start (quotes, a heading, a list item and its task box), as flattenInlineMarkdown drops it.</summary>
    [GeneratedRegex(@"^\s*(?:>\s?)*(?:#{1,6}\s+|(?:[-+*]|[0-9]+[.)])\s+(?:\[[ xX]\]\s+)?)?")]
    private static partial Regex BlockStart();
}

/// <summary>Only a writer of the board joins a block's document; readers read its props.block (<see cref="AuthorizeBoardItemCollaborator"/>).</summary>
public sealed class BoardItemDocumentAuthorizer(IMessageBus bus) : ICollaborationDocumentAuthorizer
{
    public async Task<CollaboratorAuthorization?> AuthorizeAsync(string documentId, Guid userId, Guid? sessionId, CancellationToken ct)
        => BoardItemDocumentId.TryParse(documentId, out var id)
            ? await bus.InvokeAsync<CollaboratorAuthorization>(new AuthorizeBoardItemCollaborator(id.ItemId, id.Generation, userId, sessionId), ct)
            : null;
}

/// <summary>The block editor's schema, which the server seeds the block's document with.</summary>
public sealed record OpenBoardItemCollaborationRequest(MarkdownDocumentSchema Schema);

/// <summary>The session of a block being edited; <see cref="Document"/> is the block's document the server seeds it from.</summary>
public sealed record BoardItemCollaborationSession(string DocumentId, Guid Generation, [property: JsonIgnore] string? Document = null);

/// <summary>The server's seed of a block's document, as LiveSeeds seeds a page's: under the document gate, never in a transaction.</summary>
public sealed class BoardItemSeeds(LiveDocumentWriter writer, IServiceProvider services, ILogger<BoardItemSeeds> log)
{
    public async Task EnsureAsync(BoardItemCollaborationSession session, MarkdownDocumentSchema schema, CancellationToken ct)
    {
        if (session.Document is null || services.GetService<ILiveWriteAuthority>() is not { } authority)
        {
            return;
        }
        try
        {
            using var document = JsonDocument.Parse(session.Document);
            await writer.SeedAsync(session.DocumentId, schema, token => authority.SeedAsync(schema, document.RootElement, token), ct);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            log.LogWarning(error, "The server could not seed the live document {DocumentId}; its first editor seeds it", session.DocumentId);
        }
    }
}

/// <summary>The relay's persistence of block documents: as PostgresCollaborationStore, one message in a fresh scope and transaction each.</summary>
public sealed class BoardItemCollaborationStore(IServiceScopeFactory scopes) : IDocumentStore
{
    public Task<StoredDocument?> LoadAsync(string documentId, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        return InvokeAsync<StoredDocument?>(new LoadBoardItemDocument(id.ItemId, id.Generation), ct);
    }

    public async Task<MarkdownDocumentSchema?> BindSchemaAsync(string documentId, MarkdownDocumentSchema? schema, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        var requested = schema is null ? null : DocumentSchemaCompatibility.Normalize(schema);
        return (await InvokeAsync<BoundSchema>(new BindBoardItemSchema(id.ItemId, id.Generation, requested), ct)).Schema;
    }

    public async Task<AppendUpdateResult> AppendUpdateAsync(string documentId, Guid clientUpdateId, string userId, DateTimeOffset receivedAtUtc,
        ReadOnlyMemory<byte> update, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        if (clientUpdateId == Guid.Empty || !Guid.TryParse(userId, out var authorId))
        {
            throw new ArgumentException("Invalid update or author identifier.");
        }
        if (update.Length is < 1 || update.Length > BoardItemDocumentKind.MaxDocumentBytes)
        {
            throw new InvalidDataException("Update size is outside the allowed range.");
        }
        try
        {
            return await InvokeAsync<AppendUpdateResult>(new AppendBoardItemUpdate(id.ItemId, id.Generation, clientUpdateId, authorId, receivedAtUtc, update.ToArray()), ct);
        }
        catch (ApiException error) when (error.Code == CollaborationErrors.SupersededCode)
        {
            throw new DocumentSupersededException(error.Message);
        }
    }

    public async Task<FlushResult> FlushAsync(string documentId, DocSnapshot snapshot, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        if (snapshot.YjsState.Length > BoardItemDocumentKind.MaxDocumentBytes)
        {
            throw new InvalidDataException("Snapshot exceeds the configured document size bound.");
        }
        return await InvokeAsync<FlushResult>(new FlushBoardItemDocument(id.ItemId, id.Generation, snapshot.YjsState, snapshot.CoveredSequence), ct);
    }

    public async Task LastPeerLeftAsync(string documentId, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IMessageBus>().InvokeAsync(new RequestBoardItemPropagation(id.ItemId, id.Generation), ct);
    }

    public async Task<bool> HasExternalChangeAsync(string documentId, CancellationToken ct)
    {
        var id = BoardItemDocumentId.Parse(documentId);
        return (await InvokeAsync<ExternalChange>(new HasBoardItemExternalChange(id.ItemId, id.Generation), ct)).Changed;
    }

    private async Task<T> InvokeAsync<T>(object message, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IMessageBus>().InvokeAsync<T>(message, ct);
    }
}
