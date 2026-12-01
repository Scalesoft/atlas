using System.Text.Json.Nodes;
using Atlas.Server.Features.Contacts.Persistence;
using Atlas.Server.Features.PageTags.Domain;
using Atlas.Server.Features.PersonalLibrary.Domain;
using Atlas.Server.Features.Skills.Queries;

namespace Atlas.Server.Features.Skills;

/// <summary>
/// Znalosti 5.3 (docs/atlas-5.3-plan.md §3–§4): people by knowledge (Ctrl K's group „Znalosti · téma“, Knihovna → Lidé, the assistant's
/// atlas_find_experts), the knowledge clusters and a topic for its dock. The query is read without a model (names, aliases, Czech endings,
/// the composite key, a product, an organization, „expert“); a topic by meaning only with the query vector the endpoint made for a reader
/// with AI on. Related topics come from the precomputed neighbours, for every reader. The anonymity of 5.1 holds (SkillsHandler.View).
/// </summary>
public sealed class SkillPeopleHandler(PersonalPageGuard guard, ContactDirectory directory, SkillStore store, IRequestChannel channel)
{
    private const int MaxPages = 3;

    public async Task<PeopleResult> Handle(FindPeople query, CancellationToken ct) => await FindAsync(await guard.LockIdentityAsync(null, false, ct), query, ct);

    /// <summary>5.1's „kdo umí“ (atlas_find_experts, /skills/experts) over the 5.3 ranking: the topic by text (the closest spelling), the
    /// context as a product or an organization, the role as the contact's function; the people of the topic and a narrower one, then of a
    /// broader or related one.</summary>
    public async Task<ExpertList> Handle(FindExperts query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        if (query.Limit is < 1 or > 50)
        {
            throw new ApiException(400, "Počet je 1 až 50.", "invalid_argument");
        }
        var ai = Ai(query.AiScopeOnly);
        var found = await store.SearchAsync(actor, ai, TagNames.Normalize(query.Topic, 200, false), null, 6, ct);
        if (found.Count == 0)
        {
            return new ExpertList(null, found, []);
        }
        var result = await FindAsync(actor, new FindPeople(query.Context, Limit: 50, AiScopeOnly: query.AiScopeOnly, TopicId: found[0].Id), ct);
        var role = SkillsHandler.Folded(TagNames.Normalize(query.Role, 200, true));
        var people = result.Exact.Concat(result.Related)
            .Where(x => role.Length == 0 || SkillsHandler.Folded(x.Contact["title"]?.ToString()).Contains(role, StringComparison.Ordinal)).Take(query.Limit)
            .Select(x => new Expert(x.ContactId, x.Contact, x.Skill, x.Relation == "exact" ? null : x.Skill?.Name, x.InContext, x.Pages.Count, x.Pages, x.Relation, x.Similarity, x.Score))
            .ToArray();
        // „Možný duplikát“: other visible topics spelled like it.
        var similar = await store.SearchAsync(actor, ai, result.Topic!.Name, result.Topic.Id, 3, ct);
        return new ExpertList(result.Topic, similar, people, await store.OwnContactAsync(actor.Id, ct), result.Near);
    }

