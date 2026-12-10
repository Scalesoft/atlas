using Atlas.Server.Features.Administration.Contracts;
using Atlas.Server.Features.Administration.Domain;
using NHibernate;
using NHibernate.Criterion;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Administration.Queries;

public sealed class ListGroupMembersHandler
{
    private readonly ISession m_session;
    private readonly AdministrationAccess m_access;

    public ListGroupMembersHandler(ISession session, AdministrationAccess access)
    {
        m_session = session;
        m_access = access;
    }

    public async Task<IReadOnlyList<GroupMemberSummary>> Handle(ListGroupMembers query, CancellationToken ct)
    {
        await m_access.RequireWikiAdminAsync(ct);
        await AdministrationReads.GroupAsync(m_session, query.GroupId, ct);
        GroupMember member = null!;
        UserAccount account = null!;
        GroupMemberView row = null!;
        var rows = m_session.QueryOver(() => member).JoinEntityAlias(() => account, () => account.Id == member.UserId, NHibernate.SqlCommand.JoinType.InnerJoin)
            .Where(() => member.GroupId == query.GroupId && member.ActiveTo == null);
        if (AdministrationReads.Search(query.Search, nameof(account)) is { } match) rows = rows.And(match);
        var members = await rows
            .SelectList(list => list
                .Select(() => member.Id).WithAlias(() => row.Id)
                .Select(() => member.GroupId).WithAlias(() => row.GroupId)
                .Select(() => account.Id).WithAlias(() => row.UserId)
                .Select(() => account.Username).WithAlias(() => row.Username)
                .Select(() => account.DisplayName).WithAlias(() => row.DisplayName)
                .Select(() => account.IsActive).WithAlias(() => row.IsActive)
                .Select(() => member.ActiveFrom).WithAlias(() => row.ActiveFrom))
            .TransformUsing(NHibernate.Transform.Transformers.AliasToBean<GroupMemberView>())
            .OrderBy(() => account.DisplayName).Asc
            .ThenBy(() => account.Id).Asc
            .Skip(Math.Max(0, query.Offset))
            .Take(AdministrationReads.PageLimit)
            .ListAsync<GroupMemberView>(ct);
        return members.Select(x => x.ToSummary()).ToArray();
    }
}
