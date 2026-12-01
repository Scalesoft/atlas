using Atlas.Server.Features.Skills.Commands;
using Atlas.Server.Features.Skills.Queries;
using Atlas.Server.Features.Contacts;
using Atlas.Server.Features.Contacts.Persistence;
using Atlas.Server.Features.PageTags;
using Atlas.Server.Features.PageTags.Domain;
using Atlas.Server.Features.PersonalLibrary.Domain;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Skills;

/// <summary>
/// Mapa znalostí (docs/skills-design.md): a person's topics, the rating, who knows a topic, merging and linking topics. Any signed-in reader may
/// rate any contact they may read and keep the topic catalog (owner decision 2026-11-23); the summary shows colleagues' ratings from
/// <see cref="Threshold"/> of them on, so nobody can tell who gave what, except a wiki admin, who sees every shared rating with its rater.
/// </summary>
public sealed class SkillsHandler(PersonalPageGuard guard, ContactDirectory directory, SkillStore store, PageTagStore tags, IAtlasLocks locks, IRequestChannel channel,
    IJobRequests jobs)
{
    /// <summary>The anonymity threshold K (owner decision 2026-11-23).</summary>
    public const int Threshold = 3;

    private const int MaxNote = 200;

    public async Task<ContactSkills> Handle(GetContactSkills query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        var (contactId, name, admin) = await ReadableAsync(actor, query.ContactId, ct);
        var summaries = await store.SummariesAsync(actor, admin, Ai(query.AiScopeOnly), [contactId], null, ct);
        var evidence = await store.EvidenceAsync(actor, Ai(query.AiScopeOnly), [contactId], null, "", ct);
        var counts = evidence.GroupBy(x => x.TagId).ToDictionary(x => x.Key, x => x.Select(e => e.PageId).Distinct().Count());
        var skills = summaries.Select(x => View(x, admin, counts.GetValueOrDefault(x.TagId))).Where(Shown)
            .OrderByDescending(x => x.Rank).ThenBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).ToArray();
        var self = await OwnContactAsync(actor, contactId, ct);
        // Suggestions only on one's own profile: topics of pages the person wrote, not rated yet, most pages first.
        var rated = skills.Select(x => x.TagId).ToHashSet();
        var suggested = self
            ? evidence.Where(x => !rated.Contains(x.TagId)).GroupBy(x => x.TagId)
                .Select(x => (Id: x.Key, Pages: x.Select(e => e.PageId).Distinct().Count())).OrderByDescending(x => x.Pages).Take(5).ToArray()
            : [];
        var suggestedTopics = new List<TopicRef>();
        foreach (var (id, pages) in suggested)
        {
            if (await store.TopicAsync(actor, Ai(query.AiScopeOnly), id, ct) is { } topic)
            {
                suggestedTopics.Add(new TopicRef(topic.Id, topic.Name, pages));
            }
        }
        // „Související témata“ (plan §4.4): the neighbours of the person's topics by meaning (from 0.80) not recorded yet, closest first.
        IReadOnlyList<TopicRef> related = [];
        if (self && skills.Length > 0 && await store.ActiveGenerationAsync(ct) is { } generation)
        {
            var near = (await store.NeighborsAsync(generation, skills.Select(x => x.TagId).Distinct().ToArray(), SkillRanking.Related, ct))
                .Where(x => !rated.Contains(x.NeighborId)).GroupBy(x => x.NeighborId).Select(x => (Id: x.Key, Similarity: x.Max(n => n.Similarity)))
                .OrderByDescending(x => x.Similarity).Take(5).ToArray();
            var refs = (await store.TopicRefsAsync(actor, Ai(query.AiScopeOnly), near.Select(x => x.Id).ToArray(), ct)).ToDictionary(x => x.Id);
            related = near.Where(x => refs.ContainsKey(x.Id)).Select(x => refs[x.Id]).ToArray();
        }
        return new ContactSkills(contactId, name, self, skills, suggestedTopics, self || await store.IsWikiAdminAsync(actor, ct), related);
    }

    /// <summary>5.1's one rating: a level 1–5 saves it, null removes it (with <see cref="RateSkillRequest.Everyone"/> for everyone).</summary>
    public async Task<ContactSkills> Handle(RateSkill command, CancellationToken ct)
    {
        var request = command.Request;
        if (!request.Everyone)
        {
            return await Handle(new SaveSkills(command.ContactId, new SaveSkillsRequest([new SkillItem(request.Topic, request.Level, request.Note, request.Visibility,
                request.Context, request.Level is null)])), ct);
        }
        var actor = await guard.LockIdentityAsync(null, false, ct);
        if (request.Level is not null)
        {
            throw new ApiException(400, "Pro všechny jde téma jen odebrat (level null).", "invalid_argument");
        }
        var (contactId, _, _) = await ReadableAsync(actor, command.ContactId, ct);
        // A topic on the person for everyone (a label anybody may put on anybody) goes when the person or a wiki admin says so.
        if (!await OwnContactAsync(actor, contactId, ct) && !await store.IsWikiAdminAsync(actor, ct))
        {
            throw new ApiException(403, "Téma pro všechny odebere jen sám člověk nebo správce wiki.", "forbidden");
        }
        await locks.AcquireAdvisoryAsync("atlas.tag:catalog", ct);
        var tagId = await TopicAsync(actor, request.Topic, ct);
        await store.RemoveTopicAsync(contactId, tagId, actor.Id, ct);
        return await Handle(new GetContactSkills(contactId), ct);
    }

    /// <summary>The editor's rows at once (plan §4.4), one transaction: a level is optional, an unchanged row keeps its date.</summary>
    public async Task<ContactSkills> Handle(SaveSkills command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        var items = command.Request.Items ?? [];
        if (items.Count is 0 or > 100)
        {
            throw new ApiException(400, "Uložit lze 1 až 100 znalostí najednou.", "invalid_argument");
        }
        foreach (var item in items)
        {
            if (item.Level is < 1 or > 5)
            {
                throw new ApiException(400, "Úroveň je 1 až 5, nebo žádná.", "invalid_argument");
            }
            if (item.Visibility is not (null or "private" or "shared" or "signed"))
            {
                throw new ApiException(400, "Viditelnost je private, shared nebo signed.", "invalid_argument");
            }
        }
        var (contactId, _, _) = await ReadableAsync(actor, command.ContactId, ct);
        var self = await OwnContactAsync(actor, contactId, ct);
        await locks.AcquireAdvisoryAsync("atlas.tag:catalog", ct);
        var changed = false;
        foreach (var item in items)
        {
            var tagId = await TopicAsync(actor, item.Topic, ct);
            Guid? context = null;
            if (TagNames.Normalize(item.Context, 48, true) is { Length: > 0 } product)
            {
                context = await TopicAsync(actor, product, ct);
                if (context == tagId)
                {
                    throw new ApiException(400, "Téma nemůže být samo svým produktem.", "invalid_argument");
                }
            }
            var note = TagNames.Normalize(item.Note, MaxNote, true) is { Length: > 0 } text ? text : null;
            // One's own record is not signed: the name is the person's anyway.
            var visibility = item.Visibility ?? "shared";
            if (self && visibility == "signed")
            {
                visibility = "shared";
            }
            changed |= await store.SaveAsync(contactId, tagId, context, actor.Id, item.Level, visibility, note, item.Remove, ct);
        }
        if (changed)
        {
            // A new topic needs its vector; the job embeds only topics whose text changed, so a request costs nothing otherwise.
            await jobs.RequestAsync(TopicIndexJob.JobId, "Zápis znalostí", ct: ct);
        }
        return await Handle(new GetContactSkills(contactId), ct);
    }

    /// <summary>The topic a text names: an existing one, an alias, another spelling, else a new one. Another spelling resolves to a tag the
    /// reader may know of only: a hidden one would confirm its name, so the typed one is its own topic. The caller holds the catalog lock.</summary>
    private async Task<Guid> TopicAsync(UserAccount actor, string? topic, CancellationToken ct)
    {
        var (name, normalized) = TagNames.Prepare([topic ?? ""]).Single();
        var tagId = await tags.ResolveAsync(name, normalized, actor, ct);
        return await store.VisibleAsync(actor, Ai(false), tagId, ct) ? tagId : await tags.CreateAsync(name, normalized, actor, ct);
    }

    public async Task<TopicSuggestions> Handle(SuggestTopics query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        return new TopicSuggestions(await store.SearchAsync(actor, Ai(query.AiScopeOnly), TagNames.Normalize(query.Query, 200, true), null, 10, ct));
    }

    public async Task<TopicView> Handle(MergeTopics command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        await locks.AcquireAdvisoryAsync("atlas.tag:catalog", ct);
        if (!await store.VisibleAsync(actor, Ai(false), command.TagId, ct) || !await store.VisibleAsync(actor, Ai(false), command.IntoId, ct))
        {
            throw new ApiException(404, "Téma nebylo nalezeno.", "topic_missing");
        }
        if (command.TagId == command.IntoId)
        {
            throw new ApiException(400, "Téma nelze sloučit samo se sebou.", "invalid_argument");
        }
        // A merge retags the pages of the merged topic: one on a page the reader may not edit (or, over MCP, of a space out of AI) is a wiki
        // admin's to merge, in the app, as page tags are a writer's.
        if (!await AdminAsync(actor, ct) && await store.TaggedBeyondAsync(actor, Ai(false), command.TagId, ct))
        {
            throw new ApiException(403, "Téma je i na stránkách, které nemůžete upravit; sloučí ho správce wiki.", "forbidden");
        }
        await store.MergeAsync(command.TagId, command.IntoId, actor.Id, ct);
        await jobs.RequestAsync(TopicIndexJob.JobId, "Sloučení témat", ct: ct);
        return (await store.TopicAsync(actor, Ai(false), command.IntoId, ct))!;
    }

    public async Task<TopicView> Handle(LinkTopics command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        await locks.AcquireAdvisoryAsync("atlas.tag:catalog", ct);
        if (!await store.VisibleAsync(actor, Ai(false), command.TagId, ct) || !await store.VisibleAsync(actor, Ai(false), command.ParentId, ct))
        {
            throw new ApiException(404, "Téma nebylo nalezeno.", "topic_missing");
        }
        if (command.Kind is not ("part_of" or "related"))
        {
            throw new ApiException(400, "Vazba je part_of (je součástí) nebo related (souvisí).", "invalid_argument");
        }
        if (command.TagId == command.ParentId)
        {
            throw new ApiException(400, "Téma nemůže souviset samo se sebou.", "invalid_argument");
        }
        if (!command.Remove && command.Kind == "part_of" && await store.WouldCycleAsync(command.TagId, command.ParentId, ct))
        {
            throw new ApiException(400, "Téma nemůže být součástí sebe ani svého podtématu.", "invalid_argument");
        }
        await store.LinkAsync(command.TagId, command.ParentId, command.Kind, command.Remove, actor.Id, ct);
        await jobs.RequestAsync(TopicIndexJob.JobId, "Vazba témat", ct: ct);
        return (await store.TopicAsync(actor, Ai(false), command.TagId, ct))!;
    }

    public async Task<IReadOnlyList<TopicCategoryView>> Handle(GetTopicCategories query, CancellationToken ct)
    {
        await guard.LockIdentityAsync(null, false, ct);
        return await store.CategoriesAsync(ct);
    }

    /// <summary>The wiki admin keeps the categories (plan §2.1).</summary>
    public async Task<IReadOnlyList<TopicCategoryView>> Handle(SaveTopicCategory command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        await RequireAdminAsync(actor, ct);
        if (command.Id is { } id && !(await store.CategoriesAsync(ct)).Any(x => x.Id == id))
        {
            throw new ApiException(404, "Kategorie nebyla nalezena.", "category_missing");
        }
        var request = command.Request;
        var name = TagNames.Normalize(request.Name, 48, false);
        if (!TopicCategories.Tones.Contains(request.Tone) || request.Icon is { Length: > 40 } || request.Order is < 0 or > 10_000)
        {
            throw new ApiException(400, "Kategorie má název do 48 znaků, barvu z nabídky a ikonu do 40 znaků.", "invalid_argument");
        }
        await store.SaveCategoryAsync(command.Id ?? Guid.CreateVersion7(), name, request.Tone, request.Icon, request.Order, actor.Id, ct);
        await jobs.RequestAsync(TopicIndexJob.JobId, "Kategorie témat", ct: ct);
        return await store.CategoriesAsync(ct);
    }

    public async Task<IReadOnlyList<TopicCategoryView>> Handle(DeleteTopicCategory command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        await RequireAdminAsync(actor, ct);
        // „Produkty a systémy“ gives a product its meaning (a topic named beside another): it stays, its name may change.
        if (command.Id == TopicCategories.Products)
        {
            throw new ApiException(400, "Kategorii produktů nelze smazat, jen přejmenovat.", "invalid_argument");
        }
        if (!await store.DeleteCategoryAsync(command.Id, ct))
        {
            throw new ApiException(404, "Kategorie nebyla nalezena.", "category_missing");
        }
        await jobs.RequestAsync(TopicIndexJob.JobId, "Kategorie témat", ct: ct);
        return await store.CategoriesAsync(ct);
    }

    /// <summary>Anybody signed in puts a topic they may know of in a category (plan §2.1); the web offers „Zpět“ with the one it had.</summary>
    public async Task<TopicView> Handle(CategorizeTopic command, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        await locks.AcquireAdvisoryAsync("atlas.tag:catalog", ct);
        if (!await store.VisibleAsync(actor, Ai(false), command.TagId, ct))
        {
            throw new ApiException(404, "Téma nebylo nalezeno.", "topic_missing");
        }
        if (command.CategoryId is { } category && !(await store.CategoriesAsync(ct)).Any(x => x.Id == category))
        {
            throw new ApiException(404, "Kategorie nebyla nalezena.", "category_missing");
        }
        await store.CategorizeAsync(command.TagId, command.CategoryId, ct);
        await jobs.RequestAsync(TopicIndexJob.JobId, "Kategorie tématu", ct: ct);
        return (await store.TopicAsync(actor, Ai(false), command.TagId, ct))!;
    }

    private async Task RequireAdminAsync(UserAccount actor, CancellationToken ct)
    {
        if (!await store.IsWikiAdminAsync(actor, ct))
        {
            throw new ApiException(403, "Kategorie témat spravuje správce wiki.", "forbidden");
        }
    }

    /// <summary>At most this many topics in the graph: the ones most people know.</summary>
    private const int GraphTopics = 60;

    public async Task<SkillGraph> Handle(GetSkillGraph query, CancellationToken ct)
    {
        var actor = await guard.LockIdentityAsync(null, false, ct);
        var pairs = await store.GraphPairsAsync(actor, Ai(query.AiScopeOnly), query.SpaceId, query.ContactId, ct);
        var live = await directory.LiveAsync(actor, pairs.Select(x => x.ContactId).Distinct().ToArray(), ct);
        var people = live.Values.Where(x => x is { State: "ok", ContactId: not null, Contact: not null }).DistinctBy(x => x.ContactId)
            .ToDictionary(x => x.ContactId!.Value, x => x.Contact!);
        var admin = await AdminAsync(actor, ct);
        var summaries = (people.Count == 0 ? [] : await store.SummariesAsync(actor, admin, Ai(query.AiScopeOnly), people.Keys.ToArray(), pairs.Select(x => x.TagId).Distinct().ToArray(), ct))
            .Where(x => Shown(View(x, admin, 0))).ToList();
        var byTopic = summaries.GroupBy(x => x.TagId).OrderByDescending(x => x.Select(y => y.ContactId).Distinct().Count()).ThenBy(x => x.First().Name, StringComparer.CurrentCultureIgnoreCase).ToArray();
        var kept = byTopic.Take(GraphTopics).ToArray();
        var keptPeople = kept.SelectMany(x => x).Select(x => x.ContactId).ToHashSet();
        var nodes = new List<SkillNode>();
        // One row per person, topic and product: a person counts once per topic, the general record first.
        nodes.AddRange(kept.Select(x => new SkillNode(x.Key, "topic", x.First().Name, People: x.Select(y => y.ContactId).Distinct().Count(), CategoryId: x.First().CategoryId)));
        nodes.AddRange(people.Where(x => keptPeople.Contains(x.Key)).Select(x => new SkillNode(x.Key, "person", x.Value["name"]?.ToString() ?? "",
            x.Value["title"]?.ToString(), x.Value["organization"]?.ToString())));
        var links = kept.SelectMany(x => x).OrderBy(x => x.ContextId is not null).DistinctBy(x => (x.ContactId, x.TagId)).Select(x => new SkillLink(x.ContactId, x.TagId, "skill", View(x, admin, 0) is var view ? view.Score ?? view.Mine : null)).ToList();
        links.AddRange((await store.RelationsAmongAsync(kept.Select(x => x.Key).ToArray(), ct)).Select(x => new SkillLink(x.TagId, x.ParentId, x.Kind)));
        return new SkillGraph(nodes, links, byTopic.Length > kept.Length);
    }

    /// <summary>The live contact the reader may read (a merge followed) and whether the reader is a wiki admin; else 404.</summary>
    private async Task<(Guid Id, string Name, bool Admin)> ReadableAsync(UserAccount actor, Guid contactId, CancellationToken ct)
    {
        var live = (await directory.LiveAsync(actor, [contactId], ct))[contactId];
        if (live is not { State: "ok", ContactId: { } id, Contact: { } contact })
        {
            throw new ApiException(404, "Kontakt nebyl nalezen.", "contact_missing");
        }
        return (id, contact["name"]?.ToString() ?? "", await AdminAsync(actor, ct));
    }

    /// <summary>Whether the reader sees every shared rating with its rater: a wiki admin, and only in the app. A token (/api/v1, MCP) and the
    /// assistant never get who gave what (the text may go to a model; atlas_find_experts promises it).</summary>
    private async Task<bool> AdminAsync(UserAccount actor, CancellationToken ct)
        => channel.Current is { ApiTokenId: null, IsAiBound: false } && await store.IsWikiAdminAsync(actor, ct);

    /// <summary>G5: MCP and the assistant see nothing of a space switched out of AI (RequestChannel.IsAiBound).</summary>
    private bool Ai(bool requested) => requested || channel.Current.IsAiBound;

    private Task<bool> OwnContactAsync(UserAccount actor, Guid contactId, CancellationToken ct) => store.IsOwnAsync(actor.Id, contactId, ct);

    internal static SkillView View(SkillStore.Summary x, bool admin, int evidence)
    {
        // The anonymous ratings (shared, of others than the reader, who knows their own) count only when there are none or Threshold of
        // them: beside the signed ones (listed with their levels) one or two could be worked out of an average. Else the signed ones alone.
        // Watched over time, an exact count and average would give away each new anonymous rating: a reader's number takes the anonymous
        // ratings by band only (SkillStore.Bands), so it moves when the count crosses into the next band, never by one rating inside it.
        var anonymous = admin || x.Anonymous is 0 or >= Threshold;
        var (peers, average) = admin ? (x.Peers, x.PeerAverage)
            : anonymous && x.Band > 0 ? (x.Signed + x.Band, ((x.SignedAverage ?? 0) * x.Signed + x.BandAverage!.Value * x.Band) / (x.Signed + x.Band))
            : (x.Signed, x.SignedAverage);
        var showPeers = admin && peers > 0 || peers >= Threshold;
        double? score = showPeers
            ? ((x.Self ?? 0) + average!.Value * peers) / (peers + (x.Self is null ? 0 : 1))
            : x.Self;
        var view = new SkillView(x.TagId, x.Name, score is { } value ? Math.Round(value, 1) : null, x.Self, x.SelfNote, showPeers ? peers : 0,
            !showPeers && x.Peers > 0, x.Mine, x.MyVisibility, x.MyNote, x.Raters, evidence, x.Group, showPeers && !admin && anonymous && x.Band > 0,
            x.ContextId, x.ContextName, x.CategoryId, x.UpdatedAt, x.SelfRecorded, x.MineRecorded);
        return view with { Rank = SkillRanking.Knowledge(view.Level, x.UpdatedAt, DateTime.UtcNow) };
    }

    /// <summary>A topic with something the reader may see: a number, the person's own estimate, the reader's rating or a named rater.
    /// One or two anonymous ratings alone list nothing: else anybody could put an unremovable label on anybody.</summary>
    internal static bool Shown(SkillView view) => view.Score is not null || view.Self is not null || view.SelfRecorded || view.MineRecorded || view.Raters.Count > 0;

    /// <summary>The fold of <see cref="SkillStore.Fold"/> for text in memory (role and context against a contact's fields, a query's key).</summary>
    public static string Folded(string? value) => SkillRanking.Key(SkillRanking.Plain(value));
}
