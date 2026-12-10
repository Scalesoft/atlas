using Atlas.Server.Features.Ai.Availability;
using Atlas.Server.Features.Ai.Providers;
using Atlas.Server.Features.Ai.Settings;
using Atlas.Server.Features.Ai.Settings.Domain;
using Atlas.Server.Features.Ai.Settings.Queries;
using Atlas.Server.Features.AiIndex;
using Atlas.Server.Features.AiIndex.Domain;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Persistence;
using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Skills;

/// <summary>Where a run stands: <paramref name="Refreshing"/> the generation whose neighbour lists are being recomputed, up to
/// <paramref name="After"/> by topic id; counts for Úlohy.</summary>
public sealed record TopicIndexProgress(Guid? Refreshing, Guid After, int Embedded, int Refreshed);

/// <summary>
/// Index témat (docs/atlas-5.3-plan.md §3): a vector for every live topic in each live index generation (the generation's own embedding
/// model) and its nearest topics (TopicNeighbor), so that „Csharp“ finds the people of C# and then of .NET, and „informované souhlasy“ those
/// of „Consent management“. The topic's text is its name, aliases, broader topics, category and up to ten titles of its pages in spaces
/// in AI; its hash is the queue: only a changed text is embedded again (64 to a call), and the neighbours are recomputed after a change.
/// Idempotent from the current state: a second run finds nothing to do. Daily, after topic writes, after migration 2026120130, and
/// from Úlohy. Without an embeddings profile it does nothing: the search then uses names, aliases and the links by hand.
/// </summary>
public sealed class TopicIndexJob : IJobDefinition
{
    public const string JobId = "skills.topic-index";
    public const int Batch = 64;
    public const int Neighbours = 20;

    public string Id => JobId;

    public string Title => "Index témat";

    public string Description => "Spočítá vektory témat znalostí a jejich příbuzná témata pro hledání lidí podle znalostí.";

    public JobSchedule? Schedule => JobSchedule.Cron("40 2 * * *");

    public bool RunsWhenQuiet => true;

    public async Task RunAsync(JobContext context, CancellationToken ct)
    {
        var progress = context.Progress<TopicIndexProgress>() ?? new TopicIndexProgress(null, Guid.Empty, 0, 0);
        IReadOnlyDictionary<Guid, AiProfileSnapshot> profiles = new Dictionary<Guid, AiProfileSnapshot>();
        progress = await context.StepAsync(async (session, token) =>
        {
            // A merged topic is an alias now: its vector and lists go (the lists of others by cascade).
            await session.CreateSQLQuery("""
                DELETE FROM "TopicEmbedding" e USING "Tag" t WHERE t."Id" = e."TagId" AND t."MergedIntoId" IS NOT NULL
                """).ExecuteUpdateAsync(token);
            profiles = await ProfilesAsync(session, context.Services, token);
            return progress;
        }, ct);
        var factory = context.Services.GetRequiredService<IAiClientFactory>();
        foreach (var (generation, profile) in profiles.OrderBy(x => x.Key))
        {
            var changed = false;
            using (var generator = factory.Embeddings(profile, AiTaskCatalog.IndexEmbed))
            {
                // Forward by topic id: each batch reads only the topics after the last one (a topic changed meanwhile waits for the next run).
                var after = Guid.Empty;
                while (true)
                {
                    List<(Guid TagId, string Text, byte[] Hash)> batch = [];
                    var from = after;
                    progress = await context.StepAsync(async (session, token) => { batch = await ChangedAsync(session, generation, from, token); return progress; }, ct);
                    if (batch.Count == 0)
                    {
                        break;
                    }
                    after = batch[^1].TagId;
                    // The remote call runs between steps, never inside a transaction.
                    var embeddings = await generator.GenerateAsync(batch.Select(x => profile.DocumentPrefix + x.Text), cancellationToken: ct);
                    var done = progress.Embedded + batch.Count;
                    progress = await context.StepAsync(async (session, token) =>
                    {
                        for (var i = 0; i < batch.Count; i++)
                        {
                            await WriteAsync(session, generation, batch[i].TagId, batch[i].Hash, VectorText.Format(embeddings[i].Vector.Span), token);
                        }
                        return progress with { Embedded = done };
                    }, ct);
                    changed = true;
                    context.Summarize(new { topics = progress.Embedded, neighbours = progress.Refreshed });
                }
            }
            if (changed || progress.Refreshing == generation || !await HasNeighboursAsync(context, generation, progress, ct))
            {
                progress = await RefreshAsync(context, generation, progress with { Refreshing = generation, After = progress.Refreshing == generation ? progress.After : Guid.Empty }, ct);
            }
        }
        context.Summarize(new { topics = progress.Embedded, neighbours = progress.Refreshed });
        context.Log.LogInformation("Index témat: {Embedded} vektorů, {Refreshed} seznamů sousedů", progress.Embedded, progress.Refreshed);
    }

