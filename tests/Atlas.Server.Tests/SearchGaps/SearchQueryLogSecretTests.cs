using Atlas.Server.Features.SearchGaps;
using Atlas.Server.Tests.Platform;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Atlas.Server.Tests.SearchGaps;

/// <summary>The query log's HMAC secret: made on first use, kept while the keyring unprotects it, replaced once it no longer can.
/// The secret is one row of the installation, so the test has a database of its own.</summary>
public sealed class SearchQueryLogSecretTests
{
    [PostgreSqlFact]
    public async Task The_secret_is_made_once_kept_and_replaced_when_the_keyring_is_lost()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_query_log_key_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        var keyring = new EphemeralDataProtectionProvider().CreateProtector("test");
        async Task<(byte[] Secret, bool Replaced)> SecretAsync(IDataProtector protector)
        {
            using var session = database.OpenSession();
            using var transaction = session.BeginTransaction();
            var result = await new SearchGapStore(session).SecretAsync(protector, CancellationToken.None);
            await transaction.CommitAsync();
            return result;
        }

        var made = await SecretAsync(keyring);
        Assert.Equal((32, false), (made.Secret.Length, made.Replaced));
        Assert.Equal(made.Secret, (await SecretAsync(keyring)).Secret);

        var lost = new EphemeralDataProtectionProvider().CreateProtector("test");
        var replaced = await SecretAsync(lost);
        Assert.True(replaced.Replaced);
        Assert.NotEqual(made.Secret, replaced.Secret);
        var kept = await SecretAsync(lost);
        Assert.False(kept.Replaced);
        Assert.Equal(replaced.Secret, kept.Secret);
    }
}
