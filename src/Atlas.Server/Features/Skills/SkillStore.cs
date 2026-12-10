using System.Data.Common;
using System.Text.Json;
using Atlas.Server.Features.Contacts;
using Atlas.Server.Features.PageTags;
using Atlas.Server.Platform.Persistence;
using NHibernate;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Skills;

/// <summary>
/// The SQL of people's topics (docs/skills-design.md §2–§5). Page access is <see cref="PageTagStore.AccessiblePages"/> (the reader's pages,
/// on MCP not of a space switched out of AI); contacts are filtered by the caller (ContactDirectory). The anonymous ratings never leave this
/// class one by one: a summary counts them and averages them, only a wiki admin gets the raters.
/// </summary>
public sealed class SkillStore(ISession session)
{
    /// <summary>A name folded for duplicates: lower case, no diacritics, nothing but letters, digits, # and +, and the composite key of 5.3
    /// (plan §3; a space, hyphen or underscore between the parts aside): a one-letter word with „sharp“ is „#“, with „plus plus“ „++“, „dot net“ is „.NET“, so Csharp = C sharp = C# and
    /// C plus plus = C++ without an alias. <see cref="SkillsHandler.Folded"/> is the same in memory.</summary>
    public static string Fold(string expression) => "regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(public.unaccent(" + expression + ")), "
        + @"'\m([a-z])[^a-z0-9]*sharp\M', '\1#', 'g'), '\m([a-z])[^a-z0-9]*plus[^a-z0-9]*plus\M', '\1++', 'g'), '\mdot[^a-z0-9]*net\M', 'net', 'g'), '[^a-z0-9#+]+', '', 'g')";

    /// <summary>The account whose own contact each of :contacts is (its account contact: directoryId, live, not private, as
    /// <see cref="AccountContacts.OwnContact"/> and <see cref="OwnContactAsync"/>), null for a contact of nobody. The link is only an admin's to
    /// move (ContactObjectType.RefuseIdentityMoveAsync): nobody makes a colleague's contact their own by editing it.</summary>
    private const string Owners = """
        owner AS (
          SELECT c."Id" AS contact, a."Id" AS account FROM "ContentResource" c
          LEFT JOIN "UserAccount" a ON CAST(a."Id" AS text) = lower(c."Data"->>'directoryId') AND c."TrashedAt" IS NULL AND c."Scope" <> 'private'
          WHERE c."Id" = ANY(:contacts)
        )
        """;

    /// <summary>A rating of rating row r that others may count: not private, of a live contact that is not somebody's private one (a topic
    /// rated on a private contact or in the trash names nothing to anybody but its rater).</summary>
    private const string Counted = """
        r."Visibility" <> 'private' AND EXISTS (SELECT 1 FROM "ContentResource" rc WHERE rc."Id" = r."ContactId" AND rc."TrashedAt" IS NULL AND rc."Scope" <> 'private')
        """;

    /// <summary>How many people know each topic, counting only <see cref="Counted"/> ratings.</summary>
    private const string People = $$"""
        people AS (SELECT r."TagId", count(DISTINCT r."ContactId") AS n FROM "SkillRating" r WHERE {{Counted}} GROUP BY r."TagId")
        """;

    /// <summary>Tags the reader may know of: on a readable page, or rated in a way the reader may see.</summary>
    private const string VisibleTags = $$"""
        visible AS (
          SELECT pt."TagId" FROM "PageTag" pt JOIN accessible p ON p."Id" = pt."PageId" WHERE pt."ActiveTo" IS NULL
          UNION SELECT r."TagId" FROM "SkillRating" r WHERE r."RaterId" = :actor OR {{Counted}}
          UNION SELECT r."ContextTagId" FROM "SkillRating" r WHERE r."ContextTagId" IS NOT NULL AND (r."RaterId" = :actor OR {{Counted}})
        ), {{People}}
        """;

    /// <summary>Each live topic's category (plan §2.1): its own, else the nearest broader topic's along part_of (C# → .NET → Technologie),
    /// the first category in order when two broader topics at one distance differ. A topic with none anywhere up is not in it („Nezařazeno“).</summary>
    public const string Categories = """
        categories AS (
          SELECT x.tag, x.category FROM (
            WITH RECURSIVE up(tag, at, depth) AS (
              SELECT t."Id", t."Id", 0 FROM "Tag" t WHERE t."MergedIntoId" IS NULL
              UNION ALL SELECT up.tag, r."ParentId", up.depth + 1 FROM up JOIN "Tag" a ON a."Id" = up.at AND a."CategoryId" IS NULL
                JOIN "TagRelation" r ON r."TagId" = up.at AND r."Kind" = 'part_of' WHERE up.depth < 8
            )
            SELECT DISTINCT ON (up.tag) up.tag, c."Id" AS category FROM up JOIN "Tag" t ON t."Id" = up.at JOIN "TopicCategory" c ON c."Id" = t."CategoryId"
            ORDER BY up.tag, up.depth, c."Order", c."Id"
          ) x
        )
        """;

    /// <summary><see cref="Anonymous"/>: how many of <see cref="Peers"/> are shared (not signed) by others than the reader, the ones the
    /// threshold protects; <see cref="Signed"/> and <see cref="SignedAverage"/> the signed ones; <see cref="Band"/> and <see cref="BandAverage"/>
    /// the oldest anonymous ratings up to the band their count is in (<see cref="Bands"/>), the only ones a reader's number is made of
    /// (SkillsHandler.View). <see cref="Peers"/> and <see cref="PeerAverage"/> are exact, for a wiki admin in the app only.
    /// <para>5.3: a record without a level counts in none of these (outside the average, plan §2.2); <see cref="SelfRecorded"/> and
    /// <see cref="MineRecorded"/> say a record exists all the same. <see cref="ContextId"/> the product the knowledge is in (each its own row),
    /// <see cref="CategoryId"/> the topic's category (<see cref="Categories"/>), <see cref="UpdatedAt"/> the newest date the reader may see
    /// (the person's own record, a signed one, the reader's own).</para></summary>
    public sealed record Summary(Guid ContactId, Guid TagId, string Name, int? Self, string? SelfNote, int Peers, double? PeerAverage, int? Mine, string? MyVisibility,
        string? MyNote, IReadOnlyList<SkillRater> Raters, string? Group = null, int Anonymous = 0, int Signed = 0, double? SignedAverage = null, int Band = 0,
        double? BandAverage = null, Guid? ContextId = null, string? ContextName = null, Guid? CategoryId = null, DateTime? UpdatedAt = null,
        bool SelfRecorded = false, bool MineRecorded = false);

