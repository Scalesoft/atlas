using System.Text.Json.Nodes;

namespace Atlas.Server.Features.Skills;

// Mapa znalostí (docs/skills-design.md): the reads and writes of people's topics. A topic is a page tag.

/// <summary><see cref="Moderate"/>: the reader may remove a topic from the person for everyone (the person or a wiki admin).
/// <see cref="Related"/>: on one's own profile, topics near one's topics by meaning not recorded yet („Související témata“, 5.3).</summary>
public sealed record ContactSkills(Guid ContactId, string Name, bool Self, IReadOnlyList<SkillView> Skills, IReadOnlyList<TopicRef> Suggested, bool Moderate = false,
    IReadOnlyList<TopicRef>? Related = null);

/// <summary>One topic of a person. <see cref="Score"/> 1–5 or null (nothing the reader may see as a number); <see cref="Peers"/> the
/// colleagues counted in it (0 below the threshold, also when one or two of them are anonymous beside signed ones; <see cref="FewPeers"/> then says some rated it); <see cref="Raters"/> the signed ratings,
/// for a wiki admin every shared one; <see cref="Evidence"/> the readable pages of the topic the person wrote or is mentioned on. <see cref="PeersAtLeast"/>: <see cref="Peers"/> counts
/// the anonymous ratings by band (SkillStore.Bands): at least this many colleagues.
/// <para>5.3 (docs/atlas-5.3-plan.md §2): <see cref="ContextId"/> and <see cref="ContextName"/> the product the knowledge is in (each product its
/// own skill), <see cref="CategoryId"/> the topic's category, <see cref="UpdatedAt"/> the newest date the reader may see, <see cref="SelfRecorded"/>
/// and <see cref="MineRecorded"/> a record without a level (no number, still a topic of the person), <see cref="Rank"/> the knowledge score
/// L × (0.5 + 0.5·e^(−months/24)) with L = 2 for a record without a level.</para></summary>
public sealed record SkillView(Guid TagId, string Name, double? Score, int? Self, string? SelfNote, int Peers, bool FewPeers, int? Mine, string? MyVisibility, string? MyNote,
    IReadOnlyList<SkillRater> Raters, int Evidence, string? Group = null, bool PeersAtLeast = false, Guid? ContextId = null, string? ContextName = null,
    Guid? CategoryId = null, DateTime? UpdatedAt = null, bool SelfRecorded = false, bool MineRecorded = false, double Rank = 0)
{
    /// <summary>The level the reader sees: the summary, else the person's own, else the signed records' levels (named beside the topic anyway,
    /// below the threshold too), else the reader's own; null for a record without one.</summary>
    public int? Level => (Score ?? Self ?? (Raters.Any(x => x.Level is not null) ? Raters.Where(x => x.Level is not null).Average(x => x.Level!.Value) : (double?)Mine)) is { } level
        ? (int)Math.Round(level, MidpointRounding.AwayFromZero) : null;
}

/// <summary><see cref="Level"/> null: recorded without a level.</summary>
public sealed record SkillRater(string Name, int? Level, string Visibility, string? Note);

/// <summary>The reader's rating of a person in a topic named by text (an existing topic, an alias or a new one); Level null removes it,
/// with <see cref="Everyone"/> the topic for everyone (the person or a wiki admin only). Visibility private (only the rater), shared
/// (anonymously in the summary) or signed (with the rater's name; one's own is shared). <see cref="Context"/>: the product, by text.</summary>
public sealed record RateSkillRequest(string Topic, int? Level, string? Visibility = null, string? Note = null, bool Everyone = false, string? Context = null);

/// <summary>One row of the knowledge editor (plan §4.4): a topic by text, optionally in a product (<see cref="Context"/>, by text), the level
/// 1–5 or null (recorded without one), a note and the visibility; <see cref="Remove"/> takes the reader's record away.</summary>
public sealed record SkillItem(string Topic, int? Level = null, string? Note = null, string? Visibility = null, string? Context = null, bool Remove = false);

/// <summary>The rows the editor changed, saved at once (one transaction); unchanged rows keep their date.</summary>
public sealed record SaveSkillsRequest(IReadOnlyList<SkillItem> Items);

/// <summary><see cref="SelfContactId"/>: the reader's own contact, for „Přidat sebe“ (null without one).
/// <see cref="Near"/>: the topics near it by meaning (5.3).</summary>
public sealed record ExpertList(TopicView? Topic, IReadOnlyList<TopicRef> Similar, IReadOnlyList<Expert> People, Guid? SelfContactId = null, IReadOnlyList<NearTopic>? Near = null);

/// <summary><see cref="CategoryId"/>: the topic's category, <see cref="CategoryInherited"/> from a broader topic (plan §2.1); <see cref="Near"/> its
/// neighbours by meaning from 0.70 on (only when asked for: the topic dock and the people search).</summary>
public sealed record TopicView(Guid Id, string Name, IReadOnlyList<string> Aliases, IReadOnlyList<TopicRef> Parents, IReadOnlyList<TopicRef> Children, IReadOnlyList<TopicRef>? Related = null,
    Guid? CategoryId = null, bool CategoryInherited = false, IReadOnlyList<NearTopic>? Near = null);

