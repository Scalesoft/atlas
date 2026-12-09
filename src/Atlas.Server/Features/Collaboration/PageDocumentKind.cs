using Atlas.Markdown.Sync;
using Atlas.Server.Features.Collaboration.Contracts;
using Atlas.Server.Features.Collaboration.Queries;
using Wolverine;

namespace Atlas.Server.Features.Collaboration;

/// <summary>
/// The page's live document, page:{PageId:N}:{Generation:N} (WikiDocumentId), as a <see cref="CollaborationDocumentKind"/>: its state in
/// the page's collaboration tables (<see cref="PostgresCollaborationStore"/>), its password references against the page's secrets
/// (<see cref="SecretReferenceNodeGuard"/>), access from the page and its publication (<see cref="PageDocumentAuthorizer"/>). Seeds, live
/// writes, checkpoints and the generation fence stay the page's own code.
/// </summary>
public static class PageDocumentKind
{
    public const string Name = "page";

    /// <summary>A page's live document shares collaborator colours with its view session (ViewSessions, page:{D}); any other id is its own scope.</summary>
    public static string ColorScope(string documentId)
        => documentId.Split(':') is [Name, var page, _] && Guid.TryParseExact(page, "N", out var pageId) ? Name + ":" + pageId.ToString("D") : documentId;

    public static IServiceCollection AddPageDocumentKind(this IServiceCollection services)
    {
        services.AddKeyedSingleton<IDocumentStore, PostgresCollaborationStore>(Name);
        services.AddKeyedSingleton<IReservedNodeGuard, SecretReferenceNodeGuard>(Name);
        services.AddKeyedScoped<ICollaborationDocumentAuthorizer, PageDocumentAuthorizer>(Name);
        return services;
    }
}

/// <summary>Access to a page's live document: the page, its publication mode and its password references (<see cref="AuthorizeCollaborator"/>).</summary>
public sealed class PageDocumentAuthorizer(IMessageBus bus) : ICollaborationDocumentAuthorizer
{
    public async Task<CollaboratorAuthorization?> AuthorizeAsync(string documentId, Guid userId, Guid? sessionId, CancellationToken ct)
        => AtlasCollaborationAuthenticator.TryDocumentId(documentId, out var pageId, out var generation)
            ? await bus.InvokeAsync<CollaboratorAuthorization>(new AuthorizeCollaborator(pageId, generation, userId, sessionId), ct)
            : null;
}
