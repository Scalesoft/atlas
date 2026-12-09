using Atlas.Server.Features.PageAccess;
using Atlas.Server.Features.Pages.Commands;
using NHibernate.Linq;
using Xunit;

namespace Atlas.Server.Tests.Platform;

/// <summary>
/// Writes and checks that run on every request or page read cost one statement each, through mapped entities as through SQL text:
/// the revoked-session check of the authentication, the page opening's audit row and an access audit event. Neither flushes nor reads anything else.
/// </summary>
public sealed class HotPathStatementTests
{
    private const string Content = "{\"format\":\"atlas-rich\",\"version\":1,\"document\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\"}]}}";

    [PostgreSqlFact]
    public async Task The_revoked_session_check_the_page_opening_and_an_audit_event_are_one_statement_each()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_hot_path_");
        var reader = await host.SeedUserAsync("reader", isWikiAdmin: true);
        host.Actor.Current = reader;
        var spaceId = await host.SeedSpaceAsync("Hot path", (reader, SpaceRole.Admin));
        var page = await host.InvokeAsync<PageDto>(new CreatePage(new CreatePageRequest(spaceId, null, "Hot", Content, "Hot")));
        var revoked = Guid.NewGuid();
        await host.SeedAsync(session => session.CreateSQLQuery("""INSERT INTO "RevokedBrowserSession"("Id","UserId") VALUES (:id,:user)""")
            .SetParameter("id", revoked).SetParameter("user", reader.Id).ExecuteUpdateAsync());

        using var session = host.OpenSession();
        using var transaction = session.BeginTransaction();
        var account = await session.Query<UserAccountRevision>().Where(r => r.UserId == reader.Id && r.ActiveTo == null).Select(r => r.Id).SingleAsync();
        var revision = await session.Query<PageRevision>().Where(r => r.PageId == page.Id && r.ActiveTo == null).Select(r => r.Id).SingleAsync();
        using (var recording = SqlRecording.Start())
        {
            Assert.True(await BrowserSessionRevocations.IsRevokedAsync(session, revoked, CancellationToken.None));
            Assert.False(await BrowserSessionRevocations.IsRevokedAsync(session, Guid.NewGuid(), CancellationToken.None));
            await PageAccessAudit.RecordOpeningAsync(session, page.Id, revision, reader.Id, null, RequestChannel.Web, CancellationToken.None);
            await AccessAuditLog.RecordAsync(session, reader.Id, "credential.password_changed", AccessAuditLog.AccountRevision, account, CancellationToken.None);
            Assert.Equal(4, recording.Statements.Count);
        }
        var opened = await session.CreateSQLQuery("""
            SELECT "Action", "Channel" FROM "PageAccessEvent" WHERE "PageId" = :page AND "ActorId" = :actor ORDER BY "Id" DESC LIMIT 1
            """).SetParameter("page", page.Id).SetParameter("actor", reader.Id).UniqueResultAsync<object[]>();
        Assert.Equal(["page.opened", RequestChannel.Web.Code], opened);
        await transaction.RollbackAsync();
    }
}
