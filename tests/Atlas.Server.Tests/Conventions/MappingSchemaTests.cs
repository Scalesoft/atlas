using System.Data;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.Logging.Abstractions;
using NHibernate.Persister.Entity;
using NHibernate.Type;
using Npgsql;
using Xunit;

namespace Atlas.Server.Tests.Conventions;

/// <summary>
/// Every mapped column exists in the migrated schema with a type its NHibernate type reads and writes, and a column a non-nullable
/// value type maps is NOT NULL: a map that disagrees with its migration (a column retyped later, a typo) fails here, not on the first
/// load in production. One comparison of the mapping metadata against information_schema covers every map at once.
/// </summary>
public sealed class MappingSchemaTests
{
    /// <summary>PostgreSQL types (information_schema data_type) a column of each NHibernate SQL type may have.</summary>
    private static readonly Dictionary<DbType, string[]> Compatible = new()
    {
        [DbType.Guid] = ["uuid"],
        [DbType.String] = ["text", "character varying", "character", "jsonb", "json", "USER-DEFINED"],
        [DbType.AnsiString] = ["text", "character varying", "character"],
        [DbType.StringFixedLength] = ["text", "character varying", "character"],
        [DbType.Int64] = ["bigint"],
        [DbType.Int32] = ["integer"],
        [DbType.Int16] = ["smallint"],
        [DbType.Byte] = ["smallint"],
        [DbType.Boolean] = ["boolean"],
        [DbType.DateTime] = ["timestamp with time zone", "timestamp without time zone"],
        [DbType.DateTime2] = ["timestamp with time zone", "timestamp without time zone"],
        [DbType.DateTimeOffset] = ["timestamp with time zone"],
        [DbType.Date] = ["date"],
        [DbType.Time] = ["time without time zone"],
        [DbType.Binary] = ["bytea"],
        [DbType.Decimal] = ["numeric"],
        [DbType.Currency] = ["numeric"],
        [DbType.Double] = ["double precision"],
        [DbType.Single] = ["real"],
        // A custom type binds its own parameter (UuidArray, TextArray, JsonbText, vectors): an array, jsonb or an extension type.
        [DbType.Object] = ["ARRAY", "jsonb", "json", "USER-DEFINED", "text"],
    };

    /// <summary>Columns nullable on purpose though their property is not: a NULL never reaches a load.</summary>
    private static readonly Dictionary<string, string> NullableByDesign = new(StringComparer.Ordinal)
    {
        ["PageRevision.GroupId"] = "an installation restore brings older revisions without it and fills it by DataMigrations before any read (2026110630)",
        ["PageRevision.GroupStartedAt"] = "as GroupId",
    };

    [PostgreSqlFact]
    public async Task Every_mapped_column_exists_with_a_compatible_type_and_nullability()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_mapping_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        using var session = database.OpenSession();
        var factory = (NHibernate.Engine.ISessionFactoryImplementor)session.SessionFactory;

        var columns = new Dictionary<(string Table, string Column), (string Type, bool Nullable)>();
        await using (var connection = new NpgsqlConnection(schema.ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand("""
                SELECT c.table_name, c.column_name, c.data_type, c.is_nullable = 'YES' AND t.table_type = 'BASE TABLE'
                FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
                WHERE c.table_schema = current_schema()
                """, connection);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                columns[(reader.GetString(0), reader.GetString(1))] = (reader.GetString(2), reader.GetBoolean(3));
            }
        }

        var problems = new List<string>();
        var checkedColumns = 0;
        foreach (var persister in factory.GetAllClassMetadata().Values.OfType<AbstractEntityPersister>())
        {
            var table = Unquote(persister.TableName);
            if (persister.TableName.TrimStart().StartsWith('('))
            {
                continue; // a Subselect mapping has no table of its own
            }
            var entity = persister.EntityName.Split('.')[^1];
            // The property's own CLR type: NHibernate's type of a Guid? is the one of a Guid.
            Type? Clr(string? property) => property is null ? null : persister.MappedClass.GetProperty(property)?.PropertyType;
            void Check(string property, IType type, string[] names, Type? clr)
            {
                var sqlTypes = type.SqlTypes(factory);
                for (var i = 0; i < names.Length; i++)
                {
                    var column = Unquote(names[i]);
                    checkedColumns++;
                    if (!columns.TryGetValue((table, column), out var found))
                    {
                        problems.Add($"{entity}.{property}: no column {table}.{column}");
                        continue;
                    }
                    var dbType = sqlTypes[i].DbType;
                    if (!Compatible.TryGetValue(dbType, out var allowed) || !allowed.Contains(found.Type))
                    {
                        problems.Add($"{entity}.{property}: mapped as {dbType}, but {table}.{column} is {found.Type}");
                    }
                    // A view's columns all read as nullable: only a table's NOT NULL is known.
                    if (found.Nullable && names.Length == 1 && !NullableByDesign.ContainsKey($"{entity}.{property}") && clr is { IsValueType: true } && Nullable.GetUnderlyingType(clr) is null)
                    {
                        problems.Add($"{entity}.{property}: a {clr.Name} cannot hold a NULL of {table}.{column}");
                    }
                }
            }
            if (persister.IdentifierType is ComponentType key)
            {
                var keyColumns = persister.IdentifierColumnNames;
                for (int i = 0, at = 0; i < key.PropertyNames.Length; i++)
                {
                    var span = key.Subtypes[i].GetColumnSpan(factory);
                    Check(key.PropertyNames[i], key.Subtypes[i], keyColumns[at..(at + span)], Clr(key.PropertyNames[i]));
                    at += span;
                }
            }
            else
            {
                Check(persister.IdentifierPropertyName ?? "id", persister.IdentifierType, persister.IdentifierColumnNames, Clr(persister.IdentifierPropertyName));
            }
            for (var i = 0; i < persister.PropertyNames.Length; i++)
            {
                var names = persister.GetPropertyColumnNames(i);
                if (names is null || names.Length == 0 || persister.PropertyTypes[i].IsAssociationType && persister.PropertyTypes[i].IsCollectionType)
                {
                    continue; // a formula or a collection: no column of this table
                }
                Check(persister.PropertyNames[i], persister.PropertyTypes[i], names, Clr(persister.PropertyNames[i]));
            }
        }

        Assert.True(checkedColumns > 500, $"The comparison saw only {checkedColumns} mapped columns.");
        Assert.True(problems.Count == 0, string.Join("\n", problems.Distinct().Order(StringComparer.Ordinal)));
    }

    private static string Unquote(string name) => name.Trim().Trim('"', '`');
}
