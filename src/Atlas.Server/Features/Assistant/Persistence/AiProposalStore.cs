using System.Text;
using System.Text.Json;
using NHibernate;
using NHibernate.Linq;
using Atlas.Server.Features.Assistant.Contracts;
using Atlas.Server.Platform.Persistence;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Assistant.Persistence;

public static class AiProposalState
{
    public const string Pending = "pending";
    public const string Applying = "applying";
    public const string Applied = "applied";
    public const string Failed = "failed";
    public const string Declined = "declined";
    public const string Expired = "expired";
    public const string Superseded = "superseded";
}

/// <summary>The outcome of one item of a decided proposal: <c>applied</c>, <c>failed</c> (with the tool's error code) or <c>skipped</c>;
/// <see cref="PageId"/> the page a new draft became.</summary>
public sealed record AiProposalResult(int Index, string Status, string? Code = null, Guid? PageId = null);

/// <summary>One row of <c>AiToolProposal</c> (migration 2026101630). <see cref="Arguments"/> is the model's JSON object, printed nowhere.</summary>
public sealed record AiToolProposalRow(Guid Id, Guid MessageId, Guid ConversationId, string Tool, string Arguments, IReadOnlyList<AiProposalItemView> Items,
    string State, IReadOnlyList<AiProposalResult>? Results, DateTime CreatedAt, DateTime ExpiresAt, DateTime? DecidedAt)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(15);

    /// <summary>A pending proposal past its expiry reads as expired; the row says so only once somebody acts on it.</summary>
    public string EffectiveState(DateTime now) => State == AiProposalState.Pending && now >= ExpiresAt ? AiProposalState.Expired : State;

    public AiProposalView View(DateTime now)
    {
        var results = (Results ?? []).ToDictionary(result => result.Index);
        return new AiProposalView(Id, MessageId, Tool, EffectiveState(now), ExpiresAt, Items.Select(item => results.TryGetValue(item.Index, out var result)
            ? item with { Status = result.Status, Code = result.Code, PageId = result.PageId ?? item.PageId }
            : item).ToArray());
    }

    private bool PrintMembers(StringBuilder builder)
    {
        builder.Append("Id = ").Append(Id).Append(", Tool = ").Append(Tool).Append(", State = ").Append(State).Append(", Items = ").Append(Items.Count);
        return true;
    }
}

/// <summary>
/// The only SQL of proposals (spec §6.1). Like <see cref="ConversationStore"/>: native SQL, the caller owns the transaction, every
/// read takes the owner, so another person's proposal is simply not found (404). Nothing here logs.
/// </summary>
public sealed class AiProposalStore(ISession session, IAtlasLocks locks)
{
    private static readonly JsonSerializerOptions s_json = new(JsonSerializerDefaults.Web);

    public async Task InsertAsync(AiToolProposalRow row, CancellationToken ct)
    {
        await session.SaveAsync(new AiToolProposal
        {
            Id = row.Id, MessageId = row.MessageId, ConversationId = row.ConversationId, Tool = row.Tool, Arguments = row.Arguments,
            Items = JsonSerializer.Serialize(row.Items.Select(item => item with { Status = null, Code = null }), s_json), State = AiProposalState.Pending,
            CreatedAt = row.CreatedAt, ExpiresAt = row.ExpiresAt,
        }, ct);
        await session.FlushAsync(ct);
    }

    /// <summary>A new message closes the conversation's open proposal (spec §6.1 step 5): superseded, or expired when it already was.</summary>
    public async Task SupersedeAsync(Guid conversationId, DateTime now, CancellationToken ct)
        => await session.Query<AiToolProposal>().Where(p => p.ConversationId == conversationId && p.State == AiProposalState.Pending)
            .UpdateBuilder().Set(p => p.State, p => p.ExpiresAt <= now ? AiProposalState.Expired : AiProposalState.Superseded)
            .Set(p => p.DecidedAt, (DateTime?)now).UpdateAsync(ct);

    /// <summary>The owner's proposal, optionally under its decision lock; null when missing or somebody else's.</summary>
    public async Task<AiToolProposalRow?> OwnedAsync(Guid id, Guid ownerId, bool forUpdate, CancellationToken ct)
    {
        // Decisions on one proposal run one at a time; the state change itself is also a compare-and-set (MoveAsync).
        if (forUpdate) await locks.AcquireAdvisoryAsync($"ai-proposal:{id:N}", ct);
        AiToolProposal proposal = null!;
        AiConversationOwner conversation = null!;
        var found = await session.QueryOver(() => proposal)
            .JoinEntityAlias(() => conversation, () => conversation.Id == proposal.ConversationId, NHibernate.SqlCommand.JoinType.InnerJoin)
            .Where(() => proposal.Id == id && conversation.OwnerId == ownerId)
            .SingleOrDefaultAsync(ct);
        return found is null ? null : ToRow(found);
    }

    /// <summary>The proposals of these answers (the history of an agent turn).</summary>
    public async Task<IReadOnlyList<AiToolProposalRow>> ForMessagesAsync(IReadOnlyCollection<Guid> messageIds, CancellationToken ct)
        => messageIds.Count == 0
            ? []
            : (await session.QueryOver<AiToolProposal>().Where(new UuidIn(nameof(AiToolProposal.MessageId), messageIds.Distinct())).ListAsync(ct))
                .Select(ToRow).ToArray();

    /// <summary>Moves the proposal from <paramref name="from"/> to <paramref name="state"/>; false when it is no longer there.</summary>
    public async Task<bool> MoveAsync(Guid id, string from, string state, IReadOnlyList<AiProposalResult>? results, DateTime now, CancellationToken ct)
        => await session.Query<AiToolProposal>().Where(p => p.Id == id && p.State == from)
            .UpdateBuilder().Set(p => p.State, state).Set(p => p.Results, results is null ? null : JsonSerializer.Serialize(results, s_json))
            .Set(p => p.DecidedAt, p => p.DecidedAt ?? now).UpdateAsync(ct) == 1;

    private static AiToolProposalRow ToRow(AiToolProposal row) => new(row.Id, row.MessageId, row.ConversationId, row.Tool, row.Arguments,
        JsonSerializer.Deserialize<AiProposalItemView[]>(row.Items, s_json) ?? [], row.State,
        row.Results is { } results ? JsonSerializer.Deserialize<AiProposalResult[]>(results, s_json) : null, row.CreatedAt, row.ExpiresAt, row.DecidedAt);
}
