using Atlas.Server.Features.PersonalLibrary.Domain;
using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.PersonalLibrary.Persistence;

public sealed class PageReadingMap : ClassMapping<PageReading>
{
    public PageReadingMap()
    {
        Table("`PageView`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.PageId);
        Property(x => x.UserId);
        Property(x => x.ViewedAt, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
