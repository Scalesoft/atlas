using Atlas.Server.Features.AccessAudit.Contracts;
using Atlas.Server.Features.AccessAudit.Queries;
using Xunit;

namespace Atlas.Server.Tests.PersonalApi;

public sealed class AccessAuditTests
{
    [PostgreSqlFact]
    public async Task Level_change_is_audited_as_changed()
    {
        await using var f = await PersonalApiFixture.CreateAsync();
        await f.SetLevel("write");
        await f.SetLevel("read");
        await f.SetLevel("none");
        var audit = await f.As<AccessAuditList>(f.Admin, new GetAccessAudit(null, 50, UserId: f.Owner.Id));
        var events = audit.Items.Where(x => x.Action.StartsWith("api_permission.", StringComparison.Ordinal)).Reverse().ToArray();
        Assert.Equal(["api_permission.enabled", "api_permission.changed", "api_permission.disabled"], events.Select(x => x.Action));
        Assert.Equal(["write", "read", "none"], events.Select(x => x.ApiLevel));
        Assert.Equal(new bool?[] { true, true, false }, events.Select(x => x.CanIssueTokens));
        Assert.All(events, x => Assert.Equal(f.Admin.Id, x.ActorId));
    }

    /// <summary>The own audit (Přístupy of one's own page): no admin needed, only the events about the caller, not those they made.</summary>
    [PostgreSqlFact]
    public async Task The_own_audit_lists_the_events_about_the_caller_only()
    {
        await using var f = await PersonalApiFixture.CreateAsync();
        await f.SetLevel("write");
        var mine = await f.As<AccessAuditList>(f.Owner, new GetAccessAudit(null, 50, Mine: true));
        Assert.Contains(mine.Items, x => x.Action == "api_permission.enabled" && x.ActorId == f.Admin.Id);
        Assert.All(mine.Items, x => Assert.Equal(f.Owner.Id, x.UserId));
        Assert.DoesNotContain((await f.As<AccessAuditList>(f.Admin, new GetAccessAudit(null, 50, Mine: true))).Items, x => x.UserId == f.Owner.Id);
    }
}