/// <summary>A topic near another by meaning (TopicNeighbor): from 0.80 its people are found too, from 0.70 it is a suggestion only.</summary>
public sealed record NearTopic(Guid Id, string Name, int People, double Similarity, Guid? CategoryId);

/// <summary>A category of topics (plan §2.1); <see cref="Tone"/> one of the page tag tones.</summary>
public sealed record TopicCategoryView(Guid Id, string Name, string Tone, string? Icon, int Order);

public sealed record TopicCategoryRequest(string Name, string Tone, string? Icon = null, int? Order = null);

/// <summary>The topic's own category, or null for none of its own (it inherits again or is „Nezařazeno“).</summary>
public sealed record CategorizeTopicRequest(Guid? CategoryId);

/// <summary>
/// People by knowledge (GET /skills/people, plan §4.1–4.2): what the query names (<see cref="Topic"/>, <see cref="Context"/> a product,
/// <see cref="Organization"/>, <see cref="MinLevel"/>, <see cref="Meaning"/> the similarity when the topic was found by meaning), the people
/// who know the topic itself or a narrower one (<see cref="Exact"/>) before those of a broader or related topic (<see cref="Related"/>),
/// <see cref="Near"/> the related topics, and without a topic the people by name, function or organization (<see cref="ByName"/>), each
/// with their best topic. <see cref="Total"/>: all found before the limit; <see cref="Organizations"/> the filter's choices with counts.
/// </summary>
public sealed record PeopleResult(TopicView? Topic, TopicRef? Context, string? Organization, int MinLevel, double? Meaning, IReadOnlyList<PersonMatch> Exact,
    IReadOnlyList<PersonMatch> Related, IReadOnlyList<NearTopic> Near, IReadOnlyList<PersonMatch> ByName, int Total, IReadOnlyList<Facet> Organizations);

/// <summary>
/// A person found by knowledge: the contact, the skill that matched (<see cref="Skill"/>, its topic may be narrower, broader or related:
/// <see cref="Relation"/> exact | narrower | broader | related, <see cref="Similarity"/> for related), the product of the skill and how close it
/// is to the asked one (<see cref="ContextSimilarity"/>, 1 the same, null none asked), the ranking <see cref="Score"/>, whether the person's
/// organization is the asked one, and up to three readable pages of the topic they wrote or are mentioned on.
/// </summary>
public sealed record PersonMatch(Guid ContactId, JsonObject Contact, bool Account, SkillView? Skill, string Relation, double? Similarity, double? ContextSimilarity,
    double Score, bool InContext, IReadOnlyList<EvidencePage> Pages);

public sealed record Facet(string Value, int Count);

/// <summary>Knowledge clusters (GET /skills/map, plan §4.2): per category (null: Nezařazeno) the people who know one of its topics and its
/// topics with how many people know each, most first.</summary>
public sealed record SkillMap(IReadOnlyList<TopicCategoryView> Categories, IReadOnlyList<SkillCluster> Clusters);

public sealed record SkillCluster(Guid? CategoryId, int People, IReadOnlyList<TopicRef> Topics);

/// <summary>Who knows what as a graph (skills spec §7): people and topics, person–topic links with the level the reader may see
/// (<see cref="SkillLink.Level"/> null below the anonymity threshold), topic–topic links part_of and related. <see cref="Truncated"/>: the
/// wiki has more than the graph shows (the topics most people know are kept).</summary>
public sealed record SkillGraph(IReadOnlyList<SkillNode> Nodes, IReadOnlyList<SkillLink> Links, bool Truncated);

/// <summary><see cref="Kind"/> person (Id the contact) or topic (Id the tag); <see cref="Organization"/> of a person, for the filter.</summary>
public sealed record SkillNode(Guid Id, string Kind, string Name, string? Title = null, string? Organization = null, int People = 0, Guid? CategoryId = null);

public sealed record SkillLink(Guid Source, Guid Target, string Kind, double? Level = null);

public sealed record TopicRef(Guid Id, string Name, int People, string? Matched = null, Guid? CategoryId = null);

/// <summary>A person for a topic: the directory contact, its skill in the topic (or <see cref="Via"/> a narrower one) and the pages of it.
/// <see cref="Relation"/>, <see cref="Similarity"/> and <see cref="Score"/> as in <see cref="PersonMatch"/> (5.3).</summary>
public sealed record Expert(Guid ContactId, JsonObject Contact, SkillView? Skill, string? Via, bool InContext, int Evidence, IReadOnlyList<EvidencePage> Pages,
    string? Relation = null, double? Similarity = null, double Score = 0);

public sealed record EvidencePage(Guid PageId, string Title, string SpaceName);

public sealed record TopicSuggestions(IReadOnlyList<TopicRef> Items);

public sealed record MergeTopicsRequest(Guid IntoId);

public sealed record LinkTopicsRequest(Guid ParentId, bool Remove = false, string? Kind = null);
