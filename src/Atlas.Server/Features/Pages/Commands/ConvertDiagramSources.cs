using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Platform.Content;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Persistence;
using Atlas.Server.Platform.Validation;
using NHibernate;
using NHibernate.Criterion;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Pages.Commands;

// Maintenance a migration requests and an administrator may run again from Úlohy (atlas_run_job), not a user's command: no MCP tool of its own.

/// <summary>One batch of <see cref="DiagramSourceJob"/> over the checkpoint of the run <paramref name="RunId"/>.</summary>
public sealed record ConvertDiagramSources(long RunId);

/// <summary>The checkpoint of a run (JobRun.Progress) and its numbers: pages read up to <see cref="AfterPageId"/>, revisions rewritten,
/// pages deferred for their unsaved live edits and revisions left as they were because today's rules refuse them.</summary>
public sealed record DiagramSourceProgress(Guid AfterPageId, int Pages, int Revisions, int Deferred, int Refused)
{
    public static readonly DiagramSourceProgress Empty = new(Guid.Empty, 0, 0, 0, 0);
}

/// <summary>What a batch read (0: the pass is done) and the run's numbers after it.</summary>
public sealed record DiagramSourceRound(int Pages, DiagramSourceProgress Progress);

/// <summary>
/// A batch of the 5.4 conversion of diagrams (diagrams 4: a diagram's source is the node's text, so two people typing into it merge per
/// character): the next <see cref="BatchPages"/> pages whose working or published revision still holds a diagram with its source in the
/// data, under their page locks (as a save takes its page), each such revision rewritten in place by the read repair
/// (<see cref="LegacyDocumentRepair.DiagramText"/>) with the declaration of <c>diagrams</c> raised to the current version, validated and
/// with its Markdown written again. In place, so the revision keeps its author and time and older history stays as stored, read through
/// the same repair. The page's live collaboration is reset to a new generation, so the next session seeds from the converted revision. A
/// page with unsaved live edits that change its content, or with live activity in the last
/// <see cref="ConvertRequirementsOverviewHandler.PassDelay"/>, is not touched (its live state the server moves when it is opened,
/// LiveContentUpgrade), and the pass ends with a request for another run later. A revision whose conversion or validation throws stays as
/// stored, counted as refused. Its own reads and writes go through mapped entities (QueryOver, LINQ).
/// </summary>
public sealed class ConvertDiagramSourcesHandler(ISession session, IAtlasLocks locks, IJobRequests jobs, ILogger<ConvertDiagramSourcesHandler> logger)
{
    public const int BatchPages = 50;

    /// <summary>What a stored revision that needs the conversion holds (stored JSON is compact, and every writer puts the version and the
    /// source first): a diagram with its source in the data, whatever the declaration says (a checkpoint of a live state the server could
    /// not move is labelled 4). Not the declaration alone: the editor declares every installed plugin on every page.</summary>
    private const string OldShape = """{"type":"diagram","attrs":{"data":{"version":1,"source":""";

