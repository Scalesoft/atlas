namespace Atlas.Server.Features.Skills.Commands;

// Mapa znalostí: the writes (docs/skills-design.md); their requests and results are in SkillContracts.

public sealed record RateSkill(Guid ContactId, RateSkillRequest Request);

/// <summary>Merges topic <paramref name="TagId"/> into <paramref name="IntoId"/>: its name becomes an alias, its ratings and pages move.</summary>
public sealed record MergeTopics(Guid TagId, Guid IntoId);

/// <summary>Makes <paramref name="TagId"/> part of <paramref name="ParentId"/> (<paramref name="Kind"/> part_of) or related to it (related),
/// or (<paramref name="Remove"/>) not any more.</summary>
public sealed record LinkTopics(Guid TagId, Guid ParentId, bool Remove = false, string Kind = "part_of");

/// <summary>The knowledge editor's rows of one person at once (plan §4.4).</summary>
public sealed record SaveSkills(Guid ContactId, SaveSkillsRequest Request);

/// <summary>A category added (<paramref name="Id"/> null) or changed; the wiki admin's (plan §2.1).</summary>
public sealed record SaveTopicCategory(Guid? Id, TopicCategoryRequest Request);

/// <summary>A category removed; its topics are without one (they inherit again or are „Nezařazeno“).</summary>
public sealed record DeleteTopicCategory(Guid Id);

/// <summary>Puts a topic in a category (null: none of its own); anybody signed in (plan §2.1).</summary>
public sealed record CategorizeTopic(Guid TagId, Guid? CategoryId);
