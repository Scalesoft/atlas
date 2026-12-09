using Atlas.Markdown.Sync;

namespace Atlas.Server.Features.Collaboration;

/// <summary>Password-reference decisions by the document's own kind (<see cref="CollaborationDocumentKind"/>); a document of no registered
/// kind admits none.</summary>
public sealed class CollaborationReservedNodes(IServiceProvider services) : IReservedNodeGuard
{
    public ValueTask<bool> AdmitAsync(ReservedNodeRequest request, CancellationToken ct)
        => services.GetKeyedService<IReservedNodeGuard>(CollaborationDocumentKind.Of(request.DocumentId))?.AdmitAsync(request, ct) ?? ValueTask.FromResult(false);
}