    /// <summary>The live generations with an enabled embeddings profile that is available; none while the AI switch is off.</summary>
    private static async Task<IReadOnlyDictionary<Guid, AiProfileSnapshot>> ProfilesAsync(ISession session, IServiceProvider services, CancellationToken ct)
    {
        if ((await CurrentAiSettings.LoadSwitchAsync(session, ct))?.Enabled != true)
        {
            return new Dictionary<Guid, AiProfileSnapshot>();
        }
        var generations = await new IndexStore(session).GenerationsAsync([IndexGenerationState.Building, IndexGenerationState.Active], ct);
        var profiles = await IndexProfiles.ResolveAsync(session, generations, enabledOnly: true, ct);
        var health = services.GetRequiredService<AiAvailability>().Health(AiProfileKind.Embeddings);
        return profiles.Where(x => x.Value.RevisionId != health.RevisionId || health.State == AiProfileState.Available).ToDictionary();
    }

    /// <summary>Topics whose text differs from the one their vector was made of (or that have none), up to <see cref="Batch"/>.</summary>
    private static Task<List<(Guid TagId, string Text, byte[] Hash)>> ChangedAsync(ISession session, Guid generation, Guid after, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            WITH {{SkillStore.Categories}}, texts AS (
              SELECT t."Id", t."Name" || '.'
                || COALESCE(' Také: ' || (SELECT string_agg(a."Name", ', ' ORDER BY a."Name") FROM "TagAlias" a WHERE a."TagId" = t."Id") || '.', '')
                || COALESCE(' Je součástí: ' || (SELECT string_agg(p."Name", ', ' ORDER BY p."Name") FROM "TagRelation" r JOIN "Tag" p ON p."Id" = r."ParentId"
                  WHERE r."TagId" = t."Id" AND r."Kind" = 'part_of' AND p."MergedIntoId" IS NULL) || '.', '')
                || COALESCE(' Kategorie: ' || (SELECT c."Name" FROM categories x JOIN "TopicCategory" c ON c."Id" = x.category WHERE x.tag = t."Id") || '.', '')
                || COALESCE(' Stránky: ' || (SELECT string_agg(y.title, '; ' ORDER BY y.title) FROM (
                    SELECT DISTINCT pr."Title" AS title FROM "PageTag" pt JOIN "Page" pg ON pg."Id" = pt."PageId" JOIN "PageRevision" pr ON pr."Id" = pg."PublishedRevisionId"
                    WHERE pt."TagId" = t."Id" AND pt."ActiveTo" IS NULL AND NOT pg."IsTrashed" AND NOT pg."IsTemplate" AND {{Atlas.Server.Platform.Identity.AccessSql.SpaceInAi("pg.\"SpaceId\"")}}
                    ORDER BY pr."Title" LIMIT 10) y) || '.', '') AS text
              FROM "Tag" t WHERE t."MergedIntoId" IS NULL AND t."Id" > :after
            )
            SELECT x."Id", x.text, sha256(convert_to(x.text, 'UTF8')) FROM texts x
            LEFT JOIN "TopicEmbedding" e ON e."GenerationId" = :generation AND e."TagId" = x."Id"
            WHERE e."TextHash" IS DISTINCT FROM sha256(convert_to(x.text, 'UTF8'))
            ORDER BY x."Id" LIMIT :batch
            """, new Dictionary<string, object> { ["generation"] = generation, ["batch"] = Batch, ["after"] = after },
            row => (row.GetGuid(0), row.GetString(1), (byte[])row.GetValue(2)), ct);

    private static Task WriteAsync(ISession session, Guid generation, Guid tagId, byte[] hash, string vector, CancellationToken ct)
        => session.CreateSQLQuery("""
            INSERT INTO "TopicEmbedding"("GenerationId","TagId","TextHash","Vector","IndexedAt") VALUES (:generation, :tag, :hash, CAST(:vector AS vector), now())
            ON CONFLICT ("GenerationId","TagId") DO UPDATE SET "TextHash" = EXCLUDED."TextHash", "Vector" = EXCLUDED."Vector", "IndexedAt" = EXCLUDED."IndexedAt"
            """).SetParameter("generation", generation).SetParameter("tag", tagId).SetParameter("hash", hash, NHibernateUtil.BinaryBlob)
            .SetParameter("vector", vector, NHibernateUtil.StringClob).ExecuteUpdateAsync(ct);

    private static async Task<bool> HasNeighboursAsync(JobContext context, Guid generation, TopicIndexProgress progress, CancellationToken ct)
    {
        var any = false;
        // A generation with vectors and no list at all (a refresh never finished before this checkpointing, or a new generation).
        await context.StepAsync(async (session, token) =>
        {
            any = (await session.ReadRowsAsync("""
                SELECT EXISTS (SELECT 1 FROM "TopicNeighbor" WHERE "GenerationId" = :g) OR NOT EXISTS (SELECT 1 FROM "TopicEmbedding" WHERE "GenerationId" = :g)
                """, new Dictionary<string, object> { ["g"] = generation }, row => row.GetBoolean(0), token)).Single();
            return progress;
        }, ct);
        return any;
    }

    /// <summary>The next topics of the generation's embeddings by id (the keyset of <see cref="RefreshAsync"/>).</summary>
    private static Task<List<Guid>> NextTagsAsync(ISession session, Guid generation, Guid after, CancellationToken ct)
        => session.ReadRowsAsync("""
            SELECT "TagId" FROM "TopicEmbedding" WHERE "GenerationId" = :g AND "TagId" > :after ORDER BY "TagId" LIMIT :batch
            """, new Dictionary<string, object> { ["g"] = generation, ["after"] = after, ["batch"] = Batch }, row => row.GetGuid(0), ct);

    /// <summary>Every topic's own list of nearest topics from <see cref="SkillRanking.Suggestion"/> on, in keyset batches by topic id.</summary>
    private static async Task<TopicIndexProgress> RefreshAsync(JobContext context, Guid generation, TopicIndexProgress progress, CancellationToken ct)
    {
        while (true)
        {
            var after = progress.After;
            var next = await context.StepAsync(async (session, token) =>
            {
                var tags = await NextTagsAsync(session, generation, after, token);
                if (tags.Count == 0)
                {
                    return progress with { Refreshing = null, After = Guid.Empty };
                }
                await session.CreateSQLQuery("""
                    SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true);
                    DELETE FROM "TopicNeighbor" WHERE "GenerationId" = :g AND "TagId" IN (:tags);
                    INSERT INTO "TopicNeighbor"("GenerationId","TagId","NeighborTagId","Rank","Similarity")
                    SELECT :g, kept."TagId", kept.near, CAST(row_number() OVER (PARTITION BY kept."TagId" ORDER BY kept.d, kept.near) AS smallint), CAST(1 - kept.d AS real)
                    FROM (
                      SELECT src."TagId", near."TagId" AS near, near.d FROM "TopicEmbedding" src
                      CROSS JOIN LATERAL (
                        SELECT e."TagId", e."Vector" <=> src."Vector" AS d FROM "TopicEmbedding" e
                        WHERE e."GenerationId" = :g AND e."TagId" <> src."TagId" ORDER BY e."Vector" <=> src."Vector" LIMIT :neighbours) near
                      WHERE src."GenerationId" = :g AND src."TagId" IN (:tags) AND 1 - near.d >= :from
                    ) kept;
                    """).SetParameter("g", generation).SetParameterList("tags", tags.ToArray()).SetParameter("neighbours", Neighbours)
                    .SetParameter("from", SkillRanking.Suggestion).ExecuteUpdateAsync(token);
                return progress with { After = tags[^1], Refreshed = progress.Refreshed + tags.Count };
            }, ct);
            context.Summarize(new { topics = next.Embedded, neighbours = next.Refreshed });
            if (next.Refreshing is null)
            {
                return next;
            }
            progress = next;
        }
    }
}
