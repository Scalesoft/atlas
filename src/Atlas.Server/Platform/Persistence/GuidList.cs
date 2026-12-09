using NHibernate;
using NHibernate.Criterion;

namespace Atlas.Server.Platform.Persistence;

/// <summary>A list of ids as one text parameter. Replaced by one uuid[] parameter (<see cref="Uuids"/>: <c>= ANY(:ids)</c> with a Guid[]);
/// kept only for the five Collaboration and Boards files that the 5.4 branch's F2 is rewriting (.editorconfig suppresses ATLAS0001 there,
/// SqlTextConventionTests pins the calls), and deleted with string_to_array in their batch.</summary>
[Obsolete("Use Uuids: = ANY(:ids) with a Guid[]. GuidList stays only until the Collaboration/Boards batch after F2.", DiagnosticId = "ATLAS0001")]
public static class GuidList
{
    /// <summary>The value of the parameter.</summary>
    public static string Param(IEnumerable<Guid> ids) => string.Join(',', ids);

    /// <summary>The parameter read as uuid[], for <c>"Id" = {Any(":ids")}</c>.</summary>
    public static string Any(string parameter) => $"ANY(CAST(string_to_array({parameter}, ',') AS uuid[]))";

    /// <summary>The column of the criteria's entity is one of the ids.</summary>
    public static ICriterion In(string column, IEnumerable<Guid> ids) =>
        Expression.Sql($"{{alias}}.\"{column}\" = {Any("?")}", Param(ids), NHibernateUtil.String);
}
