using NHibernate;
using Atlas.Server.Platform.Persistence;
using Atlas.Server.Features.PageTags.Domain;
using Atlas.Server.Features.Search.Contracts;
using ISession = NHibernate.ISession;
using Atlas.Server.Features.PageTags.Queries;

namespace Atlas.Server.Features.PageTags;

/// <summary>Bounded metadata queries; visibility is applied in SQL before any result limit.</summary>
public sealed class PageTagStore(ISession session)
{
    // Page roles from EffectivePageAccess (WP3 S3), filtered by the actor before the join so the view uses its UserId
    // indexes; the same draft rule as PageListing and PersonalPageGuard. No document bodies enter this projection.
    internal static readonly string AccessiblePages = $$"""
        WITH {{AccessSql.ActorCte}}, accessible AS (
          SELECT p."Id",p."SpaceId",s."Name" AS "SpaceName",p."PublishedRevisionId",
            working."Id" AS "WorkingRevisionId",working."Title" AS "WorkingTitle",
            working."ActiveFrom" AS "WorkingAt",published."Title" AS "PublishedTitle",
            publication."ActiveFrom" AS "PublishedAt",permission."Role" AS role
          FROM "EffectivePageAccess" permission
          JOIN "Page" p ON p."Id"=permission."PageId" JOIN "Space" s ON s."Id"=p."SpaceId"
          JOIN "PageRevision" working ON working."PageId"=p."Id" AND working."ActiveTo" IS NULL
          LEFT JOIN "PageRevision" published ON published."Id"=p."PublishedRevisionId"
          LEFT JOIN "PagePublication" publication ON publication."PageId"=p."Id" AND publication."ActiveTo" IS NULL
          CROSS JOIN actor a
           WHERE permission."UserId"=:actor AND NOT p."IsTrashed" AND NOT p."IsTemplate"
            AND (NOT :ai OR {{AccessSql.SpaceInAi("p.\"SpaceId\"")}})
            AND (p."PublishedRevisionId" IS NOT NULL
              OR permission."Role">=2 AND (p."OwnerId"=a."Id" OR a."IsWikiAdmin"))
        )
        """;

    public async Task<PageTagState> ReadAsync(Guid pageId, CancellationToken ct)
    {
        var rows = await Current(new UuidIn("tagged.PageId", [pageId])).Take(20).ListAsync<object[]>(ct);
        return new PageTagState(rows.Select(row => new TagDto((Guid)row[0], (string)row[1])).ToArray());
    }

    /// <summary>Current tags of many pages in one statement (the space tree of MCP); the caller has decided the pages are readable.</summary>
    public async Task<IReadOnlyDictionary<Guid, TagDto[]>> ReadManyAsync(Guid[] pageIds, CancellationToken ct)
    {
        if (pageIds.Length == 0) return new Dictionary<Guid, TagDto[]>();
        var rows = await Current(new UuidIn("tagged.PageId", pageIds), byPage: true).ListAsync<object[]>(ct);
        return rows.GroupBy(row => (Guid)row[2]).ToDictionary(group => group.Key,
            group => group.Select(row => new TagDto((Guid)row[0], (string)row[1])).ToArray());
    }

    /// <summary>The current tags of the pages <paramref name="pages"/> selects (alias tagged), by name: id, name and page.</summary>
    private IQueryOver<Tag, Tag> Current(NHibernate.Criterion.ICriterion pages, bool byPage = false)
    {
        Tag tag = null!;
        PageTag tagged = null!;
        var query = session.QueryOver(() => tag)
            .JoinEntityAlias(() => tagged, () => tagged.TagId == tag.Id && tagged.ActiveTo == null, NHibernate.SqlCommand.JoinType.InnerJoin)
            .Where(pages);
        query = byPage ? query.OrderBy(() => tagged.PageId).Asc.ThenBy(() => tag.NormalizedName).Asc : query.OrderBy(() => tag.NormalizedName).Asc;
        return query.ThenBy(() => tag.Id).Asc.Select(NHibernate.Criterion.Projections.Property(() => tag.Id), NHibernate.Criterion.Projections.Property(() => tag.Name),
            NHibernate.Criterion.Projections.Property(() => tagged.PageId));
    }

