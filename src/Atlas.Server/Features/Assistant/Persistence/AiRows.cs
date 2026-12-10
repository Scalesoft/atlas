using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Assistant.Persistence;

/// <summary>One proposal of an agent's write tools (migration 2026101630); its JSON columns as the text they hold.</summary>
public class AiToolProposal
{
    public virtual Guid Id { get; set; }
    public virtual Guid MessageId { get; set; }
    public virtual Guid ConversationId { get; set; }
    public virtual string Tool { get; set; } = "";
    public virtual string Arguments { get; set; } = "{}";
    public virtual string Items { get; set; } = "[]";
    public virtual string State { get; set; } = AiProposalState.Pending;
    public virtual string? Results { get; set; }
    public virtual DateTime CreatedAt { get; set; }
    public virtual DateTime ExpiresAt { get; set; }
    public virtual DateTime? DecidedAt { get; set; }
}

public sealed class AiToolProposalMap : ClassMapping<AiToolProposal>
{
    public AiToolProposalMap()
    {
        Table("`AiToolProposal`");
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.MessageId);
        Property(x => x.ConversationId);
        Property(x => x.Tool);
        Property(x => x.Arguments, m => m.Type<Platform.Persistence.JsonbText>());
        Property(x => x.Items, m => m.Type<Platform.Persistence.JsonbText>());
        Property(x => x.State);
        Property(x => x.Results, m => m.Type<Platform.Persistence.JsonbText>());
        Property(x => x.CreatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ExpiresAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.DecidedAt, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}

/// <summary>A conversation's owner, read-only: ConversationStore writes conversations (persistence batch 9 core).</summary>
public class AiConversationOwner
{
    public virtual Guid Id { get; set; }
    public virtual Guid OwnerId { get; set; }
}

public sealed class AiConversationOwnerMap : ClassMapping<AiConversationOwner>
{
    public AiConversationOwnerMap()
    {
        Table("`AiConversation`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.OwnerId);
    }
}

/// <summary>What feedback reads of a message, read-only: ConversationStore writes messages (persistence batch 9 core).</summary>
public class AiMessageHead
{
    public virtual Guid Id { get; set; }
    public virtual Guid ConversationId { get; set; }
    public virtual short Ordinal { get; set; }
    public virtual string Role { get; set; } = "";
    public virtual string? State { get; set; }
    public virtual string? Task { get; set; }
    public virtual string? Question { get; set; }
    public virtual Guid? ScopeSpaceId { get; set; }
    public virtual Guid? ScopePageId { get; set; }
    public virtual string? PromptVersion { get; set; }
    public virtual Guid? ProfileRevisionId { get; set; }
}

public sealed class AiMessageHeadMap : ClassMapping<AiMessageHead>
{
    public AiMessageHeadMap()
    {
        Table("`AiMessage`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.ConversationId);
        Property(x => x.Ordinal);
        Property(x => x.Role);
        Property(x => x.State);
        Property(x => x.Task);
        Property(x => x.Question, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.ScopeSpaceId);
        Property(x => x.ScopePageId);
        Property(x => x.PromptVersion);
        Property(x => x.ProfileRevisionId);
    }
}

/// <summary>A person's feedback on an answer, read-only here: AiFeedbackStore.SaveAsync upserts it.</summary>
public class AiFeedbackRow
{
    public virtual Guid Id { get; set; }
    public virtual Guid? MessageId { get; set; }
    public virtual string Rating { get; set; } = "";
    public virtual string? Reason { get; set; }
}

public sealed class AiFeedbackRowMap : ClassMapping<AiFeedbackRow>
{
    public AiFeedbackRowMap()
    {
        Table("`AiFeedback`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.MessageId);
        Property(x => x.Rating);
        Property(x => x.Reason);
    }
}
