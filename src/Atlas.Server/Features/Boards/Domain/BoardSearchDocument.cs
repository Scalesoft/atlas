using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Boards.Domain;

/// <summary>A board's search row, read-only: BoardSearch writes it (its vector with it); a purge deletes it.</summary>
public class BoardSearchDocument
{
    public virtual Guid BoardId { get; set; }
}

public sealed class BoardSearchDocumentMap : ClassMapping<BoardSearchDocument>
{
    public BoardSearchDocumentMap()
    {
        Table("`BoardSearchDocument`");
        Mutable(false);
        Id(x => x.BoardId, m => { m.Column("`BoardId`"); m.Generator(Generators.Assigned); });
    }
}
