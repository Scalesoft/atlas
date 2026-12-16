using System.Text.Json;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Platform.Events;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Persistence;
using NHibernate.Criterion;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Pages.Commands;

// Maintenance a migration requests and an administrator may run again from Úlohy (atlas_run_job), not a user's command: no MCP tool of its own.

/// <summary>One batch of <see cref="PublicationHealJob"/> over the checkpoint of the run <paramref name="RunId"/>.</summary>
public sealed record HealPublications(long RunId);

/// <summary>The checkpoint of a run (JobRun.Progress): published pages read up to <see cref="AfterPageId"/>, publications moved.</summary>
public sealed record PublicationHealProgress(Guid AfterPageId, int Pages, int Healed)
{
    public static readonly PublicationHealProgress Empty = new(Guid.Empty, 0, 0);
}

/// <summary>What a batch read (0: the pass is done) and the run's numbers after it.</summary>
public sealed record PublicationHealRound(int Read, PublicationHealProgress Progress);

/// <summary>
/// A batch of <see cref="PublicationHealJob"/>: the next <see cref="BatchPages"/> published pages, under their page locks, each whose working
/// revision is not the published one but is it in another form carried over to it (<see cref="PagePublications.HealAsync"/>). Nothing else
/// is written: no content, no revision, no live state. Its reads and writes go through mapped entities (QueryOver, LINQ).
/// </summary>
public sealed class HealPublicationsHandler(ISession session, IAtlasLocks locks, Outbox outbox)
{
    public const int BatchPages = 100;

    public async Task<PublicationHealRound> Handle(HealPublications command, CancellationToken ct)
    {
        await locks.AcquireContentSharedAsync(ct);
        var progress = await ProgressAsync(session, command.RunId, ct);
        var batch = (await session.QueryOver<Page>().Where(x => x.PurgedAt == null && x.PublishedRevisionId != null)
            .And(Restrictions.Gt(Projections.Property<Page>(x => x.Id), progress.AfterPageId))
            .OrderBy(x => x.Id).Asc.Select(x => x.Id).Take(BatchPages).ListAsync<Guid>(ct)).ToList();
        if (batch.Count == 0)
        {
            return new PublicationHealRound(0, progress);
        }
        var locked = (await locks.LockPagesForUpdateAsync(batch, ct)).ToArray();
        // Read under the locks: what a save or a publication committed meanwhile is what counts.
        var pages = await session.QueryOver<Page>().WhereRestrictionOn(x => x.Id).IsIn(locked).ListAsync(ct);
        var current = (await session.QueryOver<PageRevision>().WhereRestrictionOn(x => x.PageId).IsIn(locked).And(x => x.ActiveTo == null)
            .Select(x => x.Id, x => x.PageId).ListAsync<object[]>(ct)).ToDictionary(row => (Guid)row[1], row => (Guid)row[0]);
        var healed = 0;
        foreach (var page in pages)
        {
            if (page.PurgedAt is null && current.TryGetValue(page.Id, out var working) && working != page.PublishedRevisionId
                && await session.GetAsync<PageRevision>(working, ct) is { } revision
                && await PagePublications.HealAsync(session, outbox, page, revision, revision.AuthorId, ct))
            {
                healed++;
            }
        }
        progress = progress with { AfterPageId = batch[^1], Pages = progress.Pages + batch.Count, Healed = progress.Healed + healed };
        var checkpoint = JsonSerializer.Serialize(progress, JsonSerializerOptions.Web);
        await session.Query<JobRun>().Where(x => x.Id == command.RunId).UpdateAsync(x => new JobRun { Progress = checkpoint }, ct);
        return new PublicationHealRound(batch.Count, progress);
    }

    public static async Task<PublicationHealProgress> ProgressAsync(ISession session, long runId, CancellationToken ct)
        => await session.Query<JobRun>().Where(x => x.Id == runId).Select(x => x.Progress).SingleOrDefaultAsync(ct) is { } json
            ? JsonSerializer.Deserialize<PublicationHealProgress>(json, JsonSerializerOptions.Web)!
            : PublicationHealProgress.Empty;
}
