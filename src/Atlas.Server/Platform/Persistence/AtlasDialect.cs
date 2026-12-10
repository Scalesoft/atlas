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

    /// <summary>The continuous percentile p of the values (<see cref="DatabaseAggregates"/>; DialectFunctionTests).</summary>
    public const string Percentile = "percentile";

    /// <summary>The UTC calendar day of a timestamptz, whatever the session's time zone.</summary>
    public const string UtcDay = "utc_day";

    /// <summary>The seconds from the first timestamp to the second, fractions included.</summary>
    public const string SecondsBetween = "seconds_between";

    public AtlasDialect()
    {
        RegisterFunction(AnyUuid, new SQLFunctionTemplate(NHibernateUtil.Boolean, "(?1 = ANY(?2))"));
        // Contentious case 7 (plan § 11): an ordered-set aggregate, a UTC day and a duration have no plain function form.
        RegisterFunction(Percentile, new SQLFunctionTemplate(NHibernateUtil.Double, "percentile_cont(?1) WITHIN GROUP (ORDER BY ?2)"));
        // The midnight of the day as a timestamp: Npgsql reads a date column as DateOnly, which NHibernate's date type cannot take.
        RegisterFunction(UtcDay, new SQLFunctionTemplate(NHibernateUtil.DateTime, "date_trunc('day', ?1 AT TIME ZONE 'UTC')"));
        RegisterFunction(SecondsBetween, new SQLFunctionTemplate(NHibernateUtil.Double, "extract(epoch FROM ?2 - ?1)"));
        // The wall clock and the statement's clock (DatabaseTime); current_timestamp is NHibernate's own (now()).
        RegisterFunction("clock_timestamp", new NoArgSQLFunction("clock_timestamp", NHibernateUtil.UtcDateTime, true));
        RegisterFunction("statement_timestamp", new NoArgSQLFunction("statement_timestamp", NHibernateUtil.UtcDateTime, true));
        // Text search in criteria: a position without LIKE wildcards (AccessQuery), and accent-folded matching (AdministrationReads).
        RegisterFunction("strpos", new StandardSQLFunction("strpos", NHibernateUtil.Int32));
        RegisterFunction("unaccent", new StandardSQLFunction("public.unaccent", NHibernateUtil.String));
        // The bytes of a text (the backup's content budget).
        RegisterFunction("octet_length", new StandardSQLFunction("octet_length", NHibernateUtil.Int64));
        // A new uuid per row (Uuids.Random; UuidArrayTests).
        RegisterFunction("gen_random_uuid", new NoArgSQLFunction("gen_random_uuid", NHibernateUtil.Guid, true));
    }
}
