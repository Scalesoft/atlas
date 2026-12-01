using Atlas.Server.Features.Contacts.Contracts;

namespace Atlas.Server.Features.Contacts.LinkRun.Commands;

// Every account's contact (owner decision R3) is maintenance in the background, not a user's command: no MCP tool.

/// <summary>Matches the next accounts without a contact (AccountContacts.SweepAsync); the accounts it matched, 0 when none is left.</summary>
public sealed record SweepAccountContacts;

/// <summary>The person of an account (people model §5.1, <c>GET /api/people/by-account/{id}</c>): its own contact, made now when the
/// background sweep has not reached the account yet; for any signed-in user, as everyone reads the directory.</summary>
public sealed record EnsureAccountContact(Guid AccountId);

public sealed class SweepAccountContactsHandler(AccountContacts accounts, IContentAccess access)
{
    public Task<int> Handle(SweepAccountContacts command, CancellationToken ct) => accounts.SweepAsync(ct);

    public async Task<AccountPerson> Handle(EnsureAccountContact command, CancellationToken ct)
    {
        await access.LockActorAsync(null, ct);
        return new AccountPerson(await accounts.EnsureAsync(command.AccountId, ct) ?? throw new ApiException(404, "Účet nebyl nalezen.", "not_found"));
    }
}