    /// <summary>The bands of anonymous ratings (3–4, 5–9, 10–19, 20–49, 50+): a reader's number takes the oldest ratings up to the band's start,
    /// so one more anonymous rating inside a band changes nothing anybody sees, and crossing into the next adds at least two at once.</summary>
    public static readonly int[] Bands = [3, 5, 10, 20, 50];

    private static readonly string BandStart = "CASE " + string.Join(" ", Bands.Reverse().Select(start => $"WHEN anon_n >= {start} THEN {start}")) + " ELSE anon_n END";

    /// <summary>The ratings of :contacts (in :tags, or all when null) as <paramref name="actor"/> may see them, one row per contact and topic.</summary>
    public Task<List<Summary>> SummariesAsync(UserAccount actor, bool admin, bool aiScopeOnly, Guid[] contacts, Guid[]? tags, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}, {{Owners}}, {{Categories}}, joined AS (
              -- A record without a level is no rating anybody counts: never anonymous, never in a number (plan §2.2).
              SELECT r.*, COALESCE(r."RaterId" = o.account, false) AS self, u."DisplayName" AS rater,
                NOT COALESCE(r."RaterId" = o.account, false) AND r."Visibility" = 'shared' AND r."Level" IS NOT NULL AS anon
              FROM "SkillRating" r JOIN owner o ON o.contact = r."ContactId" JOIN "UserAccount" u ON u."Id" = r."RaterId"
              WHERE :alltags OR r."TagId" = ANY(:tags)
            ), counted AS (
              -- Each anonymous rating's place among the person's in the topic, oldest first (the id is time-ordered), and how many there are.
              SELECT j.*, row_number() OVER (PARTITION BY j."ContactId", j."TagId", j."ContextTagId", j.anon ORDER BY j."Id") AS place,
                count(*) FILTER (WHERE j.anon) OVER (PARTITION BY j."ContactId", j."TagId", j."ContextTagId") AS anon_n
              FROM joined j
            ), rated AS (
              SELECT c.*, c.anon AND c.place <= {{BandStart}} AS banded FROM counted c
            )
            SELECT r."ContactId", t."Id", t."Name",
              max(r."Level") FILTER (WHERE r.self AND (r."Visibility" <> 'private' OR r."RaterId" = :actor)),
              max(r."Note") FILTER (WHERE r.self AND (r."Visibility" <> 'private' OR r."RaterId" = :actor)),
              count(*) FILTER (WHERE NOT r.self AND r."Visibility" <> 'private' AND r."Level" IS NOT NULL),
              avg(r."Level") FILTER (WHERE NOT r.self AND r."Visibility" <> 'private')::float8,
              max(r."Level") FILTER (WHERE r."RaterId" = :actor),
              max(r."Visibility") FILTER (WHERE r."RaterId" = :actor),
              max(r."Note") FILTER (WHERE r."RaterId" = :actor),
              COALESCE(jsonb_agg(jsonb_build_object('name', r.rater, 'level', r."Level", 'visibility', r."Visibility", 'note', r."Note") ORDER BY r."Level" DESC NULLS LAST, r.rater)
                FILTER (WHERE NOT r.self AND r."RaterId" <> :actor AND (r."Visibility" = 'signed' OR :admin AND r."Visibility" = 'shared')), '[]')::text,
              (SELECT min(g."Name") FROM "TagRelation" k JOIN "Tag" g ON g."Id" = k."ParentId" WHERE k."TagId" = t."Id" AND k."Kind" = 'part_of'
                AND g."Id" IN (SELECT "TagId" FROM visible)),
              count(*) FILTER (WHERE r.anon AND r."RaterId" <> :actor),
              count(*) FILTER (WHERE NOT r.self AND r."Visibility" = 'signed' AND r."Level" IS NOT NULL),
              avg(r."Level") FILTER (WHERE NOT r.self AND r."Visibility" = 'signed')::float8,
              count(*) FILTER (WHERE r.banded),
              avg(r."Level") FILTER (WHERE r.banded)::float8,
              r."ContextTagId", x."Name", cat.category,
              max(r."UpdatedAt") FILTER (WHERE r.self AND r."Visibility" <> 'private' OR r."Visibility" = 'signed' OR r."RaterId" = :actor),
              COALESCE(bool_or(r.self AND (r."Visibility" <> 'private' OR r."RaterId" = :actor)), false),
              COALESCE(bool_or(r."RaterId" = :actor), false)
            FROM rated r JOIN "Tag" t ON t."Id" = r."TagId" LEFT JOIN "Tag" x ON x."Id" = r."ContextTagId" LEFT JOIN categories cat ON cat.tag = t."Id"
            GROUP BY r."ContactId", t."Id", t."Name", r."ContextTagId", x."Name", cat.category
            HAVING bool_or(r."Visibility" <> 'private' OR r."RaterId" = :actor)
            """, new Dictionary<string, object>
            {
                ["contacts"] = contacts, ["tags"] = tags ?? [], ["alltags"] = tags is null, ["actor"] = actor.Id, ["admin"] = admin,
                ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly
            }, row => new Summary(row.GetGuid(0), row.GetGuid(1), row.GetString(2), Int(row, 3), Text(row, 4), (int)row.GetInt64(5),
                row.IsDBNull(6) ? null : row.GetDouble(6), Int(row, 7), Text(row, 8), Text(row, 9),
                JsonSerializer.Deserialize<SkillRater[]>(row.GetString(10), JsonSerializerOptions.Web) ?? [], Text(row, 11), (int)row.GetInt64(12), (int)row.GetInt64(13), row.IsDBNull(14) ? null : row.GetDouble(14),
                (int)row.GetInt64(15), row.IsDBNull(16) ? null : row.GetDouble(16), row.IsDBNull(17) ? null : row.GetGuid(17), Text(row, 18),
                row.IsDBNull(19) ? null : row.GetGuid(19), row.IsDBNull(20) ? null : row.GetDateTime(20), row.GetBoolean(21), row.GetBoolean(22)), ct);

    public sealed record Evidence(Guid ContactId, Guid TagId, Guid PageId, string Title, string SpaceName, bool InContext);

    /// <summary>The readable pages with a current tag of :tags (all when null) that each of :contacts wrote (a revision by its account) or
    /// is mentioned on; <see cref="Evidence.InContext"/> when the page is in a space named like <paramref name="context"/> or carries a tag of
    /// that name. Newest first, at most 500 rows.</summary>
    // shortcut: scans the reader's tagged pages per call (EXISTS on PageRevision by author); a derived page–author table once wikis with
    // tens of thousands of tagged pages show it in the request budget.
    public Task<List<Evidence>> EvidenceAsync(UserAccount actor, bool aiScopeOnly, Guid[] contacts, Guid[]? tags, string context, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{Owners}}
            SELECT o.contact, pt."TagId", p."Id", COALESCE(p."PublishedTitle", p."WorkingTitle"), p."SpaceName",
              :context <> '' AND ({{Fold("p.\"SpaceName\"")}} LIKE '%' || {{Fold(":context")}} || '%'
                OR EXISTS (SELECT 1 FROM "PageTag" c JOIN "Tag" ct ON ct."Id" = c."TagId" WHERE c."PageId" = p."Id" AND c."ActiveTo" IS NULL
                  AND {{Fold("ct.\"Name\"")}} = {{Fold(":context")}}))
            FROM accessible p
            JOIN "PageTag" pt ON pt."PageId" = p."Id" AND pt."ActiveTo" IS NULL AND (:alltags OR pt."TagId" = ANY(:tags))
            JOIN owner o ON EXISTS (SELECT 1 FROM "PageRevision" r WHERE r."PageId" = p."Id" AND r."AuthorId" = o.account)
              OR EXISTS (SELECT 1 FROM "PageObjectMention" m WHERE m."SourcePageId" = p."Id" AND m."ObjectId" = o.contact)
            ORDER BY GREATEST(p."PublishedAt", p."WorkingAt") DESC
            LIMIT 500
            """, new Dictionary<string, object>
            {
                ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["contacts"] = contacts, ["tags"] = tags ?? [],
                ["alltags"] = tags is null, ["context"] = context
            }, row => new Evidence(row.GetGuid(0), row.GetGuid(1), row.GetGuid(2), row.GetString(3), row.GetString(4), row.GetBoolean(5)), ct);

    /// <summary>Visible topics by text: the exact folded name or alias first, then a prefix, a part, a similar spelling (trigram ≥ 0.4).
    /// An empty text gives the topics most people know.</summary>
    public Task<List<TopicRef>> SearchAsync(UserAccount actor, bool aiScopeOnly, string query, Guid? except, int limit, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}, {{Categories}}, names AS (
              SELECT t."Id", t."Name", t."Name" AS matched FROM "Tag" t WHERE t."MergedIntoId" IS NULL
              UNION ALL SELECT t."Id", t."Name", a."Name" FROM "TagAlias" a JOIN "Tag" t ON t."Id" = a."TagId" WHERE t."MergedIntoId" IS NULL
            ), folded AS (
              SELECT n."Id", n."Name", n.matched, {{Fold("n.matched")}} AS f, {{Fold(":query")}} AS q FROM names n
              WHERE n."Id" IN (SELECT "TagId" FROM visible) AND n."Id" <> :except
            ), ranked AS (
              SELECT "Id", "Name", matched, CASE WHEN q = '' THEN 4 WHEN f = q THEN 0 WHEN f LIKE q || '%' THEN 1 WHEN position(q IN f) > 0 THEN 2
                WHEN length(q) >= 3 AND similarity(f, q) >= 0.4 THEN 3 END AS rank, similarity(f, q) AS near FROM folded
            ), best AS (
              SELECT DISTINCT ON ("Id") "Id", "Name", matched, rank, near FROM ranked WHERE rank IS NOT NULL ORDER BY "Id", rank, near DESC
            )
            SELECT b."Id", b."Name", COALESCE(p.n, 0)::int, CASE WHEN b.matched <> b."Name" THEN b.matched ELSE '' END, c.category
            FROM best b LEFT JOIN people p ON p."TagId" = b."Id" LEFT JOIN categories c ON c.tag = b."Id"
            ORDER BY b.rank, COALESCE(p.n, 0) DESC, b.near DESC, lower(b."Name")
            LIMIT :limit
            """, new Dictionary<string, object>
            {
                ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["query"] = query, ["except"] = except ?? Guid.Empty, ["limit"] = limit
            }, row => new TopicRef(row.GetGuid(0), row.GetString(1), row.GetInt32(2), row.GetString(3) is { Length: > 0 } matched ? matched : null,
                row.IsDBNull(4) ? null : row.GetGuid(4)), ct);

    /// <summary>Whether the reader may know of the tag (<see cref="VisibleTags"/>); a merge or a link of a tag nobody showed them is a 404.</summary>
    public async Task<bool> VisibleAsync(UserAccount actor, bool aiScopeOnly, Guid tagId, CancellationToken ct)
        => (await session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}
            SELECT EXISTS (SELECT 1 FROM visible v JOIN "Tag" t ON t."Id" = v."TagId" WHERE v."TagId" = :tag AND t."MergedIntoId" IS NULL)
            """, new Dictionary<string, object> { ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["tag"] = tagId },
            row => row.GetBoolean(0), ct)).Single();

    /// <summary>The topic with its aliases, the broader, narrower (one level) and related topics, each with how many people know it.</summary>
    public async Task<TopicView?> TopicAsync(UserAccount actor, bool aiScopeOnly, Guid tagId, CancellationToken ct)
    {
        // The linked topics the reader may know of only (VisibleTags): a tag of pages the reader cannot read names nothing.
        var rows = await session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}, {{Categories}}
            SELECT 'topic', t."Id", t."Name", 0 FROM "Tag" t WHERE t."Id" = :tag AND t."MergedIntoId" IS NULL
            UNION ALL SELECT CASE WHEN t."CategoryId" IS NULL THEN 'inherited' ELSE 'category' END, c.category, '', 0
              FROM categories c JOIN "Tag" t ON t."Id" = c.tag WHERE c.tag = :tag
            UNION ALL SELECT 'alias', a."TagId", a."Name", 0 FROM "TagAlias" a WHERE a."TagId" = :tag
            UNION ALL SELECT 'parent', t."Id", t."Name", COALESCE(p.n, 0)::int FROM "TagRelation" r JOIN "Tag" t ON t."Id" = r."ParentId" LEFT JOIN people p ON p."TagId" = t."Id"
              WHERE r."TagId" = :tag AND r."Kind" = 'part_of' AND t."Id" IN (SELECT "TagId" FROM visible)
            UNION ALL SELECT 'child', t."Id", t."Name", COALESCE(p.n, 0)::int FROM "TagRelation" r JOIN "Tag" t ON t."Id" = r."TagId" LEFT JOIN people p ON p."TagId" = t."Id"
              WHERE r."ParentId" = :tag AND r."Kind" = 'part_of' AND t."Id" IN (SELECT "TagId" FROM visible)
            UNION ALL SELECT 'related', t."Id", t."Name", COALESCE(p.n, 0)::int FROM "TagRelation" r
              JOIN "Tag" t ON t."Id" = CASE WHEN r."TagId" = :tag THEN r."ParentId" ELSE r."TagId" END LEFT JOIN people p ON p."TagId" = t."Id"
              WHERE r."Kind" = 'related' AND (r."TagId" = :tag OR r."ParentId" = :tag) AND t."Id" IN (SELECT "TagId" FROM visible)
            """, new Dictionary<string, object> { ["tag"] = tagId, ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly }, row => (Kind: row.GetString(0), Id: row.GetGuid(1), Name: row.GetString(2), People: row.GetInt32(3)), ct);
        if (rows.FirstOrDefault(x => x.Kind == "topic") is not { Name: not null } topic)
        {
            return null;
        }
        TopicRef[] Of(string kind) => rows.Where(x => x.Kind == kind).OrderBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).Select(x => new TopicRef(x.Id, x.Name, x.People)).ToArray();
        var category = rows.FirstOrDefault(x => x.Kind is "category" or "inherited");
        return new TopicView(topic.Id, topic.Name, rows.Where(x => x.Kind == "alias").Select(x => x.Name).Order(StringComparer.CurrentCultureIgnoreCase).ToArray(),
            Of("parent"), Of("child"), Of("related"), category.Kind is null ? null : category.Id, category.Kind == "inherited");
    }

    /// <summary>The rater's record of a person in a topic (in <paramref name="context"/>, a product, or in general) replaced, or removed
    /// (<paramref name="remove"/>). A level may be null (recorded without one). An unchanged record is not written, so its date stays
    /// (plan §2.2). Returns whether anything changed.</summary>
    public async Task<bool> SaveAsync(Guid contactId, Guid tagId, Guid? context, Guid raterId, int? level, string visibility, string? note, bool remove, CancellationToken ct)
    {
        if (remove)
        {
            var ratings = session.Query<Domain.SkillRating>().Where(r => r.ContactId == contactId && r.TagId == tagId && r.RaterId == raterId);
            return await (context is { } product ? ratings.Where(r => r.ContextTagId == product) : ratings.Where(r => r.ContextTagId == null))
                .DeleteAsync(ct) > 0;
        }
        return await session.CreateSQLQuery("""
            INSERT INTO "SkillRating"("Id","ContactId","TagId","RaterId","Level","Visibility","Note","UpdatedAt","ContextTagId")
            VALUES (:id, :contact, :tag, :rater, :level, :visibility, :note, :now, :context)
            ON CONFLICT ON CONSTRAINT "UX_SkillRating" DO UPDATE SET "Level" = EXCLUDED."Level", "Visibility" = EXCLUDED."Visibility",
              "Note" = EXCLUDED."Note", "UpdatedAt" = EXCLUDED."UpdatedAt"
            WHERE ("SkillRating"."Level", "SkillRating"."Visibility", "SkillRating"."Note") IS DISTINCT FROM (EXCLUDED."Level", EXCLUDED."Visibility", EXCLUDED."Note")
            """).SetParameter("id", Guid.CreateVersion7()).SetParameter("contact", contactId).SetParameter("tag", tagId).SetParameter("rater", raterId)
            .SetParameter("level", level is { } value ? (short?)value : null, NHibernateUtil.Int16).SetParameter("visibility", visibility).SetParameter("note", note, NHibernateUtil.String)
            .SetParameter("now", DateTime.UtcNow, NHibernateUtil.UtcDateTime).SetParameter("context", context, NHibernateUtil.Guid).ExecuteUpdateAsync(ct) > 0;
    }

    /// <summary>
    /// Merges tag :from into :into: the tags merged into :from and its aliases follow, its name becomes an alias, its ratings move (one rater's
    /// two ratings of a person keep the higher level and the more private visibility: private &lt; shared &lt; signed, so a private one never
    /// turns shared), its broader and narrower links move, and its current page assignments close and open
    /// for :into where the page does not carry it yet (the history of :from stays).
    /// </summary>
    public async Task MergeAsync(Guid from, Guid into, Guid actor, CancellationToken ct)
    {
        // One transaction under the catalog lock (SkillsHandler): every step reads what the steps before it wrote.
        var now = DateTime.UtcNow;
        Guid Moved(Guid id) => id == from ? into : id;
        // The merged topic and those merged into it earlier go into the target; their aliases follow and the merged name becomes one.
        await session.Query<PageTags.Domain.Tag>().Where(t => t.Id == from || t.MergedIntoId == from)
            .UpdateBuilder().Set(t => t.MergedIntoId, (Guid?)into).UpdateAsync(ct);
        await session.Query<Domain.TagAlias>().Where(a => a.TagId == from).UpdateBuilder().Set(a => a.TagId, into).UpdateAsync(ct);
        var source = (await session.GetAsync<PageTags.Domain.Tag>(from, ct))!;
        await session.RefreshAsync(source, ct);
        if (!await session.Query<Domain.TagAlias>().AnyAsync(a => a.NormalizedName == source.NormalizedName, ct))
        {
            await session.SaveAsync(new Domain.TagAlias
            {
                Id = Guid.CreateVersion7(), TagId = into, Name = source.Name, NormalizedName = source.NormalizedName, CreatedAt = now, CreatedById = actor,
            }, ct);
        }
        // The topic and the product of a record both move; a record in itself as its product is the topic in general. Records that become
        // one fold: the higher level, the alphabetically least visibility (private < shared < signed: a private one never turns shared), a note.
        var moving = await session.Query<Domain.SkillRating>().Where(r => r.TagId == from || r.ContextTagId == from).ToListAsync(ct);
        foreach (var group in moving.GroupBy(r => (r.ContactId, Tag: Moved(r.TagId), r.RaterId,
            Context: r.ContextTagId is { } context && Moved(context) != Moved(r.TagId) ? Moved(context) : (Guid?)null)))
        {
            var level = group.Max(r => r.Level);
            var visibility = group.Select(r => r.Visibility).Min(StringComparer.Ordinal)!;
            var note = group.Select(r => r.Note).Where(n => n is not null).Max(StringComparer.Ordinal);
            await FoldAsync(session, new Domain.SkillRating
            {
                ContactId = group.Key.ContactId, TagId = group.Key.Tag, RaterId = group.Key.RaterId, ContextTagId = group.Key.Context, Level = level,
                Visibility = visibility, Note = note, UpdatedAt = group.Max(r => r.UpdatedAt),
            }, ct);
        }
        await session.FlushAsync(ct);
        await session.Query<Domain.SkillRating>().Where(r => r.TagId == from || r.ContextTagId == from).DeleteAsync(ct);
        // The target inherits the merged topic's category when it has none (Tag is mapped read-only: LINQ DML).
        await session.Query<PageTags.Domain.Tag>().Where(t => t.Id == into && t.CategoryId == null)
            .UpdateBuilder().Set(t => t.CategoryId, source.CategoryId).UpdateAsync(ct);
        // Its broader and narrower links move, without a link to itself or one the target already has.
        var links = await session.Query<Domain.TagRelation>().Where(r => r.TagId == from || r.ParentId == from).ToListAsync(ct);
        foreach (var link in links)
        {
            var moved = new Domain.TagRelation { TagId = Moved(link.TagId), ParentId = Moved(link.ParentId), Kind = link.Kind, CreatedAt = link.CreatedAt, CreatedById = link.CreatedById };
            if (moved.TagId != moved.ParentId && await session.GetAsync<Domain.TagRelation>(moved, ct) is null)
            {
                await session.SaveAsync(moved, ct);
            }
        }
        await session.FlushAsync(ct);
        await session.Query<Domain.TagRelation>().Where(r => r.TagId == from || r.ParentId == from).DeleteAsync(ct);
        // Its current page assignments close, and open for the target where the page does not carry it yet (the history of the merged one stays).
        foreach (var assigned in await session.Query<PageTags.Domain.PageTag>().Where(t => t.TagId == from && t.ActiveTo == null).ToListAsync(ct))
        {
            var closed = now > assigned.ActiveFrom.AddMilliseconds(1) ? now : assigned.ActiveFrom.AddMilliseconds(1);
            assigned.ActiveTo = closed;
            var page = assigned.PageId;
            if (await session.Query<PageTags.Domain.PageTag>().AnyAsync(t => t.PageId == page && t.TagId == into && t.ActiveTo == null, ct))
            {
                continue;
            }
            var previous = await session.Query<PageTags.Domain.PageTag>().Where(t => t.PageId == page && t.TagId == into).MaxAsync(t => t.ActiveTo, ct);
            await session.SaveAsync(new PageTags.Domain.PageTag
            {
                Id = Guid.NewGuid(), PageId = page, TagId = into, CreatedById = actor, CreatedAt = now,
                ActiveFrom = previous is { } boundary && boundary > closed ? boundary : closed,
            }, ct);
        }
        await session.FlushAsync(ct);
    }

    /// <summary>Whether <paramref name="parent"/> is <paramref name="tag"/> or lies under it (a link would make a cycle).</summary>
    public async Task<bool> WouldCycleAsync(Guid tag, Guid parent, CancellationToken ct)
        => (await session.ReadRowsAsync("""
            WITH RECURSIVE up AS (SELECT CAST(:parent AS uuid) AS id UNION SELECT r."ParentId" FROM "TagRelation" r JOIN up ON r."TagId" = up.id AND r."Kind" = 'part_of')
            SELECT EXISTS (SELECT 1 FROM up WHERE id = :tag)
            """, new Dictionary<string, object> { ["tag"] = tag, ["parent"] = parent }, row => row.GetBoolean(0), ct)).Single();

    /// <summary>The link of <paramref name="kind"/> set or removed; a related pair is one row, the smaller id first, so either order finds it.</summary>
    public async Task LinkAsync(Guid tag, Guid parent, string kind, bool remove, Guid actor, CancellationToken ct)
    {
        if (kind == "related" && tag.CompareTo(parent) > 0)
        {
            (tag, parent) = (parent, tag);
        }
        if (remove)
        {
            await session.Query<Domain.TagRelation>().Where(r => r.TagId == tag && r.ParentId == parent && r.Kind == kind).DeleteAsync(ct);
            return;
        }
        await session.CreateSQLQuery("""
                INSERT INTO "TagRelation"("TagId","ParentId","Kind","CreatedAt","CreatedById") VALUES (:tag, :parent, :kind, :now, :actor)
                ON CONFLICT ("TagId","ParentId") DO UPDATE SET "Kind" = EXCLUDED."Kind"
                """).SetParameter("now", DateTime.UtcNow, NHibernateUtil.UtcDateTime).SetParameter("actor", actor)
            .SetParameter("tag", tag).SetParameter("parent", parent).SetParameter("kind", kind).ExecuteUpdateAsync(ct);
    }

    /// <summary>The person–topic pairs the reader may see a rating of (at most 3000), in topics of readable pages of <paramref name="spaceId"/> when given.</summary>
    public Task<List<(Guid ContactId, Guid TagId)>> GraphPairsAsync(UserAccount actor, bool aiScopeOnly, Guid? spaceId, Guid? contactId, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}
            SELECT DISTINCT r."ContactId", r."TagId" FROM "SkillRating" r JOIN "Tag" t ON t."Id" = r."TagId" AND t."MergedIntoId" IS NULL
            WHERE (r."Visibility" <> 'private' OR r."RaterId" = :actor) AND (NOT :forcontact OR r."ContactId" = :contact)
              AND (NOT :inspace OR EXISTS (SELECT 1 FROM "PageTag" pt JOIN accessible p ON p."Id" = pt."PageId"
                WHERE pt."TagId" = r."TagId" AND pt."ActiveTo" IS NULL AND p."SpaceId" = :space))
            LIMIT 3000
            """, new Dictionary<string, object>
            {
                ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["inspace"] = spaceId is not null, ["space"] = spaceId ?? Guid.Empty,
                ["forcontact"] = contactId is not null, ["contact"] = contactId ?? Guid.Empty
            }, row => (row.GetGuid(0), row.GetGuid(1)), ct);

    /// <summary>The links among :tags: part_of (narrower → broader) and related.</summary>
    public async Task<List<(Guid TagId, Guid ParentId, string Kind)>> RelationsAmongAsync(Guid[] tags, CancellationToken ct)
    {
        var rows = await session.QueryOver<Domain.TagRelation>().Where(new UuidIn(nameof(Domain.TagRelation.TagId), tags))
            .And(new UuidIn(nameof(Domain.TagRelation.ParentId), tags)).Select(r => r.TagId, r => r.ParentId, r => r.Kind).ListAsync<object[]>(ct);
        return rows.Select(row => ((Guid)row[0], (Guid)row[1], (string)row[2])).ToList();
    }

    /// <summary>A merged contact's ratings go to the contact it went into (MergeContactsHandler); one rater's two keep the higher level and the more private visibility (as <see cref="MergeAsync"/>).</summary>
    public static async Task MoveContactAsync(ISession session, Guid from, Guid into, CancellationToken ct)
    {
        foreach (var rating in await session.Query<Domain.SkillRating>().Where(r => r.ContactId == from).ToListAsync(ct))
        {
            await FoldAsync(session, new Domain.SkillRating
            {
                ContactId = into, TagId = rating.TagId, RaterId = rating.RaterId, ContextTagId = rating.ContextTagId, Level = rating.Level,
                Visibility = rating.Visibility, Note = rating.Note, UpdatedAt = rating.UpdatedAt,
            }, ct);
        }
        await session.FlushAsync(ct);
        await session.Query<Domain.SkillRating>().Where(r => r.ContactId == from).DeleteAsync(ct);
    }

    /// <summary>A moved rating into its new key (contact, topic, rater, product): saved when the key is free, else folded into the one there,
    /// as the SQL merge's ON CONFLICT did: the higher level, the target's note first, the alphabetically least visibility (private &lt;
    /// shared &lt; signed, so a private one never turns shared); the target keeps its time.</summary>
    private static async Task FoldAsync(ISession session, Domain.SkillRating moved, CancellationToken ct)
    {
        var existing = await session.Query<Domain.SkillRating>()
            .Where(r => r.ContactId == moved.ContactId && r.TagId == moved.TagId && r.RaterId == moved.RaterId
                && (moved.ContextTagId == null ? r.ContextTagId == null : r.ContextTagId == moved.ContextTagId))
            .SingleOrDefaultAsync(ct);
        if (existing is null)
        {
            moved.Id = Guid.NewGuid();
            await session.SaveAsync(moved, ct);
            await session.FlushAsync(ct);
            return;
        }
        existing.Level = existing.Level is { } kept && moved.Level is { } added ? Math.Max(kept, added) : existing.Level ?? moved.Level;
        existing.Note ??= moved.Note;
        existing.Visibility = string.CompareOrdinal(existing.Visibility, moved.Visibility) <= 0 ? existing.Visibility : moved.Visibility;
    }

    /// <summary>The account's own live contact (its directoryId), null without one.</summary>
    public async Task<Guid?> OwnContactAsync(Guid account, CancellationToken ct)
        => (await session.ReadRowsAsync("""
            SELECT c."Id" FROM "ContentResource" c WHERE c."TypeId" = 'atlas.contact' AND c."TrashedAt" IS NULL AND c."Scope" <> 'private'
              AND lower(c."Data"->>'directoryId') = CAST(:account AS text) ORDER BY c."Id" LIMIT 1
            """, new Dictionary<string, object> { ["account"] = account }, row => (Guid?)row.GetGuid(0), ct)).SingleOrDefault();

    /// <summary>Whether the contact is the account's own contact (<see cref="OwnContactAsync"/>).</summary>
    public async Task<bool> IsOwnAsync(Guid account, Guid contact, CancellationToken ct) => await OwnContactAsync(account, ct) == contact;

    /// <summary>Removes a topic from a person for everyone (the person or a wiki admin, SkillsHandler): every rating others may count and
    /// the remover's own. Others' private ones stay theirs: nobody else sees them.</summary>
    public Task RemoveTopicAsync(Guid contactId, Guid tagId, Guid actor, CancellationToken ct)
        => session.Query<Domain.SkillRating>().Where(r => r.ContactId == contactId && r.TagId == tagId && (r.Visibility != "private" || r.RaterId == actor))
            .DeleteAsync(ct);

    /// <summary>Whether the tag is on a page (now) the reader may not edit, or (MCP) one of a space out of AI: a merge would retag it.</summary>
    public async Task<bool> TaggedBeyondAsync(UserAccount actor, bool aiScopeOnly, Guid tagId, CancellationToken ct)
        => (await session.ReadRowsAsync($$"""
            SELECT EXISTS (SELECT 1 FROM "PageTag" pt JOIN "Page" p ON p."Id" = pt."PageId" WHERE pt."TagId" = :tag AND pt."ActiveTo" IS NULL
              AND (:ai AND NOT {{AccessSql.SpaceInAi("p.\"SpaceId\"")}}
                OR NOT EXISTS (SELECT 1 FROM "EffectivePageAccess" e WHERE e."PageId" = pt."PageId" AND e."UserId" = :actor AND e."Role" >= 2)))
            """, new Dictionary<string, object> { ["tag"] = tagId, ["actor"] = actor.Id, ["ai"] = aiScopeOnly }, row => row.GetBoolean(0), ct)).Single();

    /// <summary>Whether the reader is a wiki admin (locally or by a verified Hub group): an admin sees every shared rating with its rater.</summary>
    public async Task<bool> IsWikiAdminAsync(UserAccount actor, CancellationToken ct)
        => (await session.ReadRowsAsync($"WITH {AccessSql.ActorCte} SELECT COALESCE((SELECT \"IsWikiAdmin\" FROM actor), false)",
            new Dictionary<string, object> { ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp }, row => row.GetBoolean(0), ct)).Single();

    /// <summary>The categories in their order (plan §2.1).</summary>
    public Task<List<TopicCategoryView>> CategoriesAsync(CancellationToken ct)
        => session.Query<Domain.TopicCategory>().OrderBy(c => c.Order).ThenBy(c => c.Name).ThenBy(c => c.Id)
            .Select(c => new TopicCategoryView(c.Id, c.Name, c.Tone, c.Icon, c.Order)).ToListAsync(ct);

    /// <summary>A category added (<paramref name="id"/> new) or changed; the order null puts a new one last and keeps a changed one's.</summary>
    public async Task SaveCategoryAsync(Guid id, string name, string tone, string? icon, int? order, Guid actor, CancellationToken ct)
    {
        // A new id is the caller's fresh one (TopicCategories), so only a change meets an existing row.
        if (await session.GetAsync<Domain.TopicCategory>(id, ct) is { } category)
        {
            (category.Name, category.Tone, category.Icon, category.Order) = (name, tone, icon, order ?? category.Order);
        }
        else
        {
            var last = await session.QueryOver<Domain.TopicCategory>().Select(NHibernate.Criterion.Projections.Max<Domain.TopicCategory>(c => c.Order))
                .SingleOrDefaultAsync<int?>(ct);
            await session.SaveAsync(new Domain.TopicCategory
            {
                Id = id, Name = name, Tone = tone, Icon = icon, Order = order ?? (last ?? 0) + 1, CreatedAt = DateTime.UtcNow, CreatedById = actor,
            }, ct);
        }
        await session.FlushAsync(ct);
    }

    /// <summary>A category removed: its topics are „Nezařazeno“ or inherit again (ON DELETE SET NULL). False when there was none.</summary>
    public async Task<bool> DeleteCategoryAsync(Guid id, CancellationToken ct)
        => await session.Query<Domain.TopicCategory>().Where(c => c.Id == id).DeleteAsync(ct) > 0;

    /// <summary>The topic's own category set (null: none of its own, it inherits or is „Nezařazeno“).</summary>
    public Task CategorizeAsync(Guid tagId, Guid? categoryId, CancellationToken ct)
        => session.Query<PageTags.Domain.Tag>().Where(t => t.Id == tagId).UpdateBuilder().Set(t => t.CategoryId, categoryId).UpdateAsync(ct);

    /// <summary>A visible live topic's name or alias that may be named in a query (SkillsHandler.Understand checks the words): its fold
    /// contains one of <paramref name="stems"/>, or a name with #, + or a dot whose fold is in the query's <paramref name="key"/>.
    /// <see cref="Candidate.Context"/>: used as a product (a context of a record or of the product category).</summary>
    public sealed record Candidate(Guid Id, string Name, string Matched, Guid? CategoryId, bool Context);

    public Task<List<Candidate>> NamedTopicsAsync(UserAccount actor, bool aiScopeOnly, string[] stems, string key, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}, {{Categories}}, names AS (
              SELECT t."Id", t."Name", t."Name" AS matched FROM "Tag" t WHERE t."MergedIntoId" IS NULL
              UNION ALL SELECT t."Id", t."Name", a."Name" FROM "TagAlias" a JOIN "Tag" t ON t."Id" = a."TagId" WHERE t."MergedIntoId" IS NULL
            )
            SELECT n."Id", n."Name", n.matched, c.category,
              c.category IS NOT DISTINCT FROM :products OR EXISTS (SELECT 1 FROM "SkillRating" r WHERE r."ContextTagId" = n."Id"
                AND (r."Visibility" <> 'private' OR r."RaterId" = :actor))
            FROM names n LEFT JOIN categories c ON c.tag = n."Id"
            WHERE n."Id" IN (SELECT "TagId" FROM visible)
              AND ({{Fold("n.matched")}} LIKE ANY(:stems) OR {{Fold("n.matched")}} = :key
                OR n.matched ~ '[#+.]' AND length({{Fold("n.matched")}}) >= 2 AND position({{Fold("n.matched")}} IN :key) > 0)
            ORDER BY length(n.matched), n."Id"
            LIMIT 400
            """, new Dictionary<string, object>
            {
                ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["stems"] = stems.Select(x => "%" + x + "%").ToArray(), ["key"] = key,
                ["products"] = TopicCategories.Products
            }, row => new Candidate(row.GetGuid(0), row.GetString(1), row.GetString(2), row.IsDBNull(3) ? null : row.GetGuid(3), row.GetBoolean(4)), ct);

    /// <summary>The contacts with a record in :tags (as topic or, <paramref name="contexts"/>, as product; every record when null) the reader
    /// may see: not private, or the reader's own. At most 5000 (a directory of that many people with knowledge is beyond 5.3's aim).</summary>
    public async Task<List<Guid>> RecordedAsync(UserAccount actor, Guid[]? tags, bool contexts, CancellationToken ct)
    {
        var ratings = session.Query<Domain.SkillRating>().Where(r => r.Visibility != "private" || r.RaterId == actor.Id);
        if (tags is not null)
        {
            ratings = contexts
                ? ratings.Where(r => Uuids.In(r.TagId, tags) || r.ContextTagId != null && Uuids.In(r.ContextTagId.Value, tags))
                : ratings.Where(r => Uuids.In(r.TagId, tags));
        }
        return await ratings.Select(r => r.ContactId).Distinct().Take(5000).ToListAsync(ct);
    }

    /// <summary>Live wiki contacts whose name, function or organization has a word starting with each of <paramref name="words"/> (folded),
    /// at most 50; the caller keeps the ones the reader may read (ContactDirectory.LiveAsync).</summary>
    public Task<List<Guid>> ContactsByNameAsync(string[] words, CancellationToken ct)
        => session.ReadRowsAsync("""
            SELECT c."Id" FROM "ContentResource" c
            WHERE c."TypeId" = 'atlas.contact' AND c."TrashedAt" IS NULL AND c."Scope" <> 'private'
              AND (SELECT bool_and(' ' || regexp_replace(lower(public.unaccent(concat_ws(' ', c."Data"->>'name', c."Data"->>'title', c."Data"->>'organization'))), '[^a-z0-9]+', ' ', 'g')
                LIKE '% ' || w || '%') FROM unnest(CAST(:words AS text[])) w)
            ORDER BY c."Data"->>'name', c."Id" LIMIT 50
            """, new Dictionary<string, object> { ["words"] = words }, row => row.GetGuid(0), ct);

    /// <summary>The precomputed neighbours of :tags in the generation (TopicNeighbor) from <paramref name="from"/> on, both directions.</summary>
    public Task<List<(Guid TagId, Guid NeighborId, double Similarity)>> NeighborsAsync(Guid generation, Guid[] tags, double from, CancellationToken ct)
        => session.ReadRowsAsync("""
            SELECT n."TagId", n."NeighborTagId", n."Similarity"::float8 FROM "TopicNeighbor" n
            WHERE n."GenerationId" = :generation AND n."TagId" = ANY(:tags) AND n."Similarity" >= :from
            UNION SELECT n."NeighborTagId", n."TagId", n."Similarity"::float8 FROM "TopicNeighbor" n
            WHERE n."GenerationId" = :generation AND n."NeighborTagId" = ANY(:tags) AND n."Similarity" >= :from
            """, new Dictionary<string, object> { ["generation"] = generation, ["tags"] = tags, ["from"] = from },
            row => (row.GetGuid(0), row.GetGuid(1), row.GetDouble(2)), ct);

    /// <summary>The visible topics nearest to a query vector of the generation, from <paramref name="from"/> on (a topic by meaning, plan §3).</summary>
    public Task<List<(Guid TagId, double Similarity)>> NearestAsync(UserAccount actor, bool aiScopeOnly, Guid generation, float[] vector, double from, int limit, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}
            SELECT e."TagId", 1 - (e."Vector" <=> CAST(:vector AS vector)) FROM "TopicEmbedding" e JOIN "Tag" t ON t."Id" = e."TagId" AND t."MergedIntoId" IS NULL
            WHERE e."GenerationId" = :generation AND e."TagId" IN (SELECT "TagId" FROM visible) AND 1 - (e."Vector" <=> CAST(:vector AS vector)) >= :from
            ORDER BY e."Vector" <=> CAST(:vector AS vector) LIMIT :limit
            """, new Dictionary<string, object>
            {
                ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["generation"] = generation,
                ["vector"] = Atlas.Server.Features.AiIndex.Domain.VectorText.Format(vector), ["from"] = from, ["limit"] = limit
            }, row => (row.GetGuid(0), row.GetDouble(1)), ct);

    /// <summary>Visible topics by id with their category and how many people know them (names of neighbours, of a context).</summary>
    public Task<List<TopicRef>> TopicRefsAsync(UserAccount actor, bool aiScopeOnly, Guid[] tags, CancellationToken ct)
        => session.ReadRowsAsync($$"""
            {{PageTagStore.AccessiblePages}}, {{VisibleTags}}, {{Categories}}
            SELECT t."Id", t."Name", COALESCE(p.n, 0)::int, c.category FROM "Tag" t LEFT JOIN people p ON p."TagId" = t."Id" LEFT JOIN categories c ON c.tag = t."Id"
            WHERE t."Id" = ANY(:tags) AND t."MergedIntoId" IS NULL AND t."Id" IN (SELECT "TagId" FROM visible)
            """, new Dictionary<string, object> { ["actor"] = actor.Id, ["stamp"] = actor.SecurityStamp, ["ai"] = aiScopeOnly, ["tags"] = tags },
            row => new TopicRef(row.GetGuid(0), row.GetString(1), row.GetInt32(2), null, row.IsDBNull(3) ? null : row.GetGuid(3)), ct);

    /// <summary>The index generation queries use (its topic vectors and neighbours), null before one is active.</summary>
    public async Task<Guid?> ActiveGenerationAsync(CancellationToken ct)
        => (await session.ReadRowsAsync("""SELECT "Id" FROM "IndexGeneration" WHERE "State" = 'Active'""", new Dictionary<string, object>(), row => row.GetGuid(0), ct))
            .Cast<Guid?>().FirstOrDefault();

    /// <summary>Whether the topic is a product: the context of a record, or in the product category (plan §2.4).</summary>
    public async Task<bool> UsedAsContextAsync(UserAccount actor, Guid tagId, CancellationToken ct)
        => (await session.ReadRowsAsync($$"""
            WITH {{Categories}}
            SELECT EXISTS (SELECT 1 FROM "SkillRating" WHERE "ContextTagId" = :tag AND ("Visibility" <> 'private' OR "RaterId" = :actor))
              OR EXISTS (SELECT 1 FROM categories WHERE tag = :tag AND category = :products)
            """, new Dictionary<string, object> { ["tag"] = tagId, ["products"] = TopicCategories.Products, ["actor"] = actor.Id }, row => row.GetBoolean(0), ct)).Single();

    private static int? Int(DbDataReader row, int column) => row.IsDBNull(column) ? null : Convert.ToInt32(row.GetValue(column));

    private static string? Text(DbDataReader row, int column) => row.IsDBNull(column) ? null : row.GetString(column);
}
