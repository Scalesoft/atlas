using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Domain;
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

/// <summary>One batch of <see cref="ChartGridJob"/> over the checkpoint of the run <paramref name="RunId"/>.</summary>
public sealed record ConvertChartGrids(long RunId);

/// <summary>The checkpoint of a run (JobRun.Progress) and its numbers: pages read up to <see cref="AfterPageId"/>, revisions rewritten, pages
/// deferred for their unsaved live edits, revisions left as they were because today's rules refuse them; then board blocks read up to
/// <see cref="AfterItemId"/> and rewritten.</summary>
public sealed record ChartGridProgress(Guid AfterPageId, int Pages, int Revisions, int Deferred, int Refused, Guid AfterItemId, int Items)
{
    public static readonly ChartGridProgress Empty = new(Guid.Empty, 0, 0, 0, 0, Guid.Empty, 0);
}

/// <summary>What a batch read (0: the pass is done) and the run's numbers after it.</summary>
public sealed record ChartGridRound(int Read, ChartGridProgress Progress);

/// <summary>
/// A batch of the 5.4 conversion of charts (charts 2: a chart's grid is the node's rows of cells, so two people changing different cells
/// merge), as <see cref="ConvertDiagramSourcesHandler"/> does for diagrams: first the next <see cref="BatchPages"/> pages whose working or
/// published revision still holds a chart with its grid in the data, under their page locks, each such revision rewritten in place by the
/// read repair (<see cref="LegacyDocumentRepair.ChartGrid"/>) with the declaration of <c>charts</c> raised to the current version,
/// validated and with its Markdown written again (the same fence); history stays as stored, read through the same repair. The page's live
/// collaboration is reset to a new generation. A page with unsaved live edits, or live activity in the last
/// <see cref="ConvertRequirementsOverviewHandler.PassDelay"/>, is not touched (its live state the server moves when it is opened,
/// LiveContentUpgrade), and the pass ends with a request for another run later. Then the board blocks, <see cref="BatchItems"/> at a time:
/// a block holding a chart in that shape is rewritten under its row lock (the lock a block's live document takes), its charts alone
/// repaired; its version, search text and history stay. A block with a live document is deferred like a page with live edits. Its own reads and writes go through mapped entities (QueryOver, LINQ).
/// </summary>
public sealed class ConvertChartGridsHandler(ISession session, IAtlasLocks locks, IJobRequests jobs, ILogger<ConvertChartGridsHandler> logger)
{
    public const int BatchPages = 50;
    public const int BatchItems = 200;

    /// <summary>What a stored revision that needs the conversion holds (compact JSON): a grid in a chart's data, whatever the declaration says.
    /// A grid key appears nowhere else in stored content; a page that only matches is read and left as it is.</summary>
    private const string OldShape = "\"grid\":[[";

    public async Task<ChartGridRound> Handle(ConvertChartGrids command, CancellationToken ct)
    {
        await locks.AcquireContentSharedAsync(ct);
        var progress = await ProgressAsync(session, command.RunId, ct);
        var batch = (await Current().Where(Restrictions.Gt(Projections.Property<PageRevision>(x => x.PageId), progress.AfterPageId))
            .Select(Projections.Distinct(Projections.Property<PageRevision>(x => x.PageId)))
            .OrderBy(x => x.PageId).Asc.Take(BatchPages).ListAsync<Guid>(ct)).ToList();
        if (batch.Count > 0)
        {
            progress = await PagesAsync(batch, progress, ct);
        }
        else if (await ItemsAsync(progress, ct) is { } items)
        {
            progress = items;
        }
        else
        {
            if (progress.Deferred > 0)
            {
                await jobs.RequestAsync(ChartGridJob.JobId, "Stránky s neuloženými živými úpravami", notBefore: DateTime.UtcNow + ConvertRequirementsOverviewHandler.PassDelay, ct: ct);
            }
            return new ChartGridRound(0, progress);
        }
        var checkpoint = JsonSerializer.Serialize(progress, JsonSerializerOptions.Web);
        await session.Query<JobRun>().Where(x => x.Id == command.RunId).UpdateAsync(x => new JobRun { Progress = checkpoint }, ct);
        return new ChartGridRound(Math.Max(batch.Count, 1), progress);
    }

    private async Task<ChartGridProgress> PagesAsync(List<Guid> batch, ChartGridProgress progress, CancellationToken ct)
    {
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
        var written = 0;
        foreach (var (id, _, json, markdown) in due.Where(x => !editing.Contains(x.PageId)))
        {
            // Set-based, not a loaded entity: the revision keeps its version, author and time, and announces no new content.
            written += await session.Query<PageRevision>().Where(x => x.Id == id).UpdateAsync(x => new PageRevision { ContentJson = json, Markdown = markdown }, ct);
        }
        var converted = due.Where(x => !editing.Contains(x.PageId)).Select(x => x.PageId).ToHashSet();
        if (converted.Count > 0)
        {
            await new CollaborationCheckpoints(session).ResetAllAsync(converted, ct);
            await Search.SearchDocuments.RefreshAsync(session, converted, ct);
        }
        return progress with
        {
            AfterPageId = batch[^1], Pages = progress.Pages + batch.Count, Revisions = progress.Revisions + written,
            Deferred = progress.Deferred + editing.Count, Refused = progress.Refused + refused,
        };
    }

