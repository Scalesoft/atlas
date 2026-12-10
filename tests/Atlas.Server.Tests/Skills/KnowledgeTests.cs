using Atlas.Server.Features.Skills;
using Atlas.Server.Features.Skills.Commands;
using Atlas.Server.Features.Skills.Queries;
using Atlas.Server.Platform.Resources;
using Atlas.Server.Tests.Platform;
using Atlas.Server.Tests.Relations;
using Xunit;

namespace Atlas.Server.Tests.Skills;

/// <summary>Znalosti 5.3 (docs/atlas-5.3-plan.md §2–§4): records without a level, knowledge in a product, the batch save, categories and
/// finding people with the exact ones above the related ones.</summary>
public sealed class KnowledgeTests
{
    [Trait("Category", "Smoke")]
    [PostgreSqlFact]
    public async Task A_batch_records_topics_without_a_level_and_in_a_product_and_an_unchanged_row_keeps_its_date()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        var person = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Tomáš {own}", $"tomas-{own}@example.test");
        var topic = $"Souhlasy {own}";
        var portal = $"Portál {own}";

        var saved = await f.As<ContactSkills>(f.Writer, new SaveSkills(person, new SaveSkillsRequest([
            new SkillItem(topic, null, "konfigurace", "signed"), new SkillItem(topic, 4, null, "signed", portal)])));
        // The topic in general without a level and the same topic in the product with one: two records, each its own skill.
        var general = Assert.Single(saved.Skills, x => x.ContextId is null);
        var inProduct = Assert.Single(saved.Skills, x => x.ContextId is not null);
        Assert.Equal(((int?)null, true, (string?)"konfigurace"), (general.Mine, general.MineRecorded, general.MyNote));
        Assert.Equal(((int?)4, (string?)portal), (inProduct.Mine, inProduct.ContextName));
        // A colleague sees both from the signed records, the one without a level with no number.
        var seen = (await f.As<ContactSkills>(f.Reader, new GetContactSkills(person))).Skills;
        Assert.Equal(2, seen.Count);
        Assert.Null(Assert.Single(seen, x => x.ContextId is null).Raters.Single().Level);

        // An anonymous record without a level is nobody's label: others do not see the topic.
        await f.As<ContactSkills>(f.Reader, new SaveSkills(person, new SaveSkillsRequest([new SkillItem($"Nálepka {own}")])));
        Assert.DoesNotContain((await f.As<ContactSkills>(f.Writer, new GetContactSkills(person))).Skills, x => x.Name == $"Nálepka {own}");

