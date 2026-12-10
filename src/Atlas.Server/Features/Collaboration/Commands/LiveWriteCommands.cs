using NHibernate.Linq;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Features.Mcp;
using Atlas.Server.Features.PersonalApi.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Collaboration.Commands;

/// <summary>A page's live generation as a live write sees it (3.6-H); <see cref="Page"/> is null without a collaboration row, and also when
/// the actor may not edit the page or, for an MCP tool (<paramref name="Mcp"/>), its space is out of AI: the write then runs as today and its
/// handler refuses it before anything touches the live document.</summary>
public sealed record GetLiveWritePage(Guid PageId, bool Mcp = false);
public sealed record LiveWritePage(Guid Generation, long Sequence, long LastSavedSequence, int Version, string Title, Guid RevisionId);
public sealed record LiveWritePageResult(LiveWritePage? Page);

/// <summary>Who an agent writes for: the account's name and stamp, and the personal API token's name.</summary>
public sealed record GetLiveWriteAgent(Guid AccountId, Guid? TokenId);
public sealed record LiveWriteAgent(string Name, string? SecurityStamp, string? TokenName);

/// <summary>The live update of a write is appended: its sequence is saved and its revision is the live document's base from now on.</summary>
public sealed record MarkLiveWriteSaved(Guid PageId, Guid Generation, long Sequence, Guid RevisionId);

/// <summary>The fallback of a live write that could not be appended: today's reset to the write's revision, unless another write reset
/// <paramref name="Generation"/> meanwhile (its new generation may already hold what people typed since).</summary>
public sealed record ResetLiveWrite(Guid PageId, Guid RevisionId, Guid Generation);

/// <summary>Whether a revision a live write saved was committed.</summary>
public sealed record LiveWriteRevisionExists(Guid RevisionId);
public sealed record LiveWriteRevision(bool Exists);

public sealed class LiveWriteCommandsHandler(ISession session, CollaborationCheckpoints checkpoints, PageGate gate, McpVisibility visibility)
{
    public async Task<LiveWritePageResult> Handle(GetLiveWritePage query, CancellationToken ct)
    {
        if ((await gate.ReadAsync(query.PageId, AccessOperation.EditContent, ct)).State != PageOpeningState.Open
            || query.Mcp && !(await visibility.PagesInScopeAsync([query.PageId], ct)).Contains(query.PageId))
        {
            return new LiveWritePageResult(null);
        }
        var page = await (from c in session.Query<PageCollaboration>()
                join p in session.Query<Page>() on c.PageId equals p.Id
                join r in session.Query<PageRevision>() on p.Id equals r.PageId
                where c.PageId == query.PageId && r.ActiveTo == null
                select new LiveWritePage(c.Generation, c.Sequence, c.LastSavedSequence ?? 0, p.Version, r.Title, r.Id))
            .SingleOrDefaultAsync(ct);
        return new LiveWritePageResult(page);
    }

    public async Task<LiveWriteAgent> Handle(GetLiveWriteAgent query, CancellationToken ct)
    {
        var account = await session.GetAsync<UserAccount>(query.AccountId, ct) ?? throw new ApiException(401, "Přihlášení vypršelo.");
        var token = query.TokenId is { } id ? await session.GetAsync<PersonalApiToken>(id, ct) : null;
        return new LiveWriteAgent(account.DisplayName, account.SecurityStamp, token?.Name);
    }

    public async Task Handle(MarkLiveWriteSaved command, CancellationToken ct)
    {
        await session.Query<PageCollaboration>()
            .Where(x => x.PageId == command.PageId && x.Generation == command.Generation && x.Sequence == command.Sequence)
            .UpdateBuilder().Set(x => x.LastSavedSequence, command.Sequence).Set(x => x.BaseRevisionId, command.RevisionId)
            .Set(x => x.UpdatedAt, DateTime.UtcNow).UpdateAsync(ct);
    }

    public async Task Handle(ResetLiveWrite command, CancellationToken ct)
    {
        var page = await session.GetForUpdateAsync<Page>(command.PageId, ct);
        var revision = await session.GetAsync<PageRevision>(command.RevisionId, ct);
        if (page is not null && revision is not null && (await session.GetAsync<PageCollaboration>(page.Id, ct))?.Generation == command.Generation)
        {
            await checkpoints.ResetAsync(page, revision, ct);
        }
    }

    public async Task<LiveWriteRevision> Handle(LiveWriteRevisionExists query, CancellationToken ct)
        => new(await session.GetAsync<PageRevision>(query.RevisionId, ct) is not null);
}
