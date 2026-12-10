using NHibernate;
using NHibernate.Criterion;

namespace Atlas.Server.Features.Access.Domain;

/// <summary>The search term of the "K čemu" step and the candidate directory, and its case-insensitive substring match.</summary>
public static class AccessQuery
{
    public const int Limit = 20;

    public static string Term(string? query)
    {
        if (query?.Length > 200)
        {
            throw new ApiException(400, "Hledejte nejvýše 200 znaků.");
        }
        return query?.Trim() ?? "";
    }

    /// <summary>strpos over lower(text), as PageAccessDirectory matches names, so the user's text carries no LIKE wildcards.</summary>
    public static ICriterion Contains(IProjection text, string term)
    {
        return Restrictions.Gt(Projections.SqlFunction("strpos", NHibernateUtil.Int32, Projections.SqlFunction("lower", NHibernateUtil.String, text),
            Projections.Constant(term.ToLowerInvariant(), NHibernateUtil.String)), 0);
    }
}
