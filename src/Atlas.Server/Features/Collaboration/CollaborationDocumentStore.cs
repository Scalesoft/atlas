using Atlas.Markdown.Sync;

namespace Atlas.Server.Features.Collaboration;

/// <summary>The hub's store: a document's own kind stores it (<see cref="CollaborationDocumentKind"/>); an id of no registered kind is refused.</summary>
public sealed class CollaborationDocumentStore(IServiceProvider services) : IDocumentStore
{
    public Task<StoredDocument?> LoadAsync(string documentId, CancellationToken ct) => Of(documentId).LoadAsync(documentId, ct);

    public Task<MarkdownDocumentSchema?> BindSchemaAsync(string documentId, MarkdownDocumentSchema? schema, CancellationToken ct)
        => Of(documentId).BindSchemaAsync(documentId, schema, ct);

    public Task<FlushResult> FlushAsync(string documentId, DocSnapshot snapshot, CancellationToken ct) => Of(documentId).FlushAsync(documentId, snapshot, ct);

    public Task<AppendUpdateResult> AppendUpdateAsync(string documentId, Guid clientUpdateId, string userId, DateTimeOffset receivedAtUtc,
        ReadOnlyMemory<byte> update, CancellationToken ct)
        => Of(documentId).AppendUpdateAsync(documentId, clientUpdateId, userId, receivedAtUtc, update, ct);

    public Task<AppendUpdateResult> AppendUpdateAsync(string documentId, Guid clientUpdateId, string userId, DateTimeOffset receivedAtUtc,
        ReadOnlyMemory<byte> update, UpdateOrigin? origin, CancellationToken ct)
        => Of(documentId).AppendUpdateAsync(documentId, clientUpdateId, userId, receivedAtUtc, update, origin, ct);

    public Task<bool> HasExternalChangeAsync(string documentId, CancellationToken ct) => Of(documentId).HasExternalChangeAsync(documentId, ct);

    public Task LastPeerLeftAsync(string documentId, CancellationToken ct) => Of(documentId).LastPeerLeftAsync(documentId, ct);

    private IDocumentStore Of(string documentId)
        => services.GetKeyedService<IDocumentStore>(CollaborationDocumentKind.Of(documentId))
            ?? throw new FormatException("Invalid collaboration document identifier.");
}