        using var session = f.Host.OpenSession();
        async Task<DateTime> UpdatedAsync() => await session.CreateSQLQuery("""
            SELECT max("UpdatedAt") FROM "SkillRating" r JOIN "Tag" t ON t."Id" = r."TagId" WHERE t."Name" = :name AND r."ContextTagId" IS NULL
            """).SetParameter("name", topic).UniqueResultAsync<DateTime>();
        var before = await UpdatedAsync();
        await f.As<ContactSkills>(f.Writer, new SaveSkills(person, new SaveSkillsRequest([new SkillItem(topic, null, "konfigurace", "signed")])));
        Assert.Equal(before, await UpdatedAsync());
        // Removing a record takes the one of that product only.
        var removed = await f.As<ContactSkills>(f.Writer, new SaveSkills(person, new SaveSkillsRequest([new SkillItem(topic, Context: portal, Remove: true)])));
        Assert.Null(Assert.Single(removed.Skills).ContextId);
        await Assert.ThrowsAsync<ApiException>(() => f.As<ContactSkills>(f.Writer, new SaveSkills(person, new SaveSkillsRequest([new SkillItem(topic, 6)]))));
    }

    [PostgreSqlFact]
    public async Task Anonymous_records_without_a_level_or_in_a_product_name_nothing_to_others_and_a_merge_moves_the_product()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        var person = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Olga {own}", $"olga-{own}@example.test");
        // Two colleagues, anonymously: one without a level, one in a product. Neither is a number, a date or a product name for a third reader.
        await f.As<ContactSkills>(f.Reader, new SaveSkills(person, new SaveSkillsRequest([new SkillItem($"Nálepka {own}")])));
        await f.As<ContactSkills>(f.Manager, new SaveSkills(person, new SaveSkillsRequest([new SkillItem($"Nálepka {own}", 5, Context: $"Tajný portál {own}")])));
        Assert.Empty((await f.As<ContactSkills>(f.Writer, new GetContactSkills(person))).Skills);
        Assert.Empty((await f.As<PeopleResult>(f.Writer, new FindPeople($"Nálepka {own}"))).Exact);

        // A merge of the product moves the record in it; the product merged into the topic itself makes it general knowledge.
        var signed = await f.As<ContactSkills>(f.Writer, new SaveSkills(person, new SaveSkillsRequest([
            new SkillItem($"Souhlasy {own}", 3, Visibility: "signed", Context: $"Portál {own}"), new SkillItem($"Portál {own}", 4, Visibility: "signed"),
            new SkillItem($"Portál nový {own}", 2, Visibility: "signed")])));
        var (portal, newer) = (signed.Skills.Single(x => x.Name == $"Portál {own}").TagId, signed.Skills.Single(x => x.Name == $"Portál nový {own}").TagId);
        await f.As<TopicView>(f.Writer, new MergeTopics(portal, newer));
        var moved = (await f.As<ContactSkills>(f.Writer, new GetContactSkills(person))).Skills;
        Assert.Equal($"Portál nový {own}", Assert.Single(moved, x => x.Name == $"Souhlasy {own}").ContextName);
        Assert.Equal(4, Assert.Single(moved, x => x.TagId == newer).Level);
    }

    [Trait("Category", "Smoke")]
    [PostgreSqlFact]
    public async Task Csharp_finds_C_sharp_first_and_the_broader_topic_by_hand_after_it_and_four_plus_leaves_a_record_without_a_level_out()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        var simek = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Šimek {own}", $"simek-{own}@example.test");
        var vlcek = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Vlček {own}", $"vlcek-{own}@example.test");
        var kucera = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Kučera {own}", $"kucera-{own}@example.test");
        var csharp = (await f.As<ContactSkills>(f.Writer, new SaveSkills(simek, new SaveSkillsRequest([new SkillItem($"C# {own}", 5, Visibility: "signed")])))).Skills[0].TagId;
        var dotnet = (await f.As<ContactSkills>(f.Writer, new SaveSkills(vlcek, new SaveSkillsRequest([new SkillItem($".NET {own}", 5, Visibility: "signed")])))).Skills[0].TagId;
        await f.As<ContactSkills>(f.Writer, new SaveSkills(kucera, new SaveSkillsRequest([new SkillItem($"C# {own}", null, Visibility: "signed")])));
        await f.As<TopicView>(f.Writer, new LinkTopics(csharp, dotnet));

        // No alias „Csharp“: the composite key names C#. Its people first, the broader topic's after them (it works upward too, without an index).
        var found = await f.As<PeopleResult>(f.Reader, new FindPeople($"Csharp {own}"));
        Assert.Equal(csharp, found.Topic!.Id);
        Assert.Equal([simek, kucera], found.Exact.Select(x => x.ContactId));
        var broader = Assert.Single(found.Related);
        Assert.Equal((vlcek, "broader"), (broader.ContactId, broader.Relation));
        Assert.Equal([simek], (await f.As<PeopleResult>(f.Reader, new FindPeople($"expert na c# {own}"))).Exact.Select(x => x.ContactId));

        // .NET finds the narrower C# among the exact ones; the dock asks by the topic's id.
        var net = await f.As<PeopleResult>(f.Reader, new FindPeople("", TopicId: dotnet));
        Assert.Equal(vlcek, net.Exact[0].ContactId);
        Assert.Equal(["exact", "narrower", "narrower"], net.Exact.Select(x => x.Relation));
        // A name finds the person with their best topic.
        var byName = Assert.Single((await f.As<PeopleResult>(f.Reader, new FindPeople($"Šimek {own}"))).ByName);
        Assert.Equal((simek, csharp), (byName.ContactId, byName.Skill!.TagId));
    }

    [PostgreSqlFact]
    public async Task Knowledge_in_the_asked_product_comes_first_and_categories_are_inherited_and_kept_by_the_wiki_admin()
    {
        await using var f = await RelationsFixture.SharedAsync();
        var own = Guid.NewGuid().ToString("N")[..8];
        var (x, y, z) = (await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Xaver {own}"), await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Yveta {own}"),
            await f.ContactAsync(f.Writer, ObjectScopes.Wiki, $"Zora {own}"));
        var topic = $"Souhlasy {own}";
        await f.As<ContactSkills>(f.Writer, new SaveSkills(x, new SaveSkillsRequest([new SkillItem(topic, 3, Visibility: "signed", Context: $"Portál A {own}")])));
        await f.As<ContactSkills>(f.Writer, new SaveSkills(y, new SaveSkillsRequest([new SkillItem(topic, 5, Visibility: "signed")])));
        await f.As<ContactSkills>(f.Writer, new SaveSkills(z, new SaveSkillsRequest([new SkillItem(topic, 5, Visibility: "signed", Context: $"Portál B {own}")])));

        // The product named beside the topic is where the knowledge is: its person first, then the topic in general (0.9), another product last (0.5).
        var found = await f.As<PeopleResult>(f.Reader, new FindPeople($"souhlasy v portálu A {own}"));
        Assert.Equal($"Portál A {own}", found.Context!.Name);
        Assert.Equal([x, y, z], found.Exact.Select(p => p.ContactId));

        // Anybody puts a topic in a category; a narrower topic inherits it; the list of categories is the wiki admin's.
        var categories = await f.As<IReadOnlyList<TopicCategoryView>>(f.Reader, new GetTopicCategories());
        var tech = categories.Single(c => c.Name == "Technologie").Id;
        var broad = (await f.As<ContactSkills>(f.Writer, new SaveSkills(y, new SaveSkillsRequest([new SkillItem($"Obor {own}", 2, Visibility: "signed")])))).Skills
            .Single(s => s.Name == $"Obor {own}").TagId;
        await f.As<TopicView>(f.Writer, new LinkTopics(found.Topic!.Id, broad));
        await f.As<TopicView>(f.Reader, new CategorizeTopic(broad, tech));
        var narrow = await f.As<TopicView>(f.Reader, new GetTopic(found.Topic.Id));
        Assert.Equal(((Guid?)tech, true), (narrow.CategoryId, narrow.CategoryInherited));
        await Assert.ThrowsAsync<ApiException>(() => f.As<IReadOnlyList<TopicCategoryView>>(f.Reader, new SaveTopicCategory(null, new TopicCategoryRequest("Moje", "blue"))));
        // The wiki admin's: a new one goes last, a change without an order keeps its place, and it can go again.
        var added = (await f.As<IReadOnlyList<TopicCategoryView>>(f.Admin, new SaveTopicCategory(null, new TopicCategoryRequest($"Nová {own}", "amber", "star"))))
            .Single(c => c.Name == $"Nová {own}");
        Assert.Equal(categories.Max(c => c.Order) + 1, added.Order);
        var renamed = (await f.As<IReadOnlyList<TopicCategoryView>>(f.Admin, new SaveTopicCategory(added.Id, new TopicCategoryRequest($"Jiná {own}", "rose"))))
            .Single(c => c.Id == added.Id);
        Assert.Equal(($"Jiná {own}", "rose", (string?)null, added.Order), (renamed.Name, renamed.Tone, renamed.Icon, renamed.Order));
        Assert.DoesNotContain(await f.As<IReadOnlyList<TopicCategoryView>>(f.Admin, new DeleteTopicCategory(added.Id)), c => c.Id == added.Id);

        // The clusters count a person once per topic, and a product counts who knows something in it.
        var map = await f.As<SkillMap>(f.Reader, new GetSkillMap());
        var cluster = Assert.Single(map.Clusters, c => c.CategoryId == tech);
        Assert.Equal(1, Assert.Single(cluster.Topics, t => t.Id == broad).People);
        Assert.Equal(1, map.Clusters.SelectMany(c => c.Topics).Single(t => t.Name == $"Portál A {own}").People);
        Assert.Equal(3, map.Clusters.SelectMany(c => c.Topics).Single(t => t.Id == found.Topic.Id).People);
    }
}
