using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Identity;

/// <summary>The account of an <see cref="ISnapshotRead"/>: read in the transaction's snapshot without a lock, and refused as
/// <see cref="IContentAccess.LockActorAsync"/> refuses it (inactive, another security stamp, a revoked browser session).</summary>
public sealed class SnapshotActor(ISession session, ICurrentActor currentActor, IAtlasLocks locks, TransactionIntent intent)
{
    public async Task<UserAccount> ReadAsync(CancellationToken ct)
    {
        if (!intent.IsSnapshot)
        {
            // Without the snapshot an unlocked read decides on an account a concurrent revocation may already have changed.
            throw new InvalidOperationException("SnapshotActor serves only an ISnapshotRead; lock the actor with IContentAccess.LockActorAsync.");
        }
        var claimed = currentActor.Claimed();
        // An instance the session already holds may have been read before the snapshot: it is read again in it.
        var current = session.Held<UserAccount>(claimed.Id);
        if (current is not null)
        {
            await session.RefreshAsync(current, ct);
        }
        else
        {
            current = await session.GetAsync<UserAccount>(claimed.Id, ct);
        }
        if (current is null || !current.IsActive || current.SecurityStamp != claimed.SecurityStamp)
        {
            throw new ApiException(401, "Přihlášení vypršelo.");
        }
        await locks.SetActorAsync(current.Id, ct, claimed.BrowserSessionId);
        return current;
    }
}
