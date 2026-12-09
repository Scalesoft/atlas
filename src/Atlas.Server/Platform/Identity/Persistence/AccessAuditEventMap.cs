using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Platform.Identity.Persistence;

public sealed class AccessAuditEventMap : ClassMapping<AccessAuditEvent>
{
    public AccessAuditEventMap()
    {
        Table("`AccessAuditEvent`");
        Mutable(false);
        // Only the actor, the action and the one target: the other columns stay NULL, the time is the column default.
        DynamicInsert(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.ActorId);
        Property(x => x.Action);
        Property(x => x.AccountRevisionId);
        Property(x => x.GroupRevisionId);
        Property(x => x.GroupMemberId);
        Property(x => x.SpaceGrantId);
        Property(x => x.ApiPermissionId);
        Property(x => x.ResourceGrantId);
        Property(x => x.ProtectionSettingId);
        Property(x => x.TrustedAddressRevisionId);
        Property(x => x.SecurityRevisionId);
        Property(x => x.ReauthChallengeId);
        Property(x => x.SecretReleaseEventId);
        Property(x => x.AccessRequestId);
        Property(x => x.HubChangeId);
        Property(x => x.ApiActivityId);
        Property(x => x.McpSettingId);
        Property(x => x.GroupAiPolicyId);
        Property(x => x.UserAiPolicyId);
        Property(x => x.ObjectPurgeEventId);
        Property(x => x.BackupDestinationChangeId);
        Property(x => x.OidcSettingsRevisionId);
    }
}