    /// <summary>The next board blocks after the checkpoint, those with a chart of the old shape rewritten; null when none is left.</summary>
    private async Task<ChartGridProgress?> ItemsAsync(ChartGridProgress progress, CancellationToken ct)
    {
        var read = await session.QueryOver<BoardItem>().Where(x => x.Kind == BoardItemKinds.Block)
            .And(Restrictions.Gt(Projections.Property<BoardItem>(x => x.Id), progress.AfterItemId))
            .OrderBy(x => x.Id).Asc.Select(x => x.Id, x => x.PropsJson).Take(BatchItems).ListAsync<object[]>(ct);
        if (read.Count == 0)
        {
            return null;
        }
        // Only a block whose props hold a grid key is locked and read again.
        var ids = read.Where(row => ((string)row[1]).Contains("\"grid\"", StringComparison.Ordinal)).Select(row => (Guid)row[0]).ToList();
        // A block with a live document (F2) waits: its editors write the shape they hold back into the block; the block is converted once
        // the document is cleaned up, by the run the pass requests later (the editors read either shape meanwhile).
        var live = (await session.Query<BoardItemCollaboration>().Where(x => ids.Contains(x.ItemId)).Select(x => x.ItemId).ToListAsync(ct)).ToHashSet();
        var items = 0;
        foreach (var id in ids.Where(id => !live.Contains(id)))
        {
            // Under the row lock a block's live document and every board write take: nothing written meanwhile is put back.
            if (await session.GetAsync<BoardItem>(id, LockMode.Upgrade, ct) is { } item && item.PropsJson.Contains("\"grid\"", StringComparison.Ordinal)
                && ConvertProps(item.PropsJson) is { } props)
            {
                item.PropsJson = props;
                items++;
            }
        }
        await session.FlushAsync(ct);
        return progress with { AfterItemId = (Guid)read[^1][0], Items = progress.Items + items, Deferred = progress.Deferred + live.Count };
    }

    public static async Task<ChartGridProgress> ProgressAsync(ISession session, long runId, CancellationToken ct)
        => await session.Query<JobRun>().Where(x => x.Id == runId).Select(x => x.Progress).SingleOrDefaultAsync(ct) is { } json
            ? JsonSerializer.Deserialize<ChartGridProgress>(json, JsonSerializerOptions.Web)!
            : ChartGridProgress.Empty;

    /// <summary>The working and published revisions of pages not purged (in the trash too, a template too) that may hold the old shape.</summary>
    private IQueryOver<PageRevision, PageRevision> Current()
    {
        PageRevision revision = null!;
        Page page = null!;
        return session.QueryOver(() => revision)
            .JoinEntityAlias(() => page, () => page.Id == revision.PageId)
            .Where(() => page.PurgedAt == null && (revision.ActiveTo == null || page.PublishedRevisionId == revision.Id))
            .Where(Restrictions.On(() => revision.ContentJson).IsLike(OldShape, MatchMode.Anywhere));
    }

    /// <summary>The stored envelope in today's shape: the read repair and the current version of <c>charts</c>; the same string when nothing
    /// changes.</summary>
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
        var current = CollaborationSchema.CurrentPluginVersions["charts"];
        foreach (var plugin in (root["plugins"] as JsonArray ?? []).OfType<JsonObject>())
        {
            if (plugin["id"] is JsonValue id && id.TryGetValue<string>(out var name) && name == "charts"
                && plugin["version"] is JsonValue version && version.TryGetValue<int>(out var number) && number < current)
            {
                plugin["version"] = current;
                changed = true;
            }
        }
        return changed ? root.ToJsonString(RichDocument.JsonWrite) : json;
    }

    /// <summary>A board block's props with its charts in today's shape (only them: a block is one node, which another repair could split),
    /// or null when none changes.</summary>
    internal static string? ConvertProps(string json)
    {
        if (JsonNode.Parse(json) is not JsonObject props || props["block"] is not JsonObject block)
        {
            return null;
        }
        var changed = false;
        foreach (var chart in Charts(block).ToList())
        {
            changed |= LegacyDocumentRepair.Repair(chart);
        }
        return changed ? BoardJson.Write(props) : null;
    }

    private static IEnumerable<JsonObject> Charts(JsonNode? node) => node is not JsonObject value ? []
        : RichDocument.TypeOf(value) == "chart" ? [value] : (value["content"] as JsonArray ?? []).SelectMany(Charts);
}
