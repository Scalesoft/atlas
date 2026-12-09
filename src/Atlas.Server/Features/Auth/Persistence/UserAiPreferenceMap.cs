using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Auth.Domain;

namespace Atlas.Server.Features.Auth.Persistence;

public sealed class UserAiPreferenceMap : ClassMapping<UserAiPreference>
{
    public UserAiPreferenceMap()
    {
        Table("`UserAiPreference`");
        // Closing an interval writes "ActiveTo" alone.
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.UserId);
        Property(x => x.EditorSuggestions);
        Property(x => x.DisabledSuggestionTypesJson, m => { m.Column("`DisabledSuggestionTypes`"); m.Type<JsonbText>(); });
        Property(x => x.SearchAnswer);
        Property(x => x.AssistantScope);
        Property(x => x.ActiveFrom, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ActiveTo, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