    private async Task<PeopleResult> FindAsync(UserAccount actor, FindPeople query, CancellationToken ct)
    {
        if (query.Limit is < 1 or > 100 || query.MinLevel is < 0 or > 5)
        {
            throw new ApiException(400, "Počet je 1 až 100, úroveň 0 až 5.", "invalid_argument");
        }
        var ai = Ai(query.AiScopeOnly);
        var text = TagNames.Normalize(query.Q, 200, true);
        var plain = SkillRanking.Plain(text);
        var words = SkillRanking.Words(plain);
        var key = SkillRanking.Key(plain);
        var minLevel = query.MinLevel > 0 ? query.MinLevel : SkillRanking.LevelAsked(words);
        var generation = await store.ActiveGenerationAsync(ct);

        // What the query names: the topic (the most words of the query, then the most people), a product beside it as the context.
        TopicRef? topic = null, context = null;
        double? meaning = null;
        if (words.Length > 0)
        {
            // Prefixes of three letters or more: two-letter words („na“, „se“) would match half the catalog; a short name is matched whole (the key).
            var stems = words.Where(w => w.Length >= 3).Select(w => w[..Math.Min(4, w.Length)]).Distinct().ToArray();
            var candidates = await store.NamedTopicsAsync(actor, ai, stems, key, ct);
            var named = candidates.Where(x => SkillRanking.Names(x.Matched, words))
                .GroupBy(x => x.Id).Select(x => x.OrderByDescending(n => SkillRanking.Words(SkillRanking.Plain(n.Matched)).Length).First())
                .OrderByDescending(x => SkillRanking.ExactWords(x.Matched, words)).ThenByDescending(x => SkillRanking.Words(SkillRanking.Plain(x.Matched)).Length)
                .ThenBy(x => x.Name.Length).ToList();
            // Nothing named in full („souhlasy“ for Informované souhlasy): a topic whose words hold every word of the query, the most known.
            if (named.Count == 0 && query.TopicId is null)
            {
                var partial = candidates.Where(x => SkillRanking.Covers(x.Matched, words)).Select(x => x.Id).Distinct().ToArray();
                var best = (await store.TopicRefsAsync(actor, ai, partial, ct)).OrderByDescending(x => x.People).ThenBy(x => x.Name.Length).FirstOrDefault();
                if (best is not null)
                {
                    named = [candidates.First(x => x.Id == best.Id)];
                }
            }
            // With a topic asked (its dock, atlas_find_experts), the query only adds the product and the organization.
            var product = named.FirstOrDefault(x => x.Context && x.Id != query.TopicId && (query.TopicId is not null || named.Any(y => y.Id != x.Id && !y.Context)));
            var main = query.TopicId is null ? named.FirstOrDefault(x => x.Id != product?.Id) : null;
            var refs = (await store.TopicRefsAsync(actor, ai, named.Select(x => x.Id).ToArray(), ct)).ToDictionary(x => x.Id);
            topic = main is null ? null : refs.GetValueOrDefault(main.Id);
            context = product is null ? null : refs.GetValueOrDefault(product.Id);
            // A query no name or alias fits: the nearest topic by meaning, with AI on only (the endpoint made the vector).
            if (topic is null && query.TopicId is null && query.Semantic is { } vector && vector.GenerationId == generation
                && (await store.NearestAsync(actor, ai, vector.GenerationId, vector.Vector, SkillRanking.Suggestion, 1, ct)).FirstOrDefault() is { TagId: var meant, Similarity: var similarity }
                && meant != Guid.Empty)
            {
                topic = (await store.TopicRefsAsync(actor, ai, [meant], ct)).SingleOrDefault();
                meaning = topic is null ? null : Math.Round(similarity, 2);
            }
        }
        if (query.TopicId is { } asked)
        {
            topic = (await store.TopicRefsAsync(actor, ai, [asked], ct)).SingleOrDefault() ?? throw new ApiException(404, "Téma nebylo nalezeno.", "topic_missing");
        }
        var admin = await AdminAsync(actor, ct);
        if (topic is null)
        {
            return await ByNameAsync(actor, ai, admin, words, minLevel, query, ct);
        }

        var view = (await store.TopicAsync(actor, ai, topic.Id, ct))!;
        // The relations of the topic: narrower and broader by hand, related by hand and by meaning (TopicNeighbor, for every reader).
        var neighbours = generation is { } g
            ? (await store.NeighborsAsync(g, [topic.Id, .. context is null ? Array.Empty<Guid>() : [context.Id]], SkillRanking.Suggestion, ct))
            : [];
        var similar = neighbours.Where(x => x.TagId == topic.Id).GroupBy(x => x.NeighborId).ToDictionary(x => x.Key, x => x.Max(n => n.Similarity));
        var relations = new Dictionary<Guid, (string Relation, double? Similarity)> { [topic.Id] = ("exact", null) };
        foreach (var child in view.Children) relations.TryAdd(child.Id, ("narrower", null));
        foreach (var parent in view.Parents) relations.TryAdd(parent.Id, ("broader", similar.GetValueOrDefault(parent.Id, Math.Sqrt(0.8))));
        // A relation „souvisí“ by hand counts as a close neighbour (0.90) unless the index measured more.
        foreach (var related in view.Related ?? []) relations.TryAdd(related.Id, ("related", Math.Max(0.9, similar.GetValueOrDefault(related.Id))));
        foreach (var (id, similarity) in similar.Where(x => x.Value >= SkillRanking.Related)) relations.TryAdd(id, ("related", similarity));
        var near = similar.Where(x => !relations.ContainsKey(x.Key) || relations[x.Key].Relation == "related").ToDictionary();
        var nearRefs = (await store.TopicRefsAsync(actor, ai, near.Keys.ToArray(), ct))
            .Select(x => new NearTopic(x.Id, x.Name, x.People, Math.Round(near[x.Id], 2), x.CategoryId)).OrderByDescending(x => x.Similarity).ToArray();
        var productSimilar = context is null ? [] : neighbours.Where(x => x.TagId == context.Id).GroupBy(x => x.NeighborId).ToDictionary(x => x.Key, x => x.Max(n => n.Similarity));

        // The topic as a product counts the people who know something in it too (plan §2.4).
        var asProduct = await store.UsedAsContextAsync(actor, topic.Id, ct);
        var people = await PeopleAsync(actor, [.. relations.Keys], asProduct, ct);
        var summaries = (people.Count == 0 ? [] : await store.SummariesAsync(actor, admin, ai, people.Keys.ToArray(), null, ct)).ToLookup(x => x.ContactId);
        var organization = Organization(words, people.Values);
        var matches = new List<(PersonMatch Match, int Tier, bool Same)>();
        var organizations = new Dictionary<string, int>(StringComparer.CurrentCultureIgnoreCase);
        foreach (var (id, contact) in people)
        {
            var best = summaries[id].Select(x => SkillsHandler.View(x, admin, 0)).Where(SkillsHandler.Shown)
                .Select(skill => (Skill: skill, Relation: skill.ContextId == topic.Id && skill.TagId != topic.Id && asProduct ? ("exact", (double?)null)
                    : relations.GetValueOrDefault(skill.TagId, ("", null))))
                .Where(x => x.Relation.Item1.Length > 0 && (x.Skill.Level ?? 0) >= minLevel)
                .Select(x => (x.Skill, x.Relation, Score: x.Skill.Rank * SkillRanking.Relevance(x.Relation.Item1, x.Relation.Item2)
                    * SkillRanking.ContextWeight(context?.Id, x.Skill.ContextId, x.Skill.ContextId is { } c ? productSimilar.GetValueOrDefault(c) : null)))
                .OrderBy(x => x.Relation.Item1 is "exact" or "narrower" ? 0 : 1)
                .ThenByDescending(x => context is not null && x.Skill.ContextId == context.Id)
                .ThenByDescending(x => x.Score).FirstOrDefault();
            if (best.Skill is null)
            {
                continue;
            }
            var org = contact["organization"]?.ToString();
            if (org is { Length: > 0 }) organizations[org] = organizations.GetValueOrDefault(org) + 1;
            if (query.Organization is { Length: > 0 } wanted && !string.Equals(org, wanted, StringComparison.CurrentCultureIgnoreCase))
            {
                continue;
            }
            var contextSimilarity = context is null || best.Skill.ContextId is not { } skillContext ? (double?)null
                : skillContext == context.Id ? 1 : Math.Round(productSimilar.GetValueOrDefault(skillContext), 2);
            var inContext = organization is not null && string.Equals(org, organization, StringComparison.CurrentCultureIgnoreCase);
            matches.Add((new PersonMatch(id, contact, Account(contact), best.Skill, best.Relation.Item1, best.Relation.Item2 is { } s ? Math.Round(s, 2) : null,
                contextSimilarity, Math.Round(best.Score, 3), inContext, []), best.Relation.Item1 is "exact" or "narrower" ? 1 : 2,
                context is not null && best.Skill.ContextId == context.Id));
        }
        // Exact ones above related ones always (owner decision 8); within: the asked product, the asked organization, then the score.
        var ranked = matches.OrderBy(x => x.Tier).ThenByDescending(x => x.Same).ThenByDescending(x => x.Match.InContext).ThenByDescending(x => x.Match.Score)
            .ThenBy(x => x.Match.Contact["name"]?.ToString(), StringComparer.CurrentCultureIgnoreCase).ToList();
        var shown = ranked.Where(x => x.Tier == 1).Take(query.Limit).Concat(ranked.Where(x => x.Tier == 2).Take(query.Limit)).ToList();
        var withPages = await PagesAsync(actor, ai, shown.Select(x => x.Match).ToList(), [.. relations.Keys], ct);
        return new PeopleResult(view with { Near = nearRefs }, context, organization, minLevel, meaning,
            withPages.Where(x => shown.First(y => y.Match.ContactId == x.ContactId).Tier == 1).ToArray(),
            withPages.Where(x => shown.First(y => y.Match.ContactId == x.ContactId).Tier == 2).ToArray(),
            nearRefs, [], ranked.Count, Facets(organizations));
    }