    public async Task<Guid> ResolveAsync(string name, string normalizedName, UserAccount actor, CancellationToken ct)
    {
        // Another spelling of an existing tag is that tag (skills spec §3): the exact name, an alias, then the folded name or alias
        // („C Sharp“ = „c-sharp“), a merged tag's the tag it went into.
        // shortcut: the folded comparison scans the tag catalog (no index); add an expression index once it holds tens of thousands of tags.
        var known = await session.CreateSQLQuery($"""
            SELECT id FROM (
              SELECT COALESCE(t."MergedIntoId", t."Id") AS id, 0 AS rank FROM "Tag" t WHERE t."NormalizedName" = :name
              UNION ALL SELECT COALESCE(t."MergedIntoId", t."Id"), 1 FROM "TagAlias" a JOIN "Tag" t ON t."Id" = a."TagId" WHERE a."NormalizedName" = :name
              UNION ALL SELECT COALESCE(t."MergedIntoId", t."Id"), 2 FROM "Tag" t WHERE {Skills.SkillStore.Fold("t.\"NormalizedName\"")} = {Skills.SkillStore.Fold(":name")}
              UNION ALL SELECT COALESCE(t."MergedIntoId", t."Id"), 3 FROM "TagAlias" a JOIN "Tag" t ON t."Id" = a."TagId" WHERE {Skills.SkillStore.Fold("a.\"NormalizedName\"")} = {Skills.SkillStore.Fold(":name")}
            ) x WHERE rank < 2 OR {Skills.SkillStore.Fold(":name")} <> '' ORDER BY rank, id LIMIT 1
            """).AddScalar("id", NHibernateUtil.Guid).SetParameter("name", normalizedName).UniqueResultAsync<Guid?>(ct);
        return known ?? await CreateAsync(name, normalizedName, actor, ct);
    }

    /// <summary>The tag of exactly this normalized name (the one it went into when merged), new when there is none; no other spelling.</summary>
    public async Task<Guid> CreateAsync(string name, string normalizedName, UserAccount actor, CancellationToken ct)
    {
        // Ordered caller acquisition plus ON CONFLICT prevents catalog races across pages/spaces.
        await session.CreateSQLQuery("""
            INSERT INTO "Tag"("Id","Name","NormalizedName","CreatedAt","CreatedById")
            VALUES (:id,:name,:normalized,:created,:actor)
            ON CONFLICT ("NormalizedName") DO NOTHING
            """).SetParameter("id", Guid.CreateVersion7()).SetParameter("name", name)
            .SetParameter("normalized", normalizedName).SetParameter("created", DateTime.UtcNow, NHibernateUtil.UtcDateTime)
            .SetParameter("actor", actor.Id).ExecuteUpdateAsync(ct);
        var created = await session.QueryOver<Tag>().Where(t => t.NormalizedName == normalizedName).Select(t => t.Id, t => t.MergedIntoId)
            .SingleOrDefaultAsync<object[]>(ct);
        return created[1] as Guid? ?? (Guid)created[0];
    }

    public async Task<Dictionary<Guid, DateTime>> PreviousBoundariesAsync(Guid pageId, Guid[] tagIds, CancellationToken ct)
    {
        if (tagIds.Length == 0) return [];
        var rows = await session.QueryOver<PageTag>().Where(x => x.PageId == pageId).And(new UuidIn(nameof(PageTag.TagId), tagIds))
            .Select(NHibernate.Criterion.Projections.Group<PageTag>(x => x.TagId),
                NHibernate.Criterion.Projections.Max(NHibernate.Criterion.Projections.SqlFunction("coalesce", NHibernateUtil.UtcDateTime,
                    NHibernate.Criterion.Projections.Property<PageTag>(x => x.ActiveTo), NHibernate.Criterion.Projections.Property<PageTag>(x => x.ActiveFrom))))
            .ListAsync<object[]>(ct);
        return rows.ToDictionary(row => (Guid)row[0], row => (DateTime)row[1]);
    }

    /// <param name="aiScopeOnly">G5 of MCP: pages of a space switched out of AI and MCP count as not existing, so neither their tags nor they appear.</param>
    public async Task<TagSuggestions> SuggestAsync(UserAccount actor, string query, bool aiScopeOnly, CancellationToken ct)
    {
        var rows = await Bind(session.CreateSQLQuery(AccessiblePages + """

            SELECT DISTINCT t."Id",t."Name",t."NormalizedName" FROM "Tag" t
            JOIN "PageTag" pt ON pt."TagId"=t."Id" AND pt."ActiveTo" IS NULL
            JOIN accessible p ON p."Id"=pt."PageId"
            WHERE position(:query in t."NormalizedName")>0
            ORDER BY t."NormalizedName",t."Id" LIMIT 20
            """), actor, aiScopeOnly).SetParameter("query", query).ListAsync<object[]>(ct);
        return new TagSuggestions(rows.Select(row => new TagDto((Guid)row[0], (string)row[1])).ToArray());
    }

