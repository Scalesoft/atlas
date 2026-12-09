namespace Atlas.Server.Features.Collaboration;

/// <summary>
/// A kind of live document Atlas serves through the one Yjs hub (docs/collaboration-unification-analysis.md § 2.5): the first segment of a
/// document id names it (page:{PageId:N}:{Generation:N}). A kind registers its IDocumentStore, IReservedNodeGuard and
/// <see cref="ICollaborationDocumentAuthorizer"/> as keyed services under that name (<see cref="PageDocumentKind"/>); the hub's store, guard
/// and authorization go to them by the id (<see cref="CollaborationDocumentStore"/>, <see cref="CollaborationReservedNodes"/>,
/// <see cref="AtlasCollaborationAuthenticator"/>). A document of no registered kind is refused, as an unknown id always was. The routing
/// reads only the first segment: each of a kind's services checks the whole id in its canonical form itself (WikiDocumentId), and its
/// store and guard are singletons (the hub resolves them from the root provider).
/// </summary>
public static class CollaborationDocumentKind
{
    /// <summary>The kind a document id names: its first segment, empty when it has none.</summary>
    public static string Of(string documentId)
    {
        var end = documentId.IndexOf(':', StringComparison.Ordinal);
        return end > 0 ? documentId[..end] : "";
    }
}
