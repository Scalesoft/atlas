using Atlas.Server.Features.Collaboration.Contracts;

namespace Atlas.Server.Features.Collaboration;

/// <summary>A kind's access decision for its live documents (<see cref="CollaborationDocumentKind"/>), keyed by the kind's name.</summary>
public interface ICollaborationDocumentAuthorizer
{
    /// <summary>What the user of this browser session may do in the document; null when the id is not a valid one of the kind.</summary>
    Task<CollaboratorAuthorization?> AuthorizeAsync(string documentId, Guid userId, Guid? sessionId, CancellationToken ct);
}
