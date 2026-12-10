using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Skills.Domain;

/// <summary>One rater's rating of one person in one topic, in a product context or in general (skills plan §2).</summary>
public class SkillRating
{
    public virtual Guid Id { get; set; }
    public virtual Guid ContactId { get; set; }
    public virtual Guid TagId { get; set; }
    public virtual Guid RaterId { get; set; }
    public virtual short? Level { get; set; }
    /// <summary>private, shared or signed.</summary>
    public virtual string Visibility { get; set; } = "";
    public virtual string? Note { get; set; }
    public virtual DateTime UpdatedAt { get; set; }
    public virtual Guid? ContextTagId { get; set; }
}

public sealed class SkillRatingMap : ClassMapping<SkillRating>
{
    public SkillRatingMap()
    {
        Table("`SkillRating`");
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.ContactId);
        Property(x => x.TagId);
        Property(x => x.RaterId);
        Property(x => x.Level);
        Property(x => x.Visibility);
        Property(x => x.Note);
        Property(x => x.UpdatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ContextTagId);
    }
}

/// <summary>A link between topics: part_of (narrower → broader) or related (one row per pair, the smaller id first).</summary>
public class TagRelation
{
    public virtual Guid TagId { get; set; }
    public virtual Guid ParentId { get; set; }
    public virtual string Kind { get; set; } = "";
    public virtual DateTime CreatedAt { get; set; }
    public virtual Guid CreatedById { get; set; }

    public override bool Equals(object? obj) => obj is TagRelation other && other.TagId == TagId && other.ParentId == ParentId;

    public override int GetHashCode() => HashCode.Combine(TagId, ParentId);
}

public sealed class TagRelationMap : ClassMapping<TagRelation>
{
    public TagRelationMap()
    {
        Table("`TagRelation`");
        ComposedId(m =>
        {
            m.Property(x => x.TagId, p => p.Column("`TagId`"));
            m.Property(x => x.ParentId, p => p.Column("`ParentId`"));
        });
        Property(x => x.Kind);
        Property(x => x.CreatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.CreatedById);
    }
}

/// <summary>Another spelling of a topic (its merged names among them): unique by its normalized form across the catalog.</summary>
public class TagAlias
{
    public virtual Guid Id { get; set; }
    public virtual Guid TagId { get; set; }
    public virtual string Name { get; set; } = "";
    public virtual string NormalizedName { get; set; } = "";
    public virtual DateTime CreatedAt { get; set; }
    public virtual Guid CreatedById { get; set; }
}

public sealed class TagAliasMap : ClassMapping<TagAlias>
{
    public TagAliasMap()
    {
        Table("`TagAlias`");
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.TagId);
        Property(x => x.Name);
        Property(x => x.NormalizedName);
        Property(x => x.CreatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.CreatedById);
    }
}
