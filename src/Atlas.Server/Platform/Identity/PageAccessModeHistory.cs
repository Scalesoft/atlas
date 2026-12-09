using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Identity;

/// <summary>
/// The history of a page's access mode (PageAccessModeRevision: space defaults or own access), written in the transaction of the change
/// with the actor the caller passes. A writer that creates a page or changes Page.OwnAccess calls <see cref="RecordAsync"/> after
/// changing the entity; it compares the page's row with its current revision, so a flush in between loses nothing. The current
/// revision is the mode's CAS version (SetPageAccessModeHandler).
/// Was TR_Page_AccessModeHistory until 3.6 (migration 2026110941); RightsAuditPinTests keeps the rows as the trigger wrote them.
/// </summary>
public static class PageAccessModeHistory
{
    public static async Task RecordAsync(ISession session, Page page, Guid? actorId, CancellationToken ct)
    {
        await session.FlushAsync(ct);
        // An unchanged mode keeps its revision; a new page has none to close.
        await TemporalHistory.AppendAsync(session, r => r.PageId == page.Id, (Page p) => p.Id == page.Id,
            new PageAccessModeRevision { Id = Guid.NewGuid(), PageId = page.Id, OwnAccess = page.OwnAccess, ChangedBy = actorId }, ct,
            unchanged: open => open.OwnAccess == page.OwnAccess);
    }
}
