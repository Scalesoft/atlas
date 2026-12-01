using Atlas.Server.Features.Skills.Commands;
using Atlas.Server.Features.Skills.Queries;
using System.ComponentModel;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Server.Features.Mcp;
using Atlas.Server.Features.PersonalApi;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using Wolverine;

namespace Atlas.Server.Features.Skills;

/// <summary>
/// Mapa znalostí over MCP and for the assistant (AI parity, docs/skills-design.md §6): who knows a topic, what a person knows, rating, merging
/// and linking topics as the token owner. Not a Wolverine handler: the class name does not end with "Handler".
/// </summary>
[McpServerToolType]
public sealed class SkillMcpTools(IMessageBus bus)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [McpServerTool(Name = "atlas_find_experts", Title = "Znalosti: osoby se znalostí tématu", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = true)]
    [McpToolScope(ApiScopes.Read)]
    [AssistantDescription("Osoby se znalostí tématu (technologie, oblasti, produktu): topic, volitelně context (produkt nebo organizace: „Portál pacienta“, „Orion“) a role. Pro otázky „kdo dělal/zná X“.")]
    [Description("Znalosti: najde osoby, které na tématu pracovaly (štítek, i podle aliasu, jiného zápisu jako Csharp = C#, včetně užších témat), " +
        "pak osoby širšího nebo příbuzného tématu (podle významu, s podobností 0–1; přesná shoda je vždy první). U každé úroveň 1–5, pokud je uvedena " +
        "(1 Základy, 2 Prakticky, 3 Samostatně, 4 Pokročile, 5 Expert; zápis bez úrovně je běžný), produkt, ve kterém znalost platí, poznámka, " +
        "kdy byla aktualizována, a stránky k tématu, které osoba psala nebo na nich je zmíněná. Řazení: úroveň × čerstvost záznamu. " +
        "context = produkt (jeho lidi první, pak překrývající se produkt) nebo organizace (její lidé první); role filtruje podle funkce kontaktu. " +
        "Odpovídejte jménem, funkcí a tím, co osoba s tématem dělala; úroveň nepředstavujte jako hodnocení člověka. Kdo komu co zapsal, nástroj neprozrazuje. " + McpText.TrustNotice)]
    public async Task<CallToolResult> FindExpertsAsync(
        [Description("Téma nebo technologie, např. „informované souhlasy“, „C#“.")] string topic,
        [Description("Volitelně kontext: prostor, štítek nebo organizace (zákazník, projekt).")] string? context = null,
        [Description("Volitelně role (funkce kontaktu): „vývojář“, „konzultant“.")] string? role = null,
        [Description("Počet lidí 1–50, výchozí 10.")] int limit = 10,
        CancellationToken ct = default)
    {
        var list = await bus.InvokeAsync<ExpertList>(new FindExperts(topic, context, role, limit, AiScopeOnly: true), ct);
        if (list.Topic is not { } found)
        {
            return McpText.Result(McpText.Wrap("Téma nenalezeno.", list.Similar.Count == 0 ? "Žádné podobné téma."
                : "Podobná témata: " + string.Join(", ", list.Similar.Select(x => McpText.Line(x.Name, 60)))), JsonSerializer.SerializeToNode(list, Json)!.AsObject());
        }
        var body = new StringBuilder();
        body.Append("Téma: ").Append(McpText.Line(found.Name, 60));
        if (found.Aliases.Count > 0) body.Append(" (také ").Append(string.Join(", ", found.Aliases.Select(x => McpText.Line(x, 60)))).Append(')');
        if (found.Parents.Count > 0) body.Append("; součást ").Append(string.Join(", ", found.Parents.Select(x => McpText.Line(x.Name, 60))));
        if (found.Children.Count > 0) body.Append("; užší témata ").Append(string.Join(", ", found.Children.Select(x => McpText.Line(x.Name, 60))));
        body.Append(" (tagId ").Append(found.Id).Append(")\n");
        if (list.Near is { Count: > 0 } near)
        {
            body.Append("Příbuzná témata: ").Append(string.Join(", ", near.Select(x => $"{McpText.Line(x.Name, 60)} {x.Similarity.ToString("0.00", Czech)}"
                + (x.Similarity < SkillRanking.Related ? " (jen návrh)" : "")))).Append('\n');
        }
        var number = 0;
        foreach (var person in list.People)
        {
            body.Append(++number).Append(". ").Append(McpText.Line(person.Contact["name"]?.ToString(), 200));
            var about = new[] { person.Contact["title"]?.ToString(), person.Contact["organization"]?.ToString() }.Where(x => !string.IsNullOrWhiteSpace(x)).ToArray();
            if (about.Length > 0) body.Append(" – ").Append(McpText.Line(string.Join(", ", about), 200));
            body.Append(" (contactId ").Append(person.ContactId).Append(")\n   ").Append(Describe(person.Skill, person.Via, person.Relation, person.Similarity));
            if (person.InContext) body.Append(" · z hledané organizace");
            if (person.Evidence > 0)
            {
                body.Append(" · stránky k tématu: ").Append(person.Evidence).Append(" (")
                    .Append(string.Join("; ", person.Pages.Select(x => $"{McpText.Line(x.Title, 120)} – {McpText.Line(x.SpaceName, 60)}, pageId {x.PageId}"))).Append(')');
            }
            body.Append('\n');
        }
        if (list.Similar.Count > 0) body.Append("Možný duplikát: ").Append(string.Join(", ", list.Similar.Select(x => $"{McpText.Line(x.Name, 60)} (tagId {x.Id})"))).Append('\n');
        return McpText.Result(McpText.Wrap($"Osoby se znalostí tématu {McpText.Line(found.Name, 60)}: {number}.", number == 0 ? body.Append("Žádné výsledky.").ToString() : body.ToString()),
            JsonSerializer.SerializeToNode(list, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_get_skills", Title = "Znalosti osoby", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = true)]
    [McpToolScope(ApiScopes.Read)]
    [AssistantDescription("Znalosti osoby z adresáře: contactId (atlas_get_contact, atlas_find_experts). Témata, případně v produktu, s úrovní 1–5, pokud je uvedena, a poznámkami.")]
    [Description("Znalosti: vypíše témata, na kterých osoba (kontakt adresáře) pracovala, každé případně v produktu: úroveň 1–5, pokud je uvedena (vlastní odhad " +
        "a průměr kolegů od tří hodnocení; 1 Základy, 2 Prakticky, 3 Samostatně, 4 Pokročile, 5 Expert), váš vlastní zápis, podepsané zápisy s poznámkami, " +
        "datum aktualizace a kolik stránek k tématu napsala. U vlastního kontaktu i navržená témata ze stránek, které jste psali, a související témata. " + McpText.TrustNotice)]
    public async Task<CallToolResult> GetSkillsAsync([Description("contactId osoby.")] string contactId, CancellationToken ct = default)
    {
        var skills = await bus.InvokeAsync<ContactSkills>(new GetContactSkills(McpArguments.RequiredId(contactId, "contactId"), AiScopeOnly: true), ct);
        var body = new StringBuilder();
        foreach (var skill in skills.Skills)
        {
            body.Append("- ").Append(McpText.Line(skill.Name, 60));
            if (skill.ContextName is { } product) body.Append(" · v produktu ").Append(McpText.Line(product, 60));
            body.Append(": ").Append(Describe(skill, null, "exact", null)).Append(" (tagId ").Append(skill.TagId).Append(")\n");
        }
        if (skills.Suggested.Count > 0)
        {
            body.Append("Navržená témata (ze stránek, které osoba psala; jen návrh): ").Append(string.Join(", ", skills.Suggested.Select(x => $"{McpText.Line(x.Name, 60)} ({x.People} stránek)"))).Append('\n');
        }
        if (skills.Related is { Count: > 0 } related)
        {
            body.Append("Související témata (podle významu; jen návrh): ").Append(string.Join(", ", related.Select(x => McpText.Line(x.Name, 60)))).Append('\n');
        }
        return McpText.Result(McpText.Wrap($"Znalosti osoby {McpText.Line(skills.Name, 200)}: {skills.Skills.Count} témat.", skills.Skills.Count == 0 && skills.Suggested.Count == 0 ? "Žádné záznamy." : body.ToString()),
            JsonSerializer.SerializeToNode(skills, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_get_skill_graph", Title = "Znalosti: přehled", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = true)]
    [McpToolScope(ApiScopes.Read)]
    [AssistantDescription("Přehled znalostí: témata po kategoriích, kolik osob je zná a které, a vazby témat (je součástí, souvisí). Volitelně spaceId: jen témata stránek prostoru.")]
    [Description("Znalosti jako přehled (Knihovna → Lidé): témata, která zná nejvíc osob (nejvýš 60), po kategoriích, u každého osoby s úrovní, kterou smíte " +
        "vidět (bez úrovně, pokud není uvedena), a vazby témat (je součástí, souvisí). spaceId nechá jen témata stránek toho prostoru, contactId jednu osobu. " +
        "Na jedno téma podrobně atlas_find_experts. " + McpText.TrustNotice)]
    public async Task<CallToolResult> GraphAsync([Description("Volitelně spaceId: jen témata čitelných stránek prostoru.")] string? spaceId = null,
        [Description("Volitelně contactId: jen tento člověk a jeho témata (jeho profil).")] string? contactId = null, CancellationToken ct = default)
    {
        var graph = await bus.InvokeAsync<SkillGraph>(new GetSkillGraph(spaceId is null ? null : McpArguments.RequiredId(spaceId, "spaceId"), AiScopeOnly: true,
            ContactId: McpArguments.OptionalId(contactId, "contactId")), ct);
        var names = graph.Nodes.ToDictionary(x => x.Id, x => McpText.Line(x.Name, 60));
        var categories = (await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new GetTopicCategories(), ct)).ToDictionary(x => x.Id, x => McpText.Line(x.Name, 48));
        var body = new StringBuilder();
        string? category = "";
        foreach (var topic in graph.Nodes.Where(x => x.Kind == "topic").OrderBy(x => x.CategoryId is { } id && categories.ContainsKey(id) ? categories[id] : "\uffff", StringComparer.CurrentCulture))
        {
            var named = topic.CategoryId is { } c && categories.TryGetValue(c, out var n) ? n : "Nezařazeno";
            if (named != category)
            {
                body.Append("## ").Append(named).Append('\n');
                category = named;
            }
            var people = graph.Links.Where(x => x.Kind == "skill" && x.Target == topic.Id && names.ContainsKey(x.Source))
                .OrderByDescending(x => x.Level ?? 0).Select(x => x.Level is { } level ? $"{names[x.Source]} {level.ToString("0.#", CultureInfo.GetCultureInfo("cs-CZ"))}" : names[x.Source]);
            body.Append("- ").Append(names[topic.Id]).Append(" (tagId ").Append(topic.Id).Append("): ").Append(string.Join(", ", people)).Append('\n');
        }
        foreach (var link in graph.Links.Where(x => x.Kind != "skill" && names.ContainsKey(x.Source) && names.ContainsKey(x.Target)))
        {
            body.Append(names[link.Source]).Append(link.Kind == "related" ? " souvisí s " : " je součástí ").Append(names[link.Target]).Append('\n');
        }
        if (graph.Truncated) body.Append("Ukazují se témata, která zná nejvíc osob.\n");
        var topics = graph.Nodes.Count(x => x.Kind == "topic");
        return McpText.Result(McpText.Wrap($"Znalosti: {topics} témat, {graph.Nodes.Count - topics} osob.", topics == 0 ? "Žádné záznamy." : body.ToString()),
            JsonSerializer.SerializeToNode(graph, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_rate_skill", Title = "Zapsat znalosti", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = false)]
    [McpToolScope(ApiScopes.Write)]
    [AssistantDescription("Zapíše znalosti osoby jménem uživatele: contactId a items [{topic, level 1–5 nebo bez úrovně, context (produkt), note, visibility, remove}]. Jen na pokyn uživatele.")]
    [Description("Zapíše znalosti osoby (contactId) jménem vlastníka tokenu, víc témat najednou v jedné transakci. Každá položka items: topic textem (existující " +
        "téma, alias nebo jiný zápis se spojí s ním, jinak vznikne nové), volitelně level 1–5 (1 Základy, 2 Prakticky, 3 Samostatně, 4 Pokročile, 5 Expert; " +
        "bez úrovně je zápis jen záznam, že osoba na tématu pracovala), context = produkt nebo systém, ve kterém znalost platí (téma textem), note (jeden řádek " +
        "do 200 znaků), visibility private (jen pro vás), shared (anonymně, výchozí) nebo signed (s vaším jménem), remove: true váš záznam smaže. " +
        "Vlastní kontakt = vlastní záznam. removeForEveryone: téma, které odebere z osoby pro všechny (záznamy všech kromě cizích soukromých); smí jen sám člověk " +
        "nebo správce wiki. Zapisujte jen to, co uživatel řekl; úroveň nikdy neodvozujte sami. Ostatním se změní hned.")]
    public async Task<CallToolResult> RateAsync(
        [Description("contactId osoby.")] string contactId,
        [Description("Položky: [{topic, level?, context?, note?, visibility?, remove?}], nejvýš 100.")] SkillItem[]? items = null,
        [Description("Volitelně téma textem, které odebere z osoby pro všechny (jen sám člověk nebo správce wiki).")] string? removeForEveryone = null,
        [Description("Zápis 5.1 jednoho tématu (místo items): téma textem.")] string? topic = null,
        [Description("Zápis 5.1: úroveň 1–5, null záznam smaže.")] int? level = null,
        [Description("Zápis 5.1: poznámka.")] string? note = null,
        [Description("Zápis 5.1: private, shared nebo signed.")] string? visibility = null,
        CancellationToken ct = default)
    {
        var id = McpArguments.RequiredId(contactId, "contactId");
        ContactSkills? skills = null;
        // A client of 5.1 still sends one topic: it means what it meant then (a level saves, none removes).
        if (topic is { Length: > 0 } single && items is not { Length: > 0 })
        {
            skills = await bus.InvokeAsync<ContactSkills>(new RateSkill(id, new RateSkillRequest(single, level, visibility, note)), ct);
        }
        if (removeForEveryone is { Length: > 0 } gone)
        {
            skills = await bus.InvokeAsync<ContactSkills>(new RateSkill(id, new RateSkillRequest(gone, null, Everyone: true)), ct);
        }
        if (items is { Length: > 0 })
        {
            skills = await bus.InvokeAsync<ContactSkills>(new SaveSkills(id, new SaveSkillsRequest(items)), ct);
        }
        if (skills is null)
        {
            throw new ApiException(400, "Zadejte items, nebo removeForEveryone.", "invalid_argument");
        }
        return McpText.Result($"Znalosti uloženy ({Math.Max(1, (items?.Length ?? 0) + (removeForEveryone is { Length: > 0 } ? 1 : 0))} změn).", JsonSerializer.SerializeToNode(skills, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_set_topic_category", Title = "Zařadit téma do kategorie", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = false)]
    [McpToolScope(ApiScopes.Write)]
    [AssistantDescription("Zařadí téma tagId do kategorie categoryId (atlas_get_skill_graph, atlas_edit_topic_category); bez categoryId vlastní kategorii odebere.")]
    [Description("Zařadí téma (tagId) do kategorie znalostí (categoryId; seznam vrací atlas_edit_topic_category bez argumentů). Bez categoryId téma vlastní kategorii " +
        "nemá: zdědí ji po širším tématu (C# → .NET → Technologie), nebo je Nezařazeno. Smí každý přihlášený; ostatním se změní hned.")]
    public async Task<CallToolResult> CategorizeAsync(
        [Description("tagId tématu.")] string tagId,
        [Description("categoryId kategorie, nebo nic pro žádnou vlastní.")] string? categoryId = null,
        CancellationToken ct = default)
    {
        var topic = await bus.InvokeAsync<TopicView>(new CategorizeTopic(McpArguments.RequiredId(tagId, "tagId"), McpArguments.OptionalId(categoryId, "categoryId")), ct);
        return McpText.Result($"Téma {McpText.Line(topic.Name, 60)} zařazeno.", JsonSerializer.SerializeToNode(topic, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_edit_topic_category", Title = "Kategorie znalostí", Destructive = false, Idempotent = false, OpenWorld = false, ReadOnly = false)]
    [McpToolScope(ApiScopes.Write)]
    [AssistantDescription("Kategorie znalostí: bez argumentů seznam; name a tone přidá nebo (s categoryId) změní, remove: true smaže. Mění jen správce wiki.")]
    [Description("Kategorie témat znalostí (Technologie, Obor a legislativa…). Bez argumentů vrátí seznam s categoryId. S name (do 48 znaků) a tone (blue, violet, teal, " +
        "amber, rose) přidá kategorii, s categoryId ji změní; categoryId s remove: true ji smaže (její témata zdědí kategorii po širším tématu, nebo budou " +
        "nezařazená). Měnit smí jen správce wiki.")]
    public async Task<CallToolResult> EditCategoryAsync(
        [Description("categoryId kategorie ke změně nebo smazání.")] string? categoryId = null,
        [Description("Název kategorie.")] string? name = null,
        [Description("Barva: blue, violet, teal, amber nebo rose.")] string? tone = null,
        [Description("Pořadí (číslo), volitelně.")] int? order = null,
        [Description("true kategorii smaže.")] bool remove = false,
        CancellationToken ct = default)
    {
        var id = McpArguments.OptionalId(categoryId, "categoryId");
        IReadOnlyList<TopicCategoryView> list = remove && id is { } gone ? await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new DeleteTopicCategory(gone), ct)
            : name is not null ? await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new SaveTopicCategory(id, new TopicCategoryRequest(name, tone ?? "blue", null, order)), ct)
            : await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new GetTopicCategories(), ct);
        var body = string.Join("\n", list.Select(x => $"- {McpText.Line(x.Name, 48)} ({x.Tone}, categoryId {x.Id})"));
        return McpText.Result(McpText.Wrap($"Kategorie znalostí: {list.Count}.", body), new JsonObject { ["categories"] = JsonSerializer.SerializeToNode(list, Json) });
    }

    [McpServerTool(Name = "atlas_merge_topics", Title = "Sloučit témata", Destructive = true, Idempotent = false, OpenWorld = false, ReadOnly = false)]
    [McpToolScope(ApiScopes.Write)]
    [AssistantDescription("Sloučí téma tagId do intoId (různé zápisy téhož); bez confirm: true jen náhled. confirm až po potvrzení člověka.")]
    [Description("Sloučí dvě témata (štítky), která jsou totéž (např. „C Sharp“ do „C#“): název slučovaného se stane aliasem, hodnocení lidí, vazby a štítky " +
        "stránek přejdou na cílové. Kandidáty vrací atlas_find_experts jako Možná totéž. Bez confirm: true jen náhled, nic se nemění; confirm nastavte, " +
        "až sloučení potvrdí člověk. Voláním nejde vrátit.")]
    public async Task<CallToolResult> MergeAsync(
        [Description("tagId tématu, které zanikne.")] string tagId,
        [Description("tagId tématu, které zůstane.")] string intoId,
        [Description("true až po potvrzení člověka; jinak jen náhled.")] bool confirm = false,
        CancellationToken ct = default)
    {
        var (from, into) = (McpArguments.RequiredId(tagId, "tagId"), McpArguments.RequiredId(intoId, "intoId"));
        if (!confirm)
        {
            return McpText.Result("Náhled, nic se nezměnilo. Po potvrzení člověka zavolejte znovu s confirm: true.",
                new JsonObject { ["confirmed"] = false, ["tagId"] = from, ["intoId"] = into });
        }
        var topic = await bus.InvokeAsync<TopicView>(new MergeTopics(from, into), ct);
        return McpText.Result($"Témata sloučena do {McpText.Line(topic.Name, 60)} (tagId {topic.Id}); aliasy: {string.Join(", ", topic.Aliases)}.",
            JsonSerializer.SerializeToNode(topic, Json)!.AsObject());
    }

    [McpServerTool(Name = "atlas_link_topics", Title = "Téma je součástí", Destructive = false, Idempotent = true, OpenWorld = false, ReadOnly = false)]
    [McpToolScope(ApiScopes.Write)]
    [AssistantDescription("Označí téma tagId jako součást širšího parentId (C# součástí .NET), s kind: related jako související; remove: true vazbu zruší.")]
    [Description("Označí téma (tagId) jako součást širšího tématu (parentId), např. C# je součástí .NET: kdo hledá širší téma, najde i lidi s užším. " +
        "remove: true vazbu zruší. Téma nemůže být součástí sebe ani svého podtématu.")]
    public async Task<CallToolResult> LinkAsync(
        [Description("tagId užšího tématu.")] string tagId,
        [Description("tagId širšího tématu.")] string parentId,
        [Description("true vazbu zruší.")] bool remove = false,
        [Description("part_of (je součástí, výchozí) nebo related (souvisí).")] string kind = "part_of",
        CancellationToken ct = default)
    {
        var topic = await bus.InvokeAsync<TopicView>(new LinkTopics(McpArguments.RequiredId(tagId, "tagId"), McpArguments.RequiredId(parentId, "parentId"), remove, kind), ct);
        return McpText.Result($"Téma {McpText.Line(topic.Name, 60)} je součástí: {(topic.Parents.Count == 0 ? "ničeho" : string.Join(", ", topic.Parents.Select(x => x.Name)))}.",
            JsonSerializer.SerializeToNode(topic, Json)!.AsObject());
    }

    private static readonly CultureInfo Czech = CultureInfo.GetCultureInfo("cs-CZ");

    private static string Describe(SkillView? skill, string? via, string? relation, double? similarity)
    {
        if (skill is null)
        {
            return "bez záznamu znalostí";
        }
        var parts = new List<string>();
        if (relation == "narrower" && via is not null) parts.Add($"užší téma {McpText.Line(via, 60)}");
        if (relation == "broader" && via is not null) parts.Add($"širší téma {McpText.Line(via, 60)}");
        if (relation == "related" && via is not null) parts.Add($"příbuzné téma {McpText.Line(via, 60)}{(similarity is { } s ? $" ({s.ToString("0.00", Czech)})" : "")}");
        if (skill.ContextName is { } product) parts.Add($"v produktu {McpText.Line(product, 60)}");
        if (skill.Score is { } score) parts.Add($"úroveň {score.ToString("0.#", Czech)}/5");
        else if (skill.Level is null) parts.Add("úroveň neuvedena");
        if (skill.Self is { } self) parts.Add($"vlastní odhad {self}");
        if (skill.Peers > 0) parts.Add($"zapsali kolegové: {skill.Peers}{(skill.PeersAtLeast ? "+" : "")}");
        else if (skill.FewPeers) parts.Add("zapsali kolegové, zatím bez průměru");
        if (skill.MineRecorded) parts.Add($"váš zápis {(skill.Mine is { } mine ? mine.ToString(Czech) : "bez úrovně")} ({skill.MyVisibility}){(skill.MyNote is { Length: > 0 } own ? $": {McpText.Line(own, 200)}" : "")}");
        if (skill.SelfNote is { Length: > 0 } note) parts.Add($"poznámka: {McpText.Line(note, 200)}");
        if (skill.UpdatedAt is { } at) parts.Add($"aktualizováno {at:yyyy-MM-dd}");
        foreach (var rater in skill.Raters) parts.Add($"{McpText.Line(rater.Name, 100)}: {(rater.Level is { } level ? level.ToString(Czech) : "bez úrovně")}{(rater.Note is { Length: > 0 } text ? $" ({McpText.Line(text, 200)})" : "")}");
        return string.Join(" · ", parts);
    }
}
