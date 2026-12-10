using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging.Abstractions;
using NHibernate.Linq;
using Npgsql;
using NpgsqlTypes;
using Xunit;

namespace Atlas.Server.Tests.Platform;

/// <summary>
/// A list of ids is one uuid[] parameter (the dialect's any_uuid, <c>column = ANY(?)</c>) in LINQ, QueryOver and SQL text alike:
/// PostgreSQL takes at most 65,535 parameters per statement, and the statement keeps one shape whatever the number of ids.
/// </summary>
public sealed partial class UuidArrayTests
{
    [PostgreSqlFact]
    public async Task A_list_of_ids_is_one_uuid_array_parameter_in_LINQ_QueryOver_and_SQL_and_stays_indexable()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_uuid_array_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        var users = Enumerable.Range(0, 3).Select(i => new UserAccount { Id = Guid.NewGuid(), Username = "uuids" + i, DisplayName = "Uuids" }).ToArray();
        using (var seed = database.OpenSession())
        using (var seedTransaction = seed.BeginTransaction())
        {
            foreach (var user in users)
            {
                await seed.SaveAsync(user);
            }
            await seedTransaction.CommitAsync();
        }
        var many = Enumerable.Range(0, 70_000).Select(_ => Guid.NewGuid()).Append(users[1].Id).Append(users[2].Id).ToArray();
        using var session = database.OpenSession();
        using var transaction = session.BeginTransaction();
        var reads = new (string Name, Func<Guid[], Task<IList<Guid>>> Read)[]
        {
            ("LINQ", async ids => await session.Query<UserAccount>().Where(u => Uuids.In(u.Id, ids)).Select(u => u.Id).ToListAsync()),
            ("QueryOver", async ids => await session.QueryOver<UserAccount>().Where(new UuidIn(nameof(UserAccount.Id), ids)).Select(u => u.Id).ListAsync<Guid>()),
            ("SQL", async ids => await session.CreateSQLQuery("""SELECT "Id" FROM "UserAccount" WHERE "Id" = ANY(:ids)""").SetParameter("ids", ids).ListAsync<Guid>()),
        };
        foreach (var (name, read) in reads)
        {
            using var recording = SqlRecording.Start();
            Assert.Empty(await read([]));
            Assert.Equal([users[0].Id], await read([users[0].Id]));
            Assert.Equal(new[] { users[1].Id, users[2].Id }.Order(), (await read(many)).Order());
            Assert.Equal(3, recording.Statements.Count);
            foreach (var sql in recording.Statements)
            {
                Assert.True(Parameter().Matches(sql).Select(m => m.Value).Distinct().Count() == 1, $"{name}: not one parameter in {sql}");
                Assert.DoesNotContain("string_to_array", sql, StringComparison.Ordinal);
            }
            // Indexable: with sequential scans off the primary key answers a small list.
            Assert.Contains("Index", await ExplainAsync(session, recording.Statements[1], [users[0].Id]), StringComparison.Ordinal);
        }
        // An array in Contains is still a list of parameters, not one uuid[]: the Guid[] type does not change LINQ's IN.
        using (var contains = SqlRecording.Start())
        {
            Assert.Equal(2, (await session.Query<UserAccount>().Where(u => new[] { users[0].Id, users[1].Id }.Contains(u.Id)).ToListAsync()).Count);
            Assert.Equal(2, Parameter().Matches(Assert.Single(contains.Statements)).Select(m => m.Value).Distinct().Count());
        }
        // A new uuid is drawn by the database for each row, not once by the client (CollaborationCheckpoints.ResetAllAsync).
        var seeded = users.Select(x => x.Id).ToArray();
        var drawn = await session.Query<UserAccount>().Where(u => Uuids.In(u.Id, seeded)).Select(u => Uuids.Random()).ToListAsync();
        Assert.Equal(3, drawn.Distinct().Count(id => id != Guid.Empty));
        await transaction.RollbackAsync();
    }

    [Fact]
    public void The_parameter_is_bound_as_uuid_array_not_as_text()
    {
        using var command = new NpgsqlCommand();
        command.Parameters.Add(new NpgsqlParameter());
        var ids = new List<Guid> { Guid.NewGuid() };
        UuidArray.Type.NullSafeSet(command, ids, 0, null!);
        var parameter = (NpgsqlParameter)command.Parameters[0];
        Assert.Equal(NpgsqlDbType.Array | NpgsqlDbType.Uuid, parameter.NpgsqlDbType);
        Assert.Equal(ids, (Guid[])parameter.Value!);
    }

    private static async Task<string> ExplainAsync(NHibernate.ISession session, string sql, Guid[] ids)
    {
        var connection = (NpgsqlConnection)session.Connection;
        await using (var off = new NpgsqlCommand("SET LOCAL enable_seqscan = off", connection))
        {
            await off.ExecuteNonQueryAsync();
        }
        await using var explain = new NpgsqlCommand("EXPLAIN " + sql, connection);
        var name = Parameter().Match(sql).Value;
        explain.Parameters.Add(new NpgsqlParameter { ParameterName = name.StartsWith('$') ? null : name[1..], NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Uuid, Value = ids });
        var plan = new List<string>();
        await using var reader = await explain.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            plan.Add(reader.GetString(0));
        }
        return string.Join("\n", plan);
    }

    // A positional $n or a named :name placeholder (not a ::cast).
    [GeneratedRegex(@"\$\d+|(?<![:\w]):[A-Za-z_]\w*")]
    private static partial Regex Parameter();
}
