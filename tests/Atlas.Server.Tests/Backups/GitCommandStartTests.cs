using System.ComponentModel;
using Atlas.Server.Features.Backups.Git;
using Xunit;

namespace Atlas.Server.Tests.Backups;

/// <summary>A program that does not start is reported as missing only when its file is missing; the system refusing a new process (a full
/// machine: commit, memory, handles) says so with its code.</summary>
public sealed class GitCommandStartTests
{
    [Fact]
    public async Task A_missing_program_is_reported_as_missing()
    {
        var command = new GitCommand(Path.GetTempPath(), new Dictionary<string, string>());
        var error = await Assert.ThrowsAsync<GitException>(() =>
            command.RunAsync("atlas-no-such-program-" + Guid.NewGuid().ToString("N"), [], null, null, true, CancellationToken.None));
        Assert.Contains("není na serveru dostupný", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void A_refused_start_names_the_system_error_instead_of_a_missing_program()
    {
        var error = GitCommand.StartFailure("git", new Win32Exception(1455));
        Assert.DoesNotContain("není na serveru dostupný", error.Message, StringComparison.Ordinal);
        Assert.Contains("1455", error.Message, StringComparison.Ordinal);
    }
}