    public async Task<DiagramSourceRound> Handle(ConvertDiagramSources command, CancellationToken ct)
    {
        await locks.AcquireContentSharedAsync(ct);
        var progress = await ProgressAsync(session, command.RunId, ct);
        var batch = (await Current().Where(Restrictions.Gt(Projections.Property<PageRevision>(x => x.PageId), progress.AfterPageId))
            .Select(Projections.Distinct(Projections.Property<PageRevision>(x => x.PageId)))
            .OrderBy(x => x.PageId).Asc.Take(BatchPages).ListAsync<Guid>(ct)).ToList();
        if (batch.Count == 0)
        {
            if (progress.Deferred > 0)
            {
                await jobs.RequestAsync(DiagramSourceJob.JobId, "Stránky s neuloženými živými úpravami", notBefore: DateTime.UtcNow + ConvertRequirementsOverviewHandler.PassDelay, ct: ct);
            }
            return new DiagramSourceRound(0, progress);
        }
        var pages = await locks.LockPagesForUpdateAsync(batch, ct);
        // Read under the locks: what a save committed meanwhile is what is converted.
        var revisions = await Current().WhereRestrictionOn(x => x.PageId).IsIn(pages.ToArray())
            .OrderBy(x => x.PageId).Asc.ThenBy(x => x.Id).Asc
            .Select(x => x.Id, x => x.PageId, x => x.ContentJson).ListAsync<object[]>(ct);
        var due = new List<(Guid Id, Guid PageId, string Json, string Markdown)>();
        var refused = 0;
        foreach (var row in revisions)
        {
            var (id, pageId, stored) = ((Guid)row[0], (Guid)row[1], (string)row[2]);
            try
            {
                var json = Convert(stored);
                if (!ReferenceEquals(json, stored))
                {
                    due.Add((id, pageId, json, Rules.ValidateDocument(json).Markdown));
                }
            }
            catch (Exception error) when (error is not OperationCanceledException)
            {
                // A revision stored under older rules stays as it is, read through the repair, rather than failing every other page.
                logger.LogWarning("Revision {RevisionId} of page {PageId} keeps its stored shape: {Message}", id, pageId, error.Message);
                refused++;
            }
        }
        // Only a page that has a revision to rewrite waits for its editor: one already converted is never deferred.
        var editing = await ConvertRequirementsOverviewHandler.EditingAsync(session, due.Select(x => x.PageId).Distinct().ToList(), ct);
        var converted = new HashSet<Guid>();
        var written = 0;
        foreach (var (id, _, json, markdown) in due.Where(x => !editing.Contains(x.PageId)))
        {
            // Set-based, not a loaded entity: the revision keeps its version, author and time, and announces no new content.
            written += await session.Query<PageRevision>().Where(x => x.Id == id).UpdateAsync(x => new PageRevision { ContentJson = json, Markdown = markdown }, ct);
        }
        converted.UnionWith(due.Where(x => !editing.Contains(x.PageId)).Select(x => x.PageId));
        if (converted.Count > 0)
        {
            await new CollaborationCheckpoints(session).ResetAllAsync(converted, ct);
            await Search.SearchDocuments.RefreshAsync(session, converted, ct);
        }
        progress = new DiagramSourceProgress(batch[^1], progress.Pages + batch.Count, progress.Revisions + written,
            progress.Deferred + editing.Count, progress.Refused + refused);
        var checkpoint = JsonSerializer.Serialize(progress, JsonSerializerOptions.Web);
        await session.Query<JobRun>().Where(x => x.Id == command.RunId).UpdateAsync(x => new JobRun { Progress = checkpoint }, ct);
        return new DiagramSourceRound(batch.Count, progress);
    }

    public static async Task<DiagramSourceProgress> ProgressAsync(ISession session, long runId, CancellationToken ct)
        => await session.Query<JobRun>().Where(x => x.Id == runId).Select(x => x.Progress).SingleOrDefaultAsync(ct) is { } json
            ? JsonSerializer.Deserialize<DiagramSourceProgress>(json, JsonSerializerOptions.Web)!
            : DiagramSourceProgress.Empty;

    /// <summary>The working and published revisions of pages not purged (in the trash too, a template too) that hold the old shape.</summary>
    private IQueryOver<PageRevision, PageRevision> Current()
    {
        PageRevision revision = null!;
        Page page = null!;
        return session.QueryOver(() => revision)
            .JoinEntityAlias(() => page, () => page.Id == revision.PageId)
            .Where(() => page.PurgedAt == null && (revision.ActiveTo == null || page.PublishedRevisionId == revision.Id))
            .Where(Restrictions.On(() => revision.ContentJson).IsLike(OldShape, MatchMode.Anywhere));
    }

    /// <summary>The stored envelope in today's shape: the read repair and the current version of <c>diagrams</c>; the same string when
    /// nothing changes.</summary>
    internal static string Convert(string json)
    {
        JsonObject? root;
        try
        {
            root = JsonNode.Parse(json, documentOptions: MarkdownDocumentValidator.JsonOptions) as JsonObject;
        }
        catch (JsonException)
        {
            return json;
        }
        if (root?["document"] is not JsonObject document)
        {
            return json;
        }
        var changed = LegacyDocumentRepair.Repair(document);
        var current = CollaborationSchema.CurrentPluginVersions["diagrams"];
        foreach (var plugin in (root["plugins"] as JsonArray ?? []).OfType<JsonObject>())
        {
            if (plugin["id"] is JsonValue id && id.TryGetValue<string>(out var name) && name == "diagrams"
                && plugin["version"] is JsonValue version && version.TryGetValue<int>(out var number) && number < current)
            {
                plugin["version"] = current;
                changed = true;
            }
        }
        return changed ? root.ToJsonString(RichDocument.JsonWrite) : json;
    }
}
