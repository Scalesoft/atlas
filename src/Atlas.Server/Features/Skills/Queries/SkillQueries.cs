namespace Atlas.Server.Features.Skills.Queries;

// Mapa znalostí: the reads (docs/skills-design.md); their results are in SkillContracts.

/// <summary>What one person (a directory contact) knows, as the reader may see it.</summary>
public sealed record GetContactSkills(Guid ContactId, bool AiScopeOnly = false);

/// <summary>Who knows a topic: <paramref name="Context"/> (a space, a tag or an organization, „Orion“) narrows the pages that count and
/// ranks its people first; <paramref name="Role"/> filters by the contact's function.</summary>
public sealed record FindExperts(string Topic, string? Context = null, string? Role = null, int Limit = 10, bool AiScopeOnly = false);

/// <summary>Who knows what as a graph, optionally only the topics of readable pages of one space.</summary>
/// <param name="ContactId">Only this person and the topics the reader may see of them (their profile).</param>
public sealed record GetSkillGraph(Guid? SpaceId = null, bool AiScopeOnly = false, Guid? ContactId = null);

/// <summary>Topics by part of a name or an alias, the closest first (the exact one, a prefix, then similar spellings).</summary>
public sealed record SuggestTopics(string? Query, bool AiScopeOnly = false);

/// <summary>People by knowledge (plan §4.1–4.2): <paramref name="Q"/> names a topic (with a product, an organization, „expert“) or a person;
/// <paramref name="TopicId"/> asks for one topic (its dock). <see cref="Semantic"/>: the query's vector, made by the endpoint for a reader
/// with AI on; without it no topic is found by meaning.</summary>
public sealed record FindPeople(string? Q, int MinLevel = 0, string? Organization = null, int Limit = 50, bool AiScopeOnly = false, Guid? TopicId = null)
{
    public Atlas.Server.Features.Search.Domain.SemanticQuery? Semantic { get; init; }
}

/// <summary>The knowledge clusters by category (Knihovna → Lidé with an empty search).</summary>
public sealed record GetSkillMap(string? Organization = null, int MinLevel = 0, bool AiScopeOnly = false);

/// <summary>One topic with its category, links and neighbours by meaning (the topic dock).</summary>
public sealed record GetTopic(Guid TagId, bool AiScopeOnly = false);

/// <summary>The categories of topics in their order.</summary>
public sealed record GetTopicCategories;
