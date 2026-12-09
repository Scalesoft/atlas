using Atlas.Server.Features.Administration.Contracts;
using Atlas.Server.Features.Administration.Domain;
using Atlas.Server.Features.Administration.Queries;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Administration;

public sealed class AdministrationProjectionTests
{
    [PostgreSqlFact]
    public async Task Projections_expose_current_rows_with_resolved_names_and_UTC_versions()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_admin_views_");
        var admin = await host.SeedUserAsync("admin", isWikiAdmin: true);
        var member = await host.SeedUserAsync("member");
        var spaceId = await host.SeedSpaceAsync("Docs", (admin, SpaceRole.Admin));
        var groupId = Guid.NewGuid();
        await host.SeedAsync(async session =>
        {
            var engineering = new UserGroup { Id = groupId, Name = "Engineering" };
            await session.SaveAsync(engineering);
            await GroupHistory.RecordAsync(session, engineering, null, CancellationToken.None);
            await session.SaveAsync(new GroupMember { Id = Guid.NewGuid(), GroupId = groupId, UserId = member.Id, ActiveFrom = DateTime.UtcNow });
            await session.SaveAsync(new SpaceGrant { Id = Guid.NewGuid(), SpaceId = spaceId, GroupId = groupId, Role = 2, ActiveFrom = DateTime.UtcNow });
        });

        using var session = host.OpenSession();
        var user = await session.QueryOver<AdministrationUserView>().Where(x => x.Id == member.Id).SingleOrDefaultAsync();
        Assert.Equal(member.Username, user.Username);
        Assert.False(user.HasBuiltinCredential);
        Assert.Equal(DateTimeKind.Utc, user.ActiveFrom.Kind);
        Assert.Equal("external", user.ToSummary().Source);
        Assert.Equal("none", user.ToSummary().CredentialState);

        // Groups and members are projections of their handlers, not mapped views.
        host.Actor.Current = admin;
        var group = Assert.Single(await host.InvokeAsync<IReadOnlyList<GroupSummary>>(new ListGroups()), x => x.Id == groupId);
        Assert.Equal(("Engineering", "local", null), (group.Name, group.Source, group.HubUrl));

        var membership = Assert.Single(await host.InvokeAsync<IReadOnlyList<GroupMemberSummary>>(new ListGroupMembers(groupId)));
        Assert.Equal((member.Id, member.Username), (membership.Id, membership.Username));
        var joined = (await session.QueryOver<GroupMember>().Where(x => x.GroupId == groupId).SingleOrDefaultAsync()).ActiveFrom;
        Assert.Equal(AdministrationVersion.Format(DateTime.SpecifyKind(joined, DateTimeKind.Utc)), membership.Version);

        var grants = await session.QueryOver<SpaceGrantView>().Where(x => x.SpaceId == spaceId).ListAsync();
        Assert.Equal(2, grants.Count);
        Assert.Equal("Engineering", Assert.Single(grants, x => x.GroupId == groupId).Name);
        Assert.Equal("Writer", Assert.Single(grants, x => x.GroupId == groupId).ToSummary().Role);
        Assert.Equal(admin.DisplayName, Assert.Single(grants, x => x.UserId == admin.Id).Name);

        host.Actor.Current = member;
        var profile = await host.InvokeAsync<ProfileAccount>(new GetProfileAccount(null, null));
        Assert.Equal(member.DisplayName, profile.DisplayName);
        Assert.Null(profile.Email);
        Assert.Equal("external", profile.Source);
        Assert.Null(profile.LastSignInAt);
    }
}
