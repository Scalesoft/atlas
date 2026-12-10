using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Search.Domain;

/// <summary>The searchable text of a page's published revision, read-only: SearchDocuments writes the row (vectors and trigrams with it).</summary>
public class SearchDocumentText
{
    public virtual Guid PageId { get; set; }
    public virtual string Body { get; set; } = "";
}

public sealed class SearchDocumentTextMap : ClassMapping<SearchDocumentText>
{
    public SearchDocumentTextMap()
    {
        Table("`SearchDocument`");
        Mutable(false);
        Id(x => x.PageId, m => { m.Column("`PageId`"); m.Generator(Generators.Assigned); });
        Property(x => x.Body, m => m.Type(NHibernateUtil.StringClob));
    }
}
