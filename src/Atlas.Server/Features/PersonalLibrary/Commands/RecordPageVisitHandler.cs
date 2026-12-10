using Atlas.Server.Features.PersonalLibrary.Contracts;
using Atlas.Server.Features.PersonalLibrary.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.PersonalLibrary.Commands;

public sealed class RecordPageVisitHandler
{
    private static readonly TimeSpan Throttle = TimeSpan.FromSeconds(60);
    private readonly ISession m_session;
    private readonly PersonalPageGuard m_guard;

    public RecordPageVisitHandler(ISession session, PersonalPageGuard guard)
    {
        m_session = session;
        m_guard = guard;
    }

    public async Task<PersonalPageState> Handle(RecordPageVisit command, CancellationToken ct)
    {
        var pageId = command.PageId;
        var (actor, isPage) = await m_guard.RequireResourceAsync(pageId, true, ct);
        var actorId = actor.Id;
        var now = DateTime.UtcNow;
        var cutoff = now - Throttle;
        // One round trip: the navigation entry and, for a page, its readership view within the throttle.
        var visitRead = m_session.QueryOver<PageVisit>().Where(x => x.UserId == actorId && x.PageId == pageId).FutureValue();
        var recentView = isPage
            ? m_session.QueryOver<PageReading>().Where(x => x.PageId == pageId && x.UserId == actorId && x.ViewedAt > cutoff).Select(x => x.Id).Take(1).FutureValue<Guid>()
            : null;
        var visit = await visitRead.GetValueAsync(ct);
        // The personal write lock also serializes the durable throttle after navigation retention. Readership counts pages only.
        if (recentView is not null && await recentView.GetValueAsync(ct) == Guid.Empty)
        {
            await m_session.SaveAsync(new PageReading { Id = Guid.NewGuid(), PageId = pageId, UserId = actorId, ViewedAt = now }, ct);
        }
        if (visit is null || now - visit.LastVisitedAt >= Throttle)
        {
            if (visit is null)
            {
                await m_session.SaveAsync(new PageVisit { Id = Guid.NewGuid(), UserId = actorId, PageId = pageId, LastVisitedAt = now }, ct);
            }
            else
            {
                visit.LastVisitedAt = now;
            }
            // The newest 100 per account stay: OperationalRetention (PageVisit) trims the rest hourly.
            await m_session.FlushAsync(ct);
        }
        return await m_guard.ReadStateAsync(pageId, actorId, ct);
    }
}