    public async Task<SearchResponse> BrowseAsync(UserAccount actor, ListTaggedPages request, string query, DateTime? changedSince, bool aiScopeOnly, CancellationToken ct)
    {
        var rows = await Bind(session.CreateSQLQuery(AccessiblePages + """
            , selected AS (
              SELECT p."Id",p."SpaceId",p."SpaceName",
                CASE WHEN :content='published' OR p.role<2 THEN p."PublishedTitle" ELSE p."WorkingTitle" END AS title,
                CASE WHEN :content='published' OR p.role<2 THEN p."PublishedAt"
                  ELSE greatest(p."WorkingAt",p."PublishedAt") END AS changed_at,
                p."PublishedAt" AS published_at,
                (:content<>'published' AND p.role>=2 AND p."WorkingRevisionId" IS DISTINCT FROM p."PublishedRevisionId") AS is_draft
              FROM accessible p JOIN "PageTag" pt ON pt."PageId"=p."Id" AND pt."ActiveTo" IS NULL
              WHERE pt."TagId"=:tag AND (:space IS NULL OR p."SpaceId"=:space)
                AND (:content<>'published' OR p."PublishedRevisionId" IS NOT NULL)
                AND (:content<>'drafts' OR p.role>=2 AND p."WorkingRevisionId" IS DISTINCT FROM p."PublishedRevisionId")
            )
            SELECT "Id","SpaceId","SpaceName",title,changed_at,published_at,is_draft FROM selected
            WHERE position(:query in lower(normalize(title,NFKC)))>0
              AND (:since IS NULL OR changed_at>=:since)
            ORDER BY CASE WHEN :latest THEN changed_at END DESC NULLS LAST,title,"Id"
            LIMIT :take OFFSET :skip
            """).AddScalar("Id", NHibernateUtil.Guid).AddScalar("SpaceId", NHibernateUtil.Guid)
            .AddScalar("SpaceName", NHibernateUtil.String).AddScalar("title", NHibernateUtil.String)
            .AddScalar("changed_at", NHibernateUtil.UtcDateTime).AddScalar("published_at", NHibernateUtil.UtcDateTime)
            .AddScalar("is_draft", NHibernateUtil.Boolean), actor, aiScopeOnly)
            .SetParameter("tag", request.TagId).SetParameter("space", request.SpaceId, NHibernateUtil.Guid)
            .SetParameter("content", request.Options.Content).SetParameter("query", query)
            .SetParameter("since", changedSince, NHibernateUtil.UtcDateTime)
            .SetParameter("latest", request.Options.Sort == "published")
            .SetParameter("take", request.Limit + 1).SetParameter("skip", request.Offset).ListAsync<object[]>(ct);
        var more = rows.Count > request.Limit;
        var items = rows.Take(request.Limit).Select(row => new SearchHit((Guid)row[0], (Guid)row[1], (string)row[2], (string)row[3], "")
        {
            ChangedAt = (DateTime?)row[4], PublishedAt = (DateTime?)row[5], IsDraft = (bool)row[6]
        }).ToArray();
        return new SearchResponse(items, more) { NextOffset = more ? request.Offset + request.Limit : null };
    }


    /// <summary>Existing tags of readable pages in one space, visibility applied before the bound.</summary>
    public async Task<IReadOnlyList<TagDto>> CandidatesInSpaceAsync(UserAccount actor, Guid spaceId, CancellationToken ct)
    {
        var rows = await Bind(session.CreateSQLQuery(AccessiblePages + """
            SELECT DISTINCT t."Id",t."Name",t."NormalizedName" FROM "Tag" t
            JOIN "PageTag" pt ON pt."TagId"=t."Id" AND pt."ActiveTo" IS NULL
            JOIN accessible p ON p."Id"=pt."PageId"
            WHERE p."SpaceId"=:space
            ORDER BY t."NormalizedName",t."Id" LIMIT 50
            """), actor, false).SetParameter("space", spaceId).ListAsync<object[]>(ct);
        return rows.Select(row => new TagDto((Guid)row[0], (string)row[1])).ToArray();
    }

    private static IQuery Bind(ISQLQuery query, UserAccount actor, bool aiScopeOnly) =>
        query.SetParameter("actor", actor.Id).SetParameter("stamp", actor.SecurityStamp).SetParameter("ai", aiScopeOnly);
}
