using Atlas.Markdown.Sync;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Features.Pages.Live;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Collaboration;

/// <summary>
/// A save, restore or source replace outside the live session starts a new generation of the page's live document. After the change
/// commits, the peers still joined to an older generation are revalidated (denied: DocumentAccessChanged), so they join the current one
/// at once: a live page's reader (3.6-I Živě), which never writes and so never meets [SUPERSEDED], and a writer, which otherwise learnt
/// it only from its next write and had that text put back into the new generation. The periodic refresh runs only every minute.
/// </summary>
public sealed class CollaborationGenerationFence(DocumentAccessCoordinator access, ISession session) : IPageChangeObserver
{
    public async Task PageChangedAsync(Guid pageId, string kind, CancellationToken ct)
    {
        var generation = await session.QueryOver<PageCollaboration>().Where(x => x.PageId == pageId)
            .Select(x => x.Generation).SingleOrDefaultAsync<Guid>(ct);
        var prefix = $"page:{pageId:N}:";
        var current = generation == Guid.Empty ? null : new WikiDocumentId(pageId, generation).ToString();
        await access.RefreshDocumentsAsync(id => id.StartsWith(prefix, StringComparison.Ordinal) && id != current, ct);
    }
}
