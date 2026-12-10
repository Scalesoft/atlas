using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Assistant.Feedback;

/// <summary>The answer a person gives feedback on, found by its owner (anybody else's id is simply not found, 404, never 403).
/// <see cref="Question"/> is the question of the same turn and <see cref="SpaceId"/> the space it was asked in (its scope, else the
/// space of its page); both are only for the report and never leave the handler. <see cref="ToString"/> prints neither.</summary>
public sealed record AiOwnedAnswer(Guid MessageId, string State, string Task, string? PromptVersion, Guid? ProfileRevisionId,
    string? Question, Guid? SpaceId)
{
    public override string ToString() => $"AiOwnedAnswer({MessageId}, {State})";
}

public sealed record AiStoredFeedback(string Rating, string? Reason);

/// <summary>The only SQL of <c>AiFeedback</c> (migration 2026100710). The answer is looked up read-only; nothing here logs.</summary>
public sealed class AiFeedbackStore(ISession session)
{
    /// <summary>The owner's answer message (role assistant) with the question of its turn, or null.</summary>
    public async Task<AiOwnedAnswer?> OwnedAnswerAsync(Guid messageId, Guid ownerId, CancellationToken ct)
    {
        // Rare (a person rating an answer): the answer under its owner, then its turn's question and, scoped to a page, that page's space.
        Assistant.Persistence.AiMessageHead answer = null!;
        Assistant.Persistence.AiConversationOwner conversation = null!;
        var found = await session.QueryOver(() => answer)
            .JoinEntityAlias(() => conversation, () => conversation.Id == answer.ConversationId, NHibernate.SqlCommand.JoinType.InnerJoin)
            .Where(() => answer.Id == messageId && answer.Role == "assistant" && conversation.OwnerId == ownerId)
            .SingleOrDefaultAsync(ct);
        if (found is null)
        {
            return null;
        }
        var turn = (short)(found.Ordinal - 1);
        var question = await session.QueryOver<Assistant.Persistence.AiMessageHead>()
            .Where(q => q.ConversationId == found.ConversationId && q.Ordinal == turn && q.Role == "user").SingleOrDefaultAsync(ct);
        var space = question?.ScopeSpaceId ?? (question?.ScopePageId is { } page
            ? await session.QueryOver<Pages.Domain.Page>().Where(x => x.Id == page).Select(x => x.SpaceId).SingleOrDefaultAsync<Guid?>(ct)
            : null);
        return new AiOwnedAnswer(messageId, found.State!, found.Task!, found.PromptVersion, found.ProfileRevisionId, question?.Question, space);
    }

    /// <summary>One row per message: the first rating creates it, later ones overwrite rating, reason and note.</summary>
    public async Task SaveAsync(AiOwnedAnswer answer, string rating, string? reason, string? note, DateTime now, CancellationToken ct)
        => await session.CreateSQLQuery("""
            INSERT INTO "AiFeedback"("Id","MessageId","Task","PromptVersion","ProfileRevisionId","Rating","Reason","Note","CreatedAt","UpdatedAt")
            VALUES (:id,:message,:task,:prompt,:profile,:rating,:reason,:note,:now,:now)
            ON CONFLICT ("MessageId") WHERE "MessageId" IS NOT NULL
            DO UPDATE SET "Rating"=excluded."Rating","Reason"=excluded."Reason","Note"=excluded."Note","UpdatedAt"=excluded."UpdatedAt"
            """)
            .SetParameter("id", Guid.NewGuid()).SetParameter("message", answer.MessageId).SetParameter("task", answer.Task)
            .SetParameter("prompt", answer.PromptVersion, NHibernateUtil.String).SetParameter("profile", answer.ProfileRevisionId, NHibernateUtil.Guid)
            .SetParameter("rating", rating).SetParameter("reason", reason, NHibernateUtil.String).SetParameter("note", note, NHibernateUtil.String)
            .SetParameter("now", now, NHibernateUtil.UtcDateTime).ExecuteUpdateAsync(ct);

    public async Task<AiStoredFeedback?> GetAsync(Guid messageId, CancellationToken ct)
    {
        var stored = await session.QueryOver<Assistant.Persistence.AiFeedbackRow>().Where(x => x.MessageId == messageId).SingleOrDefaultAsync(ct);
        return stored is null ? null : new AiStoredFeedback(stored.Rating, stored.Reason);
    }
}
