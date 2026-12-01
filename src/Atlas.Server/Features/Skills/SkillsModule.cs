using Atlas.Server.Features.Skills.Commands;
using Atlas.Server.Features.Skills.Queries;
using Atlas.Server.Features.ApiActivity;
using Atlas.Server.Features.PersonalApi;
using FluentMigrator;
using Atlas.Server.Features.Search.Contracts;
using Atlas.Server.Features.Search.Domain;
using Atlas.Server.Platform.Jobs;
using Wolverine;

namespace Atlas.Server.Features.Skills;

[Migration(2026112310, "Kdo co umí: topic aliases, merges and links, people's skill ratings")]
public sealed class SkillsMigration() : EmbeddedSchemaMigration("2026112310_skills.sql");

[Migration(2026120130, "Znalosti 5.3: topic categories, an optional level, knowledge in a product, the topic index")]
public sealed class SkillCategoriesMigration() : EmbeddedSchemaMigration("2026120130_skills_categories_context.sql");

/// <summary>Mapa znalostí (docs/skills-design.md): the web's routes and, for AI parity, the same under /api/v1 (reads with the read scope,
/// rating, merging and linking with the write scope: they change what other readers see at once).</summary>
public static class SkillsModule
{
    public static IServiceCollection AddSkills(this IServiceCollection services) => services.AddScoped<SkillStore>().AddJob<TopicIndexJob>();

    public static void MapSkills(this WebApplication app)
    {
        Map(app.MapGroup("/api").RequireAuthorization(), false);
        Map(app.MapGroup("/api/v1").WithGroupName("v1").RequireAuthorization(PersonalApiEndpoints.ReadPolicy).RequireRateLimiting("personal-api"), true);
    }

