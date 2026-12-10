using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.SearchGaps.Persistence;

/// <summary>The one row (Id 1) holding the data-protected HMAC secret of the search query log.</summary>
public class SearchQueryLogKey
{
    public const short Single = 1;

    public virtual short Id { get; set; }
    public virtual byte[] ProtectedKey { get; set; } = [];
}

public sealed class SearchQueryLogKeyMap : ClassMapping<SearchQueryLogKey>
{
    public SearchQueryLogKeyMap()
    {
        Table("`SearchQueryLogKey`");
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.ProtectedKey, m => m.Type(NHibernateUtil.BinaryBlob));
    }
}
