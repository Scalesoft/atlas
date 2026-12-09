using Atlas.Server.Features.Auth.Commands;
using Atlas.Server.Features.Auth.Contracts;
using Atlas.Server.Features.Auth.Queries;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Auth;

public sealed class ReleaseNotesSeenTests
{
    /// <summary>„Co je nového“: a new account has seen nothing (the shell records the running release without the notice), a seen
    /// release is the account's, not the device's, and only a released version is recorded.</summary>
    [PostgreSqlFact]
    public async Task The_seen_release_is_kept_per_account_and_only_a_release_is_accepted()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_release_notes_");
        var user = await host.SeedUserAsync("reader");
        var other = await host.SeedUserAsync("other");
        host.Actor.Current = user;
        Assert.Null((await host.InvokeAsync<UserDto>(new GetCurrentUser())).ReleaseNotesSeen);

        await host.InvokeAsync(new MarkReleaseNotesSeen("3.5.0"));
        Assert.Equal("3.5.0", (await host.InvokeAsync<UserDto>(new GetCurrentUser())).ReleaseNotesSeen);
        await host.InvokeAsync(new MarkReleaseNotesSeen("3.5.1"));
        Assert.Equal("3.5.1", (await host.InvokeAsync<UserDto>(new GetCurrentUser())).ReleaseNotesSeen);

        foreach (var version in new[] { "3.6.0-dev", "3.6.0+abc", "", "3.6.0\n", null! })
        {
            var refused = await Assert.ThrowsAsync<ApiException>(() => host.InvokeAsync(new MarkReleaseNotesSeen(version)));
            Assert.Equal(400, refused.Status);
        }
        Assert.Equal("3.5.1", (await host.InvokeAsync<UserDto>(new GetCurrentUser())).ReleaseNotesSeen);

        host.Actor.Current = other;
        Assert.Null((await host.InvokeAsync<UserDto>(new GetCurrentUser())).ReleaseNotesSeen);
    }

    /// <summary>The first seen release of an account from two devices at once: the second request waits for the first one's
    /// commit (the account's key is locked before the read), then changes the row the first one inserted; without the lock both would
    /// insert, and the second commit would fail on the primary key.</summary>
    [PostgreSqlFact]
    public async Task A_second_first_write_of_one_account_waits_for_the_first_and_changes_its_row()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_release_notes_");
        var user = await host.SeedUserAsync("parallel");
        using var first = host.OpenSession();
        using var firstTransaction = first.BeginTransaction();
        await new MarkReleaseNotesSeenHandler(first, new Actor(user)).Handle(new MarkReleaseNotesSeen("3.5.1"), CancellationToken.None);
        await first.FlushAsync();
        using var second = host.OpenSession();
        using var secondTransaction = second.BeginTransaction();
        var waiting = Task.Run(async () =>
        {
            await new MarkReleaseNotesSeenHandler(second, new Actor(user)).Handle(new MarkReleaseNotesSeen("3.5.2"), CancellationToken.None);
            await secondTransaction.CommitAsync();
        });
        // Wait until the second request waits on the account's key: without the lock it would never wait there and this would time out.
        using (var probe = host.OpenSession())
        {
            var deadline = DateTime.UtcNow.AddSeconds(30);
            while (await probe.CreateSQLQuery("""
                    SELECT count(*) FROM pg_locks l WHERE l.locktype = 'advisory' AND NOT l.granted
                    AND ((CAST(l.classid AS bigint) << 32) | CAST(l.objid AS bigint)) = hashtextextended(:key, 812)
                    """).SetParameter("key", $"release-notes:{user.Id:D}").UniqueResultAsync<long>() == 0)
            {
                Assert.True(DateTime.UtcNow < deadline, "the second request never waited on the account's key");
                Assert.False(waiting.IsCompleted);
                await Task.Delay(20);
            }
        }
        await firstTransaction.CommitAsync();
        await waiting;

        using var read = host.OpenSession();
        Assert.Equal(["3.5.2"], await read.CreateSQLQuery("""SELECT "SeenVersion" FROM "UserReleaseNotes" WHERE "UserId" = :user""")
            .SetParameter("user", user.Id).ListAsync<string>());
    }

    private sealed class Actor(UserAccount account) : ICurrentActor
    {
        public Task<UserAccount> RequireAsync(CancellationToken ct) => Task.FromResult(account);

        public ClaimedActor Claimed() => new(account.Id, account.SecurityStamp);
    }
}
