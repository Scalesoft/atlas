using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Skills.Domain;

/// <summary>A category of topics (skills plan §2.1): its name, tone, icon and place in the order.</summary>
public class TopicCategory
{
    public virtual Guid Id { get; set; }
    public virtual string Name { get; set; } = "";
    public virtual string Tone { get; set; } = "";
    public virtual string? Icon { get; set; }
    public virtual int Order { get; set; }
    public virtual DateTime CreatedAt { get; set; }
    /// <summary>Null for the five a migration made.</summary>
    public virtual Guid? CreatedById { get; set; }
}

public sealed class TopicCategoryMap : ClassMapping<TopicCategory>
{
    public TopicCategoryMap()
    {
        Table("`TopicCategory`");
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.Name);
        Property(x => x.Tone);
        Property(x => x.Icon);
        Property(x => x.Order);
        Property(x => x.CreatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.CreatedById);
    }
}
