using NHibernate;
using NHibernate.Criterion;

namespace Atlas.Server.Platform.Persistence;

/// <summary>QueryOver projections of the dialect's percentile, UTC day and duration (AtlasDialect; DialectFunctionTests).</summary>
public static class DatabaseAggregates
{
    /// <summary>percentile_cont(p) of the values: the median at 0.5, interpolated between the two middle values of an even count; null
    /// over no rows.</summary>
    public static IProjection Percentile(double p, IProjection values)
    {
        if (p is < 0 or > 1 || double.IsNaN(p))
        {
            throw new ArgumentOutOfRangeException(nameof(p), p, "A percentile is between 0 and 1.");
        }
        return Projections.SqlFunction(AtlasDialect.Percentile, NHibernateUtil.Double, Projections.Constant(p, NHibernateUtil.Double), values);
    }

    /// <summary>The UTC calendar day of a timestamp, as its midnight.</summary>
    public static IProjection UtcDay(IProjection timestamp) => Projections.SqlFunction(AtlasDialect.UtcDay, NHibernateUtil.DateTime, timestamp);

    /// <summary>The seconds from <paramref name="from"/> to <paramref name="to"/>, fractions included.</summary>
    public static IProjection SecondsBetween(IProjection from, IProjection to)
        => Projections.SqlFunction(AtlasDialect.SecondsBetween, NHibernateUtil.Double, from, to);
}
