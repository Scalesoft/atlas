namespace Atlas.Server.Platform.Persistence;

/// <summary>
/// A query that answers from one snapshot of the database instead of under the content lock: <see cref="NHibernateTransactionMiddleware"/>
/// begins its transaction REPEATABLE READ, so every statement, the account check (<see cref="Identity.SnapshotActor"/>) and the access
/// filters included, sees the database as of the same moment, and the answer is the one a read that finished before any later change
/// would give. It takes no lock and waits for no administration (a restore, a backup import, a change of users or access holds the
/// content lock exclusively for as long as it runs). Only for a read that writes nothing: a write under REPEATABLE READ can fail on a
/// concurrent update, so its session loads entities read-only.
/// </summary>
public interface ISnapshotRead;
