using Atlas.Server.Features.PageTags;
using Atlas.Server.Features.Skills;
using Atlas.Server.Features.Skills.Commands;
using Atlas.Server.Features.Skills.Queries;
using Atlas.Server.Features.PageTags.Queries;
using Atlas.Server.Platform.Resources;
using Atlas.Server.Tests.Relations;
using Xunit;

namespace Atlas.Server.Tests.Skills;

/// <summary>
/// Everything one merge of a topic into another leaves behind, row by row: the topic merged into it earlier follows, the name becomes an
/// alias, the ratings move and fold (higher level, more private visibility, a kept note), a product context follows and the topic in
/// itself becomes general, the category is inherited, the links move without self links or duplicates, and current page tags close and
/// open (a page that already carries the target only closes). Written over the SQL merge (persistence batch 10) and kept for its
/// conversion to entities and LINQ DML.
/// </summary>
public sealed class MergeTopicsResultTests
{
    /// <summary>A merged contact's ratings go to the contact it went into: one rater's two of a topic fold (higher level, the alphabetically
    /// least visibility, the target's note first), the others move, and the merged contact keeps none.</summary>
    [PostgreSqlFact]
    public async Task A_contact_merge_moves_and_folds_its_ratings_as_the_sql_did()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        var (target, source) = (await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Cílová {own}", $"cilova-{own}@example.test"),
            await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Zdrojová {own}", $"zdrojova-{own}@example.test"));
        await f.As<ContactSkills>(f.Writer, new RateSkill(target, new RateSkillRequest($"Společné {own}", 2, "signed")));
        await f.As<ContactSkills>(f.Writer, new RateSkill(source, new RateSkillRequest($"Společné {own}", 4, "shared", "poznámka")));
        await f.As<ContactSkills>(f.Reader, new RateSkill(source, new RateSkillRequest($"Jen zdroj {own}", 3, "private")));

        await f.As<Atlas.Server.Features.Contacts.Contracts.MergedContacts>(f.Writer, new Atlas.Server.Features.Contacts.Commands.MergeContacts(source, target));

        using var session = f.Host.OpenSession();
        var rows = (await session.CreateSQLQuery("""
                SELECT CASE r."ContactId" WHEN :target THEN 'target' ELSE 'source' END || ' ' || CASE r."RaterId" WHEN :writer THEN 'writer' ELSE 'reader' END
                  || ' ' || t."Name" || ' ' || COALESCE(CAST(r."Level" AS text), '-') || ' ' || r."Visibility" || ' ' || COALESCE(r."Note", '-')
                FROM "SkillRating" r JOIN "Tag" t ON t."Id" = r."TagId" WHERE r."ContactId" IN (:target, :source)
                """).SetParameter("target", target).SetParameter("source", source).SetParameter("writer", f.Writer.Id).ListAsync<string>())
            .Select(row => row.Replace(" " + own, "")).Order(StringComparer.Ordinal);
        Assert.Equal(["target reader Jen zdroj 3 private -", "target writer Společné 4 shared poznámka"], rows);
    }