    private static void Map(RouteGroupBuilder group, bool personalApi)
    {
        var read = group.MapGet("/contacts/{id:guid}/skills", async (Guid id, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<ContactSkills>(new GetContactSkills(id), ct)))
            .Produces<ContactSkills>().ProducesProblem(404)
            .WithSummary("What a person (a directory contact) knows as the reader may see it: per topic the score 1-5 (own shared estimate and the " +
                "colleagues' average from 3 ratings on), the reader's own rating, signed ratings, notes and how many readable pages of the topic the person wrote.");
        var rate = group.MapPut("/contacts/{id:guid}/skills", async (Guid id, RateSkillRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<ContactSkills>(new RateSkill(id, request), ct)))
            .Produces<ContactSkills>().ProducesProblem(400).ProducesProblem(404)
            .WithSummary("Rate a person in a topic named by text (an existing topic, its alias or another spelling of it, else a new one): level 1-5 or null " +
                "to remove, visibility private | shared (anonymous) | signed, an optional note. Others see it at once.");
        var experts = group.MapGet("/skills/experts", async (string topic, string? context, string? role, int? limit, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<ExpertList>(new FindExperts(topic, context, role, limit ?? 10), ct)))
            .Produces<ExpertList>().ProducesProblem(400).RequireRateLimiting("search")
            .WithSummary("Who knows a topic (and its narrower topics): people by score and readable pages of the topic they wrote or are mentioned on; " +
                "context (a space, a tag or an organization) ranks its people first, role filters by the contact's function. Also similar topics.");
        var topics = group.MapGet("/skills/topics", async (string? q, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<TopicSuggestions>(new SuggestTopics(q), ct)))
            .Produces<TopicSuggestions>().RequireRateLimiting("search")
            .WithSummary("Topics by part of a name or alias, the closest first, each with how many people know it.");
        var merge = group.MapPost("/skills/topics/{id:guid}/merge", async (Guid id, MergeTopicsRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<TopicView>(new MergeTopics(id, request.IntoId), ct)))
            .Produces<TopicView>().ProducesProblem(400).ProducesProblem(404)
            .WithSummary("Merge a topic into another: its name becomes an alias, its ratings, links and page tags move. Cannot be undone by a call.");
        var link = group.MapPut("/skills/topics/{id:guid}/parents", async (Guid id, LinkTopicsRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<TopicView>(new LinkTopics(id, request.ParentId, request.Remove, request.Kind ?? "part_of"), ct)))
            .Produces<TopicView>().ProducesProblem(400).ProducesProblem(404)
            .WithSummary("Make a topic part of a broader one (kind part_of, C# of .NET) or related to another (kind related), or with remove not any more.");
        var graph = group.MapGet("/skills/graph", async (Guid? spaceId, Guid? contactId, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<SkillGraph>(new GetSkillGraph(spaceId, ContactId: contactId), ct)))
            .Produces<SkillGraph>().RequireRateLimiting("search")
            .WithSummary("Who knows what as a graph: people and the topics they know (the level the reader may see), and the topics' part_of and related links; spaceId keeps the topics of that space's pages; contactId keeps one person (their profile).");
        var save = group.MapPut("/contacts/{id:guid}/skills/batch", async (Guid id, SaveSkillsRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<ContactSkills>(new SaveSkills(id, request), ct)))
            .Produces<ContactSkills>().ProducesProblem(400).ProducesProblem(404)
            .WithSummary("Save several of the reader's records of a person at once (one transaction): each a topic by text, optionally in a product " +
                "(context, a topic by text), a level 1-5 or null (recorded without a level), a note and the visibility, or remove. An unchanged record keeps its date.");
        var people = group.MapGet("/skills/people", async (string? q, Guid? topicId, int? minLevel, string? organization, int? limit, ISemanticQuery semantic,
                IMessageBus bus, CancellationToken ct) =>
            {
                var query = new FindPeople(q, minLevel ?? 0, organization, limit ?? 50, TopicId: topicId);
                // The query's vector (a topic by meaning) before the handler, outside its transaction, with the search's key and cache: the
                // palette's search has usually embedded the same text already. Null for a reader with AI off.
                var vector = topicId is null && q is { Length: >= 3 } ? await semantic.TryEmbedAsync(q, new SearchOptions(), true, 0, ct) : null;
                return Results.Ok(await bus.InvokeAsync<PeopleResult>(query with { Semantic = vector }, ct));
            })
            .Produces<PeopleResult>().ProducesProblem(400).RequireRateLimiting("interactive-search")
            .WithSummary("People by knowledge: the topic the query names (a name, an alias, another spelling, a Czech word form, or by meaning), a product " +
                "beside it, an organization and „expert“; the people who know the topic or a narrower one, then those of a broader or related topic, each " +
                "with the matched skill, its score and readable pages; without a topic the people by name, function or organization with their best topic.");
        var map = group.MapGet("/skills/map", async (string? organization, int? minLevel, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<SkillMap>(new GetSkillMap(organization, minLevel ?? 0), ct)))
            .Produces<SkillMap>().RequireRateLimiting("search")
            .WithSummary("Knowledge clusters: per topic category the people who know one of its topics and its topics with how many people know each.");
        var topic = group.MapGet("/skills/topics/{id:guid}", async (Guid id, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<TopicView>(new GetTopic(id), ct)))
            .Produces<TopicView>().ProducesProblem(404)
            .WithSummary("A topic: aliases, category (own or inherited), broader, narrower and related topics, and the topics near it by meaning.");
        var categories = group.MapGet("/skills/categories", async (IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new GetTopicCategories(), ct)))
            .Produces<IReadOnlyList<TopicCategoryView>>().WithSummary("The categories of topics in their order.");
        var addCategory = group.MapPost("/skills/categories", async (TopicCategoryRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new SaveTopicCategory(null, request), ct)))
            .Produces<IReadOnlyList<TopicCategoryView>>().ProducesProblem(400).ProducesProblem(403).WithSummary("Add a category of topics (a wiki admin).");
        var changeCategory = group.MapPut("/skills/categories/{id:guid}", async (Guid id, TopicCategoryRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new SaveTopicCategory(id, request), ct)))
            .Produces<IReadOnlyList<TopicCategoryView>>().ProducesProblem(400).ProducesProblem(403).ProducesProblem(404).WithSummary("Change a category of topics (a wiki admin).");
        var deleteCategory = group.MapDelete("/skills/categories/{id:guid}", async (Guid id, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<IReadOnlyList<TopicCategoryView>>(new DeleteTopicCategory(id), ct)))
            .Produces<IReadOnlyList<TopicCategoryView>>().ProducesProblem(403).ProducesProblem(404)
            .WithSummary("Remove a category of topics (a wiki admin); its topics inherit again or are without one.");
        var categorize = group.MapPut("/skills/topics/{id:guid}/category", async (Guid id, CategorizeTopicRequest request, IMessageBus bus, CancellationToken ct)
                => Results.Ok(await bus.InvokeAsync<TopicView>(new CategorizeTopic(id, request.CategoryId), ct)))
            .Produces<TopicView>().ProducesProblem(404).WithSummary("Put a topic in a category, or with null take its own category away.");
        if (!personalApi)
        {
            return;
        }
        save.WithName("SaveSkills").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.SkillRate);
        people.WithName("FindPeople");
        map.WithName("GetSkillMap");
        topic.WithName("GetTopic");
        categories.WithName("GetTopicCategories");
        addCategory.WithName("AddTopicCategory").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicCategory);
        changeCategory.WithName("ChangeTopicCategory").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicCategory);
        deleteCategory.WithName("DeleteTopicCategory").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicCategory);
        categorize.WithName("CategorizeTopic").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicCategorize);
        read.WithName("GetContactSkills");
        experts.WithName("FindExperts");
        topics.WithName("SuggestTopics");
        graph.WithName("GetSkillGraph");
        rate.WithName("RateSkill").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.SkillRate);
        merge.WithName("MergeTopics").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicMerge);
        link.WithName("LinkTopics").RequireAuthorization(PersonalApiEndpoints.WritePolicy).AuditApiWrite(ApiOperations.TopicLink);
    }
}