    /// <summary>No topic named: the people by name, function or organization, each once with their best topic.</summary>
    private async Task<PeopleResult> ByNameAsync(UserAccount actor, bool ai, bool admin, string[] words, int minLevel, FindPeople query, CancellationToken ct)
    {
        var plainWords = words.Select(w => new string(w.Where(char.IsLetterOrDigit).ToArray())).Where(w => w.Length > 0).ToArray();
        if (plainWords.Length == 0)
        {
            return new PeopleResult(null, null, null, minLevel, null, [], [], [], [], 0, []);
        }
        var people = await LiveAsync(actor, await store.ContactsByNameAsync(plainWords, ct), ct);
        var summaries = (people.Count == 0 ? [] : await store.SummariesAsync(actor, admin, ai, people.Keys.ToArray(), null, ct)).ToLookup(x => x.ContactId);
        var organizations = new Dictionary<string, int>(StringComparer.CurrentCultureIgnoreCase);
        var found = new List<PersonMatch>();
        foreach (var (id, contact) in people)
        {
            var best = summaries[id].Select(x => SkillsHandler.View(x, admin, 0)).Where(SkillsHandler.Shown).OrderByDescending(x => x.Rank).FirstOrDefault();
            var org = contact["organization"]?.ToString();
            if (org is { Length: > 0 }) organizations[org] = organizations.GetValueOrDefault(org) + 1;
            if (query.Organization is { Length: > 0 } wanted && !string.Equals(org, wanted, StringComparison.CurrentCultureIgnoreCase)
                || minLevel > 0 && (best?.Level ?? 0) < minLevel)
            {
                continue;
            }
            found.Add(new PersonMatch(id, contact, Account(contact), best, "name", null, null, best?.Rank ?? 0, false, []));
        }
        var ranked = found.OrderBy(x => x.Contact["name"]?.ToString(), StringComparer.CurrentCultureIgnoreCase).ToList();
        return new PeopleResult(null, null, null, minLevel, null, [], [], [], ranked.Take(query.Limit).ToArray(), ranked.Count, Facets(organizations));
    }

