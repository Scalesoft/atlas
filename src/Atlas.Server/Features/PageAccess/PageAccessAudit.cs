using Atlas.Server.Features.PageAccess.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.PageAccess;

public static class PageAccessAudit
{
    // Call only after authorization and content lookup, inside the delivery handler's transaction.
    // Failure must propagate: do not return content when its audit cannot be persisted.
    // An actor's opening carries its channel (and, for api and mcp, the token); a share-link opening carries none.
    public static Task RecordOpeningAsync(ISession session, Guid pageId, Guid revisionId, Guid? actorId,
        Guid? shareLinkId, RequestChannel? channel, CancellationToken ct) => session.SaveAsync(new PageOpening
        {
            PageId = pageId, RevisionId = revisionId, ActorId = actorId, ShareLinkId = shareLinkId, Action = shareLinkId is null ? "page.opened" : "share.opened",
            Channel = channel?.Code, ApiTokenId = channel?.ApiTokenId,
        }, ct);
}
