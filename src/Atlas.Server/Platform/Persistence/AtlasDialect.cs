using NHibernate;
using NHibernate.Dialect;
using NHibernate.Dialect.Function;

namespace Atlas.Server.Platform.Persistence;

/// <summary>
/// The PostgreSQL dialect with the operators Atlas queries through LINQ and QueryOver, each a real operator with its test
/// (docs/persistence-queryover-plan.md § 4.2).
/// </summary>
public sealed class AtlasDialect : PostgreSQL83Dialect
{
    /// <summary><c>column = ANY(ids)</c> over one uuid[] parameter (<see cref="Uuids"/>; UuidArrayTests).</summary>
    public const string AnyUuid = "any_uuid";

    public AtlasDialect()
    {
        RegisterFunction(AnyUuid, new SQLFunctionTemplate(NHibernateUtil.Boolean, "(?1 = ANY(?2))"));
        // The wall clock and the statement's clock (DatabaseTime); current_timestamp is NHibernate's own (now()).
        RegisterFunction("clock_timestamp", new NoArgSQLFunction("clock_timestamp", NHibernateUtil.UtcDateTime, true));
        RegisterFunction("statement_timestamp", new NoArgSQLFunction("statement_timestamp", NHibernateUtil.UtcDateTime, true));
        // Text search in criteria: a position without LIKE wildcards (AccessQuery), and accent-folded matching (AdministrationReads).
        RegisterFunction("strpos", new StandardSQLFunction("strpos", NHibernateUtil.Int32));
        RegisterFunction("unaccent", new StandardSQLFunction("public.unaccent", NHibernateUtil.String));
    }
}