    public async Task<SkillMap> Handle(GetSkillMap query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        var ai = Ai(query.AiScopeOnly);
        var people = await LiveAsync(actor, await store.RecordedAsync(actor, null, true, ct), ct);
        if (query.Organization is { Length: > 0 } wanted)
        {
            people = people.Where(x => string.Equals(x.Value["organization"]?.ToString(), wanted, StringComparison.CurrentCultureIgnoreCase)).ToDictionary();
        }
        var admin = await AdminAsync(actor, ct);
        var views = people.Count == 0 ? [] : (await store.SummariesAsync(actor, admin, ai, people.Keys.ToArray(), null, ct))
            .Select(x => (x.ContactId, View: SkillsHandler.View(x, admin, 0))).Where(x => SkillsHandler.Shown(x.View) && (x.View.Level ?? 0) >= query.MinLevel).ToList();
        // A topic counts a person once, in general or in a product; a product counts who knows it or something in it (plan §2.4).
        var byTopic = views.Select(x => (x.ContactId, Tag: x.View.TagId))
            .Concat(views.Where(x => x.View.ContextId is not null).Select(x => (x.ContactId, Tag: x.View.ContextId!.Value)))
            .Distinct().GroupBy(x => x.Tag).ToDictionary(x => x.Key, x => x.Select(y => y.ContactId).ToHashSet());
        var refs = (await store.TopicRefsAsync(actor, ai, byTopic.Keys.ToArray(), ct)).ToDictionary(x => x.Id);
        var categories = await store.CategoriesAsync(ct);
        var order = categories.Select((x, i) => (x.Id, i)).ToDictionary(x => x.Id, x => x.i);
        var clusters = byTopic.Where(x => refs.ContainsKey(x.Key)).GroupBy(x => refs[x.Key].CategoryId)
            .Select(group => new SkillCluster(group.Key, group.SelectMany(x => x.Value).Distinct().Count(),
                group.Select(x => refs[x.Key] with { People = x.Value.Count }).OrderByDescending(x => x.People)
                    .ThenBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).ToArray()))
            .OrderBy(x => x.CategoryId is null).ThenByDescending(x => x.People).ThenBy(x => x.CategoryId is { } id ? order.GetValueOrDefault(id) : 0).ToArray();
        return new SkillMap(categories, clusters);
    }

    /// <summary>A topic for its dock: aliases, category, links and its neighbours by meaning from 0.70 on.</summary>
    public async Task<TopicView> Handle(GetTopic query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        var ai = Ai(query.AiScopeOnly);
        if (await store.TopicAsync(actor, ai, query.TagId, ct) is not { } topic)
        {
            throw new ApiException(404, "Téma nebylo nalezeno.", "topic_missing");
        }
        if (await store.ActiveGenerationAsync(ct) is not { } generation)
        {
            return topic with { Near = [] };
        }
        var near = (await store.NeighborsAsync(generation, [topic.Id], SkillRanking.Suggestion, ct)).GroupBy(x => x.NeighborId).ToDictionary(x => x.Key, x => x.Max(n => n.Similarity));
        var refs = await store.TopicRefsAsync(actor, ai, near.Keys.ToArray(), ct);
        return topic with { Near = refs.Select(x => new NearTopic(x.Id, x.Name, x.People, Math.Round(near[x.Id], 2), x.CategoryId)).OrderByDescending(x => x.Similarity).ToArray() };
    }

    /// <summary>The live contacts the reader may read with a record in the topics (or, as a product, in it).</summary>
    private async Task<Dictionary<Guid, JsonObject>> PeopleAsync(UserAccount actor, Guid[] tags, bool asProduct, CancellationToken ct)
        => await LiveAsync(actor, await store.RecordedAsync(actor, tags, asProduct, ct), ct);

    private async Task<Dictionary<Guid, JsonObject>> LiveAsync(UserAccount actor, IReadOnlyCollection<Guid> ids, CancellationToken ct)
        => ids.Count == 0 ? [] : (await directory.LiveAsync(actor, ids.ToArray(), ct)).Values.Where(x => x is { State: "ok", ContactId: not null, Contact: not null })
            .DistinctBy(x => x.ContactId).ToDictionary(x => x.ContactId!.Value, x => x.Contact!);

    /// <summary>Up to three readable pages of the matched topics each person wrote or is mentioned on (Shoda s dotazem).</summary>
    private async Task<List<PersonMatch>> PagesAsync(UserAccount actor, bool ai, List<PersonMatch> matches, Guid[] tags, CancellationToken ct)
    {
        if (matches.Count == 0)
        {
            return matches;
        }
        var evidence = (await store.EvidenceAsync(actor, ai, matches.Select(x => x.ContactId).ToArray(), tags, "", ct)).ToLookup(x => x.ContactId);
        return matches.Select(x => x with
        {
            Pages = evidence[x.ContactId].Where(e => e.TagId == x.Skill!.TagId || e.TagId == x.Skill.ContextId).DistinctBy(e => e.PageId).Take(MaxPages)
                .Select(e => new EvidencePage(e.PageId, e.Title, e.SpaceName)).ToArray()
        }).ToList();
    }

    /// <summary>The organization a query names (a word of five letters or more that begins a found person's organization word by its stem):
    /// its people come first (plan §4.1).</summary>
    private static string? Organization(string[] words, IEnumerable<JsonObject> people)
    {
        var asked = words.Where(w => w.Length >= 5).ToArray();
        if (asked.Length == 0)
        {
            return null;
        }
        return people.Select(x => x["organization"]?.ToString()).Where(x => x is { Length: > 0 })
            .FirstOrDefault(org => SkillRanking.Words(SkillRanking.Plain(org)).Any(w => w.Length >= 5 && asked.Any(q => q.StartsWith(SkillRanking.Stem(w), StringComparison.Ordinal)
                || w.StartsWith(SkillRanking.Stem(q), StringComparison.Ordinal))));
    }

    private static IReadOnlyList<Facet> Facets(Dictionary<string, int> counts)
        => counts.OrderByDescending(x => x.Value).ThenBy(x => x.Key, StringComparer.CurrentCultureIgnoreCase).Take(20).Select(x => new Facet(x.Key, x.Value)).ToArray();

    /// <summary>A colleague (the contact of an account), not an external contact.</summary>
    private static bool Account(JsonObject contact) => contact["directoryId"]?.ToString() is { Length: > 0 };

    private async Task<bool> AdminAsync(UserAccount actor, CancellationToken ct)
        => channel.Current is { ApiTokenId: null, IsAiBound: false } && await store.IsWikiAdminAsync(actor, ct);

    private bool Ai(bool requested) => requested || channel.Current.IsAiBound;
}
