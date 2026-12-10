using System.Data;
using System.Data.Common;
using NHibernate;
using NHibernate.Criterion;
using NHibernate.Engine;
using NHibernate.Linq;
using NHibernate.SqlCommand;
using NHibernate.SqlTypes;
using NHibernate.Type;
using NHibernate.UserTypes;
using Npgsql;
using NpgsqlTypes;

namespace Atlas.Server.Platform.Persistence;

/// <summary>
/// A list of ids as one uuid[] parameter, not one parameter per id: PostgreSQL takes at most 65,535 parameters per statement, and the
/// statement keeps one shape whatever the number of ids. In LINQ <see cref="In"/>, in QueryOver <see cref="UuidIn"/>, in SQL text
/// <c>"Id" = ANY(:ids)</c> with a Guid[] value.
/// </summary>
public static class Uuids
{
    /// <summary>The column is one of the ids (the dialect's <see cref="AtlasDialect.AnyUuid"/>).</summary>
    [LinqExtensionMethod(AtlasDialect.AnyUuid)]
    public static bool In(Guid column, Guid[] ids) => ids.Contains(column);

    /// <summary>A new random uuid drawn by the database for each row (gen_random_uuid), never once by the client.</summary>
    [LinqExtensionMethod("gen_random_uuid")]
    public static Guid Random() => throw new NotSupportedException("A database uuid is drawn in a query only.");
}

/// <summary>QueryOver's <see cref="Uuids.In"/>: the property is one of the ids, rendered by the dialect's operator.</summary>
public sealed class UuidIn(string property, IEnumerable<Guid> ids) : AbstractCriterion
{
    private readonly IProjection m_any = Projections.SqlFunction(AtlasDialect.AnyUuid, NHibernateUtil.Boolean,
        Projections.Property(property), Projections.Constant(ids.ToArray(), UuidArray.Type));

    public override SqlString ToSqlString(ICriteria criteria, ICriteriaQuery criteriaQuery)
        => SqlStringHelper.RemoveAsAliasesFromSql(m_any.ToSqlString(criteria, 0, criteriaQuery));

    public override TypedValue[] GetTypedValues(ICriteria criteria, ICriteriaQuery criteriaQuery) => m_any.GetTypedValues(criteria, criteriaQuery);

    public override IProjection[] GetProjections() => [m_any];

    public override string ToString() => m_any.ToString()!;
}

/// <summary>An array bound as one PostgreSQL array parameter of <typeparamref name="T"/> (NpgsqlDbType Array | the element's type).</summary>
public abstract class PostgresArray<T>(NpgsqlDbType element) : IUserType
{
    public SqlType[] SqlTypes => [new SqlType(DbType.Object)];

    public System.Type ReturnedType => typeof(T[]);

    public bool IsMutable => false;

    public void NullSafeSet(DbCommand cmd, object? value, int index, ISessionImplementor session)
    {
        var parameter = (NpgsqlParameter)cmd.Parameters[index];
        parameter.NpgsqlDbType = NpgsqlDbType.Array | element;
        parameter.Value = value is null ? DBNull.Value : ((IEnumerable<T>)value).ToArray();
    }

    public object? NullSafeGet(DbDataReader rs, string[] names, ISessionImplementor session, object owner)
        => rs.IsDBNull(rs.GetOrdinal(names[0])) ? null : (T[])rs[names[0]];

    public new bool Equals(object? x, object? y) => x is T[] a && y is T[] b ? a.SequenceEqual(b) : x is null && y is null;

    public int GetHashCode(object x) => ((T[])x).Aggregate(0, (hash, item) => HashCode.Combine(hash, item));

    public object DeepCopy(object value) => value is T[] items ? items.ToArray() : value;

    public object Replace(object original, object target, object owner) => original;

    public object Assemble(object cached, object owner) => cached;

    public object Disassemble(object value) => value;
}

/// <summary>Guid[] bound as uuid[] (NpgsqlDbType Array | Uuid), registered for Guid[] so LINQ and untyped parameters infer it.</summary>
public sealed class UuidArray() : PostgresArray<Guid>(NpgsqlDbType.Uuid)
{
    public static readonly IType Type = new CustomType(typeof(UuidArray), null);

    static UuidArray() => TypeFactory.RegisterType(typeof(Guid[]), Type, []);

    /// <summary>Registers the type before the session factory is built (runs the static constructor once).</summary>
    public static void Register()
    {
    }
}

/// <summary>string[] bound as text[] (NpgsqlDbType Array | Text), registered for string[] (text keys, such as a job's id).</summary>
public sealed class TextArray() : PostgresArray<string>(NpgsqlDbType.Text)
{
    public static readonly IType Type = new CustomType(typeof(TextArray), null);

    static TextArray() => TypeFactory.RegisterType(typeof(string[]), Type, []);

    /// <summary>Registers the type before the session factory is built (runs the static constructor once).</summary>
    public static void Register()
    {
    }
}
