namespace Atlas.Server.Platform.Identity;

/// <summary>
/// One access audit event (AccessAuditLog): an actor, an action and exactly one target (CK_AccessAuditEvent_OneTarget), each target a
/// property named as its column (the AccessAuditLog constants); append-only, its time the database's (column default).
/// </summary>
public class AccessAuditEvent
{
    public virtual long Id { get; set; }
    public virtual Guid? ActorId { get; set; }
    public virtual string Action { get; set; } = "";
    public virtual Guid? AccountRevisionId { get; set; }
    public virtual Guid? GroupRevisionId { get; set; }
    public virtual Guid? GroupMemberId { get; set; }
    public virtual Guid? SpaceGrantId { get; set; }
    public virtual Guid? ApiPermissionId { get; set; }
    public virtual Guid? ResourceGrantId { get; set; }
    public virtual Guid? ProtectionSettingId { get; set; }
    public virtual Guid? TrustedAddressRevisionId { get; set; }
    public virtual Guid? SecurityRevisionId { get; set; }
    public virtual Guid? ReauthChallengeId { get; set; }
    public virtual long? SecretReleaseEventId { get; set; }
    public virtual Guid? AccessRequestId { get; set; }
    public virtual long? HubChangeId { get; set; }
    public virtual long? ApiActivityId { get; set; }
    public virtual Guid? McpSettingId { get; set; }
    public virtual Guid? GroupAiPolicyId { get; set; }
    public virtual Guid? UserAiPolicyId { get; set; }
    public virtual Guid? ObjectPurgeEventId { get; set; }
    public virtual long? BackupDestinationChangeId { get; set; }
    public virtual Guid? OidcSettingsRevisionId { get; set; }

    /// <summary>The event on the target named by its column.</summary>
    public static AccessAuditEvent On(Guid? actorId, string action, string target, object targetId)
    {
        var audit = new AccessAuditEvent { ActorId = actorId, Action = action };
        var property = typeof(AccessAuditEvent).GetProperty(target) ?? throw new ArgumentException("Unknown audit target " + target, nameof(target));
        property.SetValue(audit, Convert.ChangeType(targetId, Nullable.GetUnderlyingType(property.PropertyType)!, System.Globalization.CultureInfo.InvariantCulture));
        return audit;
    }
}
