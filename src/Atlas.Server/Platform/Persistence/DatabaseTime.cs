using System.Linq.Expressions;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Persistence;

/// <summary>
/// The database's clocks in LINQ: the transaction's (current_timestamp, fixed for the transaction), the statement's
/// (statement_timestamp) and the wall clock (clock_timestamp, moves within a statement). Where the database decides time (grant
/// boundaries against exclusion constraints, history intervals) it stays the database's. A query needs a FROM, so a clock is read
/// from a row that exists.
/// </summary>
public static class DatabaseTime
{
    [LinqExtensionMethod("current_timestamp")]
    public static DateTime Transaction() => throw new NotSupportedException("The database clock is read in a query only.");

    [LinqExtensionMethod("statement_timestamp")]
    public static DateTime Statement() => throw new NotSupportedException("The database clock is read in a query only.");

    [LinqExtensionMethod("clock_timestamp")]
    public static DateTime Wall() => throw new NotSupportedException("The database clock is read in a query only.");

    /// <summary>A clock read with the next query of the session from one existing <paramref name="row"/>; null when it does not exist.</summary>
    public static NHibernate.IFutureValue<DateTime?> Future<TRow>(ISession session, Expression<Func<TRow, bool>> row,
        Expression<Func<TRow, DateTime?>> clock) => session.Query<TRow>().Where(row).Select(clock).ToFutureValue();
}