    [PostgreSqlFact]
    public async Task A_merge_moves_folds_and_closes_exactly_what_the_sql_merge_did()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        string Name(string topic) => $"{topic} {own}";
        var person = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, Name("Pavel"), $"pavel-{own}@example.test");
        async Task<Guid> Rate(UserAccount rater, string topic, int level, string visibility, string? note = null, string? context = null)
            => (await f.As<ContactSkills>(rater, new RateSkill(person, new RateSkillRequest(Name(topic), level, visibility, note, Context: context is null ? null : Name(context)))))
                .Skills.Concat((await f.As<ContactSkills>(rater, new GetContactSkills(person))).Skills).First(s => s.Name == Name(topic)).TagId;

        var a = await Rate(f.Writer, "Zdroj", 3, "shared", "poznámka zdroje");
        var b = await Rate(f.Writer, "Cíl", 2, "signed");
        await Rate(f.Writer, "Téma", 4, "signed", context: "Zdroj");
        await Rate(f.Reader, "Zdroj", 5, "private");
        await Rate(f.Manager, "Cíl", 1, "shared", context: "Zdroj");
        var older = await Rate(f.Writer, "Starý", 1, "shared");
        var (up, down, near) = (await Rate(f.Writer, "Nadřazené", 1, "signed"), await Rate(f.Writer, "Podřazené", 1, "signed"), await Rate(f.Writer, "Příbuzné", 1, "signed"));
        await f.As<TopicView>(f.Writer, new MergeTopics(older, a));
        var technology = (await f.As<IReadOnlyList<TopicCategoryView>>(f.Reader, new GetTopicCategories())).Single(c => c.Name == "Technologie").Id;
        await f.As<TopicView>(f.Reader, new CategorizeTopic(a, technology));
        await f.As<TopicView>(f.Writer, new LinkTopics(a, up));
        await f.As<TopicView>(f.Writer, new LinkTopics(down, a));
        await f.As<TopicView>(f.Writer, new LinkTopics(a, near, Kind: "related"));
        await f.As<TopicView>(f.Writer, new LinkTopics(b, up));
        await f.As<TopicView>(f.Writer, new LinkTopics(a, b));
        var first = await f.PageAsync(Name("První"));
        var second = await f.PageAsync(Name("Druhá"));
        await f.As<PageTagState>(f.Writer, new SetPageTags(first.Id, new SetPageTagsRequest([Name("Zdroj")], [])));
        await f.As<PageTagState>(f.Writer, new SetPageTags(second.Id, new SetPageTagsRequest([Name("Zdroj"), Name("Cíl")], [])));

        await f.As<TopicView>(f.Writer, new MergeTopics(a, b));

        var raters = new Dictionary<Guid, string> { [f.Writer.Id] = "writer", [f.Reader.Id] = "reader", [f.Manager.Id] = "manager" };
        using var session = f.Host.OpenSession();
        async Task<string> Lines(string sql)
        {
            var query = session.CreateSQLQuery(sql);
            foreach (var (name, value) in new (string, object)[] { ("own", "% " + own), ("person", person), ("first", first.Id), ("second", second.Id) })
            {
                if (sql.Contains(":" + name, StringComparison.Ordinal))
                {
                    query.SetParameter(name, value);
                }
            }
            return string.Join("\n", (await query.ListAsync<string>()).Order(StringComparer.Ordinal));
        }
        var tags = await Lines("""
            SELECT t."Name" || ' -> ' || COALESCE(m."Name", '-') || ' | ' || COALESCE(c."Name", '-')
            FROM "Tag" t LEFT JOIN "Tag" m ON m."Id" = t."MergedIntoId" LEFT JOIN "TopicCategory" c ON c."Id" = t."CategoryId" WHERE t."Name" LIKE :own
            """);
        var aliases = await Lines("""SELECT t."Name" || ' < ' || a."Name" FROM "TagAlias" a JOIN "Tag" t ON t."Id" = a."TagId" WHERE t."Name" LIKE :own""");
        var ratings = await Lines("""
            SELECT CAST(r."RaterId" AS text) || ' ' || t."Name" || ' @ ' || COALESCE(x."Name", '-') || ' ' || COALESCE(CAST(r."Level" AS text), '-') || ' '
              || r."Visibility" || ' ' || COALESCE(r."Note", '-')
            FROM "SkillRating" r JOIN "Tag" t ON t."Id" = r."TagId" LEFT JOIN "Tag" x ON x."Id" = r."ContextTagId" WHERE r."ContactId" = :person
            """);
        foreach (var (id, label) in raters)
        {
            ratings = ratings.Replace(id.ToString(), label);
        }
        ratings = string.Join("\n", ratings.Split('\n').Order(StringComparer.Ordinal));
        var links = await Lines("""
            SELECT t."Name" || ' ' || r."Kind" || ' ' || p."Name" FROM "TagRelation" r JOIN "Tag" t ON t."Id" = r."TagId" JOIN "Tag" p ON p."Id" = r."ParentId"
            WHERE t."Name" LIKE :own OR p."Name" LIKE :own
            """);
        var pages = await Lines("""
            SELECT CASE pt."PageId" WHEN :first THEN 'first' ELSE 'second' END || ' ' || t."Name" || ' ' || CASE WHEN pt."ActiveTo" IS NULL THEN 'current' ELSE 'closed' END
              || CASE WHEN pt."ActiveTo" IS NOT NULL AND pt."ActiveTo" <= pt."ActiveFrom" THEN ' EMPTY' ELSE '' END
              || CASE WHEN pt."ActiveTo" IS NULL AND EXISTS (SELECT 1 FROM "PageTag" o WHERE o."PageId" = pt."PageId" AND o."TagId" = pt."TagId" AND o."ActiveTo" > pt."ActiveFrom") THEN ' OVERLAP' ELSE '' END
            FROM "PageTag" pt JOIN "Tag" t ON t."Id" = pt."TagId" WHERE pt."PageId" IN (:first, :second)
            """);

        Assert.Equal("""
            Cíl -> - | Technologie
            Nadřazené -> - | -
            Podřazené -> - | -
            Příbuzné -> - | -
            Starý -> Cíl | -
            Téma -> - | -
            Zdroj -> Cíl | Technologie

            Cíl < Starý
            Cíl < Zdroj

            manager Cíl @ - 1 shared -
            reader Cíl @ - 5 private -
            writer Cíl @ - 3 shared poznámka zdroje
            writer Nadřazené @ - 1 signed -
            writer Podřazené @ - 1 signed -
            writer Příbuzné @ - 1 signed -
            writer Téma @ Cíl 4 signed -

            Cíl part_of Nadřazené
            Cíl related Příbuzné
            Podřazené part_of Cíl

            first Cíl current
            first Zdroj closed
            second Cíl current
            second Zdroj closed
            """.ReplaceLineEndings("\n"), string.Join("\n\n", tags, aliases, ratings, links, pages).Replace(" " + own, ""));
    }
}
