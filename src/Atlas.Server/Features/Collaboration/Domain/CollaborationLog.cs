using NHibernate;
using NHibernate.Criterion;
using NHibernate.Linq;
using Atlas.Markdown.Sync;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Collaboration.Domain;

/// <summary>The durable update log: bounded idempotency receipts below the snapshot, an untouched recovery tail above it.</summary>
public sealed class CollaborationLog
{
    // The relay's idempotency window (Atlas.Markdown.Sync 0.4): retain at least what the relay still recognizes.
    public const int RecentCapacity = RecentUpdateWindow.MaxEntries;
    public const long RecentPayloadBytes = RecentUpdateWindow.MaxPayloadBytes;
    private readonly ISession m_session;

    public CollaborationLog(ISession session)
    {
        m_session = session;
    }

    /// <summary>Sequences and payload sizes of one generation, newest first. Never loads the payload bytes: octet_length takes a TOASTed
    /// value's size from its header, but it reads every row the filter leaves, so always restrict by page and generation.</summary>
    public async Task<IReadOnlyList<(long Sequence, int Bytes)>> SizesAsync(Guid pageId, Guid generation, CancellationToken ct)
    {
        var rows = await m_session.QueryOver<CollaborationUpdate>()
            .Where(x => x.PageId == pageId && x.Generation == generation)
            .OrderBy(x => x.Sequence).Desc
            .Select(Projections.Property<CollaborationUpdate>(x => x.Sequence),
                Projections.SqlFunction("octet_length", NHibernateUtil.Int64, Projections.Property<CollaborationUpdate>(x => x.Payload)))
            .ListAsync<object[]>(ct);
        return rows.Select(row => ((long)row[0], (int)(long)row[1])).ToArray();
    }
    public async Task PruneAsync(Guid pageId, Guid generation, long snapshotSequence, IReadOnlyList<(long Sequence, int Bytes)> sizes, CancellationToken ct)
    {
        long? bound = null;
        long bytes = 0;
        for (var ordinal = 1; ordinal <= sizes.Count; ordinal++)
        {
            var entry = sizes[ordinal - 1];
            bytes += entry.Bytes;
            if (ordinal > RecentCapacity || bytes > RecentPayloadBytes)
            {
                // Newest first, so both bounds are downward closed: this sequence and everything below it goes.
                bound = entry.Sequence;
                break;
            }
        }
        if (bound is not { } limit)
        {
            return;
        }
        // The pending insert must reach the database before the bulk delete decides what is still there.
        await m_session.FlushAsync(ct);
        var below = Math.Min(limit, snapshotSequence);
        await m_session.Query<CollaborationUpdate>().Where(x => x.PageId == pageId && x.Generation == generation && x.Sequence <= below).DeleteAsync(ct);
    }
}
