using System.Text.Json.Nodes;
using Atlas.Server.Features.Contacts.Domain;
using Atlas.Server.Features.Objects.Domain;
using Atlas.Server.Platform.Events;
using Atlas.Server.Platform.Objects;
using Atlas.Server.Platform.Persistence;
using Atlas.Server.Platform.Resources;
using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Contacts;

/// <summary>
/// Every active account has its own directory contact (owner decision R3, 2026-10-31; people model 5.3.2 §5.1): the live wiki or space
/// contact whose <c>directoryId</c> is the account's id, as the editor's account contact stores it, so <c>user:</c> and <c>directory:</c> are
/// one person. Nothing beside the contacts is stored: the pairs a wiki admin may still decide are <see cref="Candidates"/>, computed when
/// read. <see cref="SweepAsync"/> takes the active accounts without that contact, the installation's after the deploy and each new one
/// (built-in invitation, first OIDC or Hub sign-in) a moment after it, in the background: exactly one candidate by e-mail is linked; any
/// other account gets its own wiki contact at once (a contact of the same name then shows as a pair in Možné duplicity, where a person
/// merges it). It also puts each account's address on its own contact when the contact lacks it and no other contact holds it (§5.2).
/// <see cref="EnsureAsync"/> does the same for one account on demand. Two contacts are never merged here (the admin's „Propojit“ does,
/// ResolveAccountContactHandler). A deactivated account keeps its contact and is not matched anew; one without a contact gets its person when
/// someone opens it (<see cref="EnsureAsync"/>).
/// </summary>
public sealed class AccountContacts(ISession session, IAtlasLocks locks, ContactObjectType contacts, Outbox outbox, ILogger<AccountContacts> logger)
{
    // shortcut: the candidates scan the live contacts by address and name for every account (no index), O(accounts x contacts), and small
    // batches keep the identity lock short; index the folded title and the addresses once the directory grows past ~10 000 contacts.
    public const int SweepBatch = 50;

    /// <summary>A contact is the account's: live, not private, its directoryId the account's id (any case).</summary>
    public const string OwnContact = """
        SELECT o."Id" FROM "ContentResource" o
        WHERE o."TypeId" = 'atlas.contact' AND o."TrashedAt" IS NULL AND o."Scope" <> 'private' AND o."Data"->>'directoryId' IS NOT NULL
          AND lower(o."Data"->>'directoryId') = CAST(a."Id" AS text)
        """;

    /// <summary>The contacts that may be an active account without its contact: live, not private, nobody's (no directoryId, so never
    /// one linked to another account), with the account's e-mail (<c>ByEmail</c>) or its name folded (case, diacritics, spaces).</summary>
    public const string Candidates = $"""
        SELECT a."Id" AS "AccountId", c."Id" AS "ContactId", m."ByEmail"
        FROM "UserAccount" a
        JOIN "ContentResource" c ON c."TypeId" = 'atlas.contact' AND c."TrashedAt" IS NULL AND c."Scope" <> 'private' AND c."Data" IS NOT NULL
          AND c."Data"->>'directoryId' IS NULL
        CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(c."Data"->'emails', '[]')) e
          WHERE lower(btrim(e)) = lower(btrim(a."Email"))) AS "ByEmail") m
        WHERE a."IsActive" AND NOT EXISTS ({OwnContact})
          AND (m."ByEmail" OR btrim(regexp_replace(lower(public.unaccent(c."Title")), '\s+', ' ', 'g'))
            = btrim(regexp_replace(lower(public.unaccent(a."DisplayName")), '\s+', ' ', 'g')))
        """;

    /// <summary>Links or creates the next accounts' contacts (exactly one candidate by e-mail is linked, any other account gets its own)
    /// and copies the next accounts' addresses onto their own contacts; the accounts it changed, 0 when none is left or the directory
    /// refused them all (the job stops there).</summary>
    public Task<int> SweepAsync(CancellationToken ct) => SweepAsync(null, ct);

    /// <summary>The account's own contact, made now under the sweep's locks when it has none yet (the window before the job reaches a new
    /// account); null for an account that does not exist. A deactivated account (the sweep passes it by) gets its person too, so its card
    /// stays reachable as in 5.3.1: the one live contact nobody owns with its address or its name, else a contact of its own.</summary>
    public async Task<Guid?> EnsureAsync(Guid accountId, CancellationToken ct)
    {
        if (await OwnContactIdAsync(session, accountId, ct) is { } own)
        {
            return own;
        }
        // A former colleague usually has their contact already; a new one beside it would be a pair in the directory.
        if (await session.GetAsync<UserAccount>(accountId, ct) is { IsActive: false } former && await FormerCandidateAsync(former, ct) is { } contact
            && await LinkNewAsync(former, contact, ct))
        {
            return contact;
        }
        await SweepAsync(accountId, ct);
        return await OwnContactIdAsync(session, accountId, ct);
    }

    /// <summary>The only live, not private contact nobody owns with the deactivated account's address or its name folded (as
    /// <see cref="Candidates"/> compares them); null when there is none or more.</summary>
    private async Task<Guid?> FormerCandidateAsync(UserAccount account, CancellationToken ct)
    {
        var found = await session.CreateSQLQuery("""
                SELECT c."Id" FROM "UserAccount" a
                JOIN "ContentResource" c ON c."TypeId" = 'atlas.contact' AND c."TrashedAt" IS NULL AND c."Scope" <> 'private' AND c."Data" IS NOT NULL
                  AND c."Data"->>'directoryId' IS NULL
                WHERE a."Id" = :account
                  AND (EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(c."Data"->'emails', '[]')) e WHERE lower(btrim(e)) = lower(btrim(a."Email")))
                    OR btrim(regexp_replace(lower(public.unaccent(c."Title")), '\s+', ' ', 'g'))
                      = btrim(regexp_replace(lower(public.unaccent(a."DisplayName")), '\s+', ' ', 'g')))
                LIMIT 2
                """)
            .AddScalar("Id", NHibernateUtil.Guid).SetParameter("account", account.Id).ListAsync<Guid>(ct);
        return found.Count == 1 ? found[0] : null;
    }

    /// <summary>The account's own contact (<see cref="OwnContact"/>), null when it has none.</summary>
    public static Task<Guid?> OwnContactIdAsync(ISession session, Guid accountId, CancellationToken ct)
        => session.CreateSQLQuery($"""SELECT ({OwnContact} ORDER BY o."Id" LIMIT 1) AS "Id" FROM "UserAccount" a WHERE a."Id" = :account""")
            .AddScalar("Id", NHibernateUtil.Guid).SetParameter("account", accountId).UniqueResultAsync<Guid?>(ct);

    /// <summary>What a save changed of the account onto its own contact (people model §5.2), written by <paramref name="actor"/>: a new
    /// <paramref name="name"/> when its plain text differs, a new <paramref name="email"/> when the contact lacks it and no other contact holds
    /// it. Only what the save changed: a contact linked in 5.3 by its address keeps a name of its own until someone renames the person.
    /// Nothing when the account has no contact yet (the sweep gives it one with both).</summary>
    // shortcut: a save of the account holds its row and then locks the contact's, someone else's edit of that contact's name the other way
    // round (ContactObjectType); X saving their profile while another person renames X's contact can end one of them in a deadlock error
    // (no simple common lock order found), retry is the user's.
    public async Task SyncOwnAsync(UserAccount actor, UserAccount account, bool name, bool email, CancellationToken ct)
    {
        if (!name && !email)
        {
            return;
        }
        if (await OwnContactIdAsync(session, account.Id, ct) is not { } id || await session.GetForUpdateAsync<ContentResource>(id, ct) is not { Data: { } json } envelope)
        {
            return;
        }
        var data = JsonNode.Parse(json)!.AsObject();
        var fields = new JsonObject();
        if (name && ContactFields.Title(data) != account.DisplayName)
        {
            fields["name"] = Name(account);
        }
        if (email && await MissingEmailAsync(account, data, ct) is { } emails)
        {
            fields["emails"] = emails;
        }
        if (fields.Count > 0)
        {
            await WriteAsync(actor, envelope, fields, ct);
        }
    }

    private async Task<int> SweepAsync(Guid? only, CancellationToken ct)
    {
        await locks.AcquireContentSharedAsync(ct);
        await locks.AcquireAdvisoryAsync("atlas.contact:account-sweep", ct);
        var accounts = await session.CreateSQLQuery($"""
                WITH k AS ({Candidates})
                SELECT a."Id", CASE WHEN count(k."ContactId") = 1 THEN (array_agg(k."ContactId"))[1] END AS "ContactId"
                FROM "UserAccount" a LEFT JOIN k ON k."AccountId" = a."Id" AND k."ByEmail"
                WHERE (a."IsActive" OR a."Id" = :only) AND NOT EXISTS ({OwnContact}) AND (CAST(:only AS uuid) IS NULL OR a."Id" = :only)
                GROUP BY a."Id" ORDER BY a."Id" LIMIT :batch
                """)
            .AddScalar("Id", NHibernateUtil.Guid).AddScalar("ContactId", NHibernateUtil.Guid).SetParameter("batch", SweepBatch)
            .SetParameter("only", only, NHibernateUtil.Guid).ListAsync<object[]>(ct);
        // The accounts whose own contact lacks their address, which no live contact holds (§5.2).
        var addresses = await session.CreateSQLQuery($"""
                SELECT a."Id", own."Id" AS "ContactId" FROM "UserAccount" a
                JOIN "ContentResource" own ON own."Id" = ({OwnContact} ORDER BY o."Id" LIMIT 1)
                WHERE a."IsActive" AND btrim(COALESCE(a."Email", '')) <> '' AND (CAST(:only AS uuid) IS NULL OR a."Id" = :only)
                  AND NOT EXISTS (SELECT 1 FROM "ContentResource" r WHERE r."TypeId" = 'atlas.contact' AND r."TrashedAt" IS NULL AND r."Scope" <> 'private'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(r."Data"->'emails', '[]')) e WHERE lower(btrim(e)) = lower(btrim(a."Email"))))
                ORDER BY a."Id" LIMIT :batch
                """)
            .AddScalar("Id", NHibernateUtil.Guid).AddScalar("ContactId", NHibernateUtil.Guid).SetParameter("batch", SweepBatch)
            .SetParameter("only", only, NHibernateUtil.Guid).ListAsync<object[]>(ct);
        // The batch's contacts in id order before the directory's lock, which its first link or creation takes for the whole transaction:
        // the order of an edit (its row, then the lock) and of a merge (both rows by id, then the lock); a row locked after it would deadlock.
        foreach (var contact in accounts.Concat(addresses).Select(row => row[1]).OfType<Guid>().Distinct().Order())
        {
            await session.GetForUpdateAsync<ContentResource>(contact, ct);
        }
        var matched = 0;
        foreach (var row in accounts)
        {
            var account = (await session.GetAsync<UserAccount>((Guid)row[0], ct))!;
            // A refusal (the address another contact's meanwhile, K1; a name the directory refuses) is asked again next sweep.
            if (row[1] is Guid contact ? await LinkAsync(account, contact, ct) : await CreateOwnAsync(account, ct) is not null)
            {
                matched++;
            }
        }
        foreach (var row in addresses)
        {
            var account = (await session.GetAsync<UserAccount>((Guid)row[0], ct))!;
            var envelope = (await session.GetAsync<ContentResource>((Guid)row[1], ct))!;
            if (await MissingEmailAsync(account, JsonNode.Parse(envelope.Data!)!.AsObject(), ct) is { } emails
                && await WriteAsync(account, envelope, new JsonObject { ["emails"] = emails }, ct))
            {
                matched++;
            }
        }
        return matched;
    }

    /// <summary>A wiki contact of the account (no candidate, or the admin's „Není to on“), created by the account; its address stays out
    /// when another contact holds it (one person per address, K1). Null when the directory refuses it.</summary>
    public async Task<Guid?> CreateOwnAsync(UserAccount account, CancellationToken ct)
    {
        var data = new JsonObject { ["name"] = Name(account), ["directoryId"] = account.Id.ToString() };
        var email = account.Email?.Trim() ?? "";
        if (email.Length > 0 && !await HeldAsync(email, ct))
        {
            data["emails"] = new JsonArray(email);
        }
        return await CreateAsync(account, data, ct);
    }

    /// <summary>The account's name (plain text) as the contact's Markdown name, so its plain text is the account's name again.</summary>
    private static string Name(UserAccount account) => ContentImport.Domain.WikiMarkdownSyntax.Escape(account.DisplayName.Trim());

    /// <summary>A new account made from a contact (a profile's „Vytvořit účet“): that contact becomes the account's, under the sweep's locks;
    /// false when the contact cannot be (trashed, private, someone's already, refused by the directory).</summary>
    public async Task<bool> LinkNewAsync(UserAccount account, Guid contactId, CancellationToken ct)
    {
        await locks.AcquireContentSharedAsync(ct);
        await locks.AcquireAdvisoryAsync("atlas.contact:account-sweep", ct);
        return await LinkAsync(account, contactId, ct);
    }

    /// <summary>Writes the account into the contact's directoryId, as the account itself (it is that person); false when it is someone's meanwhile.</summary>
    private async Task<bool> LinkAsync(UserAccount account, Guid contactId, CancellationToken ct)
    {
        // The row before the directory's lock (ContactObjectType.ApplyAsync), as every change of a contact takes them; SweepAsync locked it already.
        var envelope = await session.GetForUpdateAsync<ContentResource>(contactId, ct);
        if (envelope is not { TrashedAt: null, Data: { } json } || envelope.Scope == "private" || JsonNode.Parse(json)!["directoryId"] is not null)
        {
            return false;
        }
        return await WriteAsync(account, envelope, new JsonObject { ["directoryId"] = account.Id.ToString() }, ct);
    }

    /// <summary>The contact's addresses with the account's added; null when the account has none, the contact has it or another contact
    /// holds it (one person per address, K1).</summary>
    private async Task<JsonArray?> MissingEmailAsync(UserAccount account, JsonObject contact, CancellationToken ct)
    {
        var email = account.Email?.Trim() ?? "";
        var have = (contact["emails"] as JsonArray ?? []).Select(x => x!.GetValue<string>()).ToList();
        if (email.Length == 0 || have.Contains(email, StringComparer.OrdinalIgnoreCase) || await HeldAsync(email, ct))
        {
            return null;
        }
        return new JsonArray(have.Append(email).Select(value => (JsonNode)JsonValue.Create(value)).ToArray());
    }

    /// <summary>Whether a live wiki or space contact has the address.</summary>
    private Task<bool> HeldAsync(string email, CancellationToken ct)
        => session.CreateSQLQuery("""
                SELECT EXISTS (SELECT 1 FROM "ContentResource" r WHERE r."TypeId" = :type AND r."TrashedAt" IS NULL AND r."Scope" <> 'private'
                  AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(r."Data"->'emails', '[]')) e WHERE lower(btrim(e)) = :email)) AS held
                """)
            .AddScalar("held", NHibernateUtil.Boolean).SetParameter("type", ContactObjectType.Id).SetParameter("email", email.ToLowerInvariant())
            .UniqueResultAsync<bool>(ct);

    /// <summary>Changes fields of a contact whose row is locked, as <paramref name="actor"/>; false when the directory refuses it.</summary>
    private async Task<bool> WriteAsync(UserAccount actor, ContentResource envelope, JsonObject fields, CancellationToken ct)
    {
        var payload = new JsonObject { ["fields"] = fields };
        ObjectWrite write;
        try
        {
            write = await contacts.ApplyAsync(new ObjectChangeContext(envelope.Id, new ObjectActor(actor), JsonNode.Parse(envelope.Data!)!.AsObject(), envelope.Scope, envelope.SpaceId),
                payload, ct);
        }
        catch (Exception error) when (error is ApiException or ObjectChangeRejected)
        {
            // Another contact is the account's or holds the address meanwhile (K1), or a list is full: asked again next sweep.
            return false;
        }
        var now = DateTime.UtcNow;
        envelope.Version++;
        envelope.UpdatedAt = now;
        envelope.Title = ObjectEnvelopes.Title(write.Title);
        envelope.Data = ObjectEnvelopes.Serialize(write.Data!);
        outbox.ObjectRevised(envelope.Id, envelope.TypeId);
        await session.SaveAsync(new ObjectChange
        {
            ObjectId = envelope.Id, Version = envelope.Version, ChangeId = Guid.NewGuid(), AuthorId = actor.Id, AppliedAt = now, PayloadJson = ObjectEnvelopes.Serialize(payload)
        }, ct);
        await session.FlushAsync(ct);
        return true;
    }

    /// <summary>A wiki contact of the account, created by the account; with only the name when the directory refuses its address.</summary>
    private async Task<Guid?> CreateAsync(UserAccount account, JsonObject data, CancellationToken ct)
    {
        var id = Guid.NewGuid();
        ObjectWrite write;
        try
        {
            write = await contacts.CreateAsync(new ObjectChangeContext(id, new ObjectActor(account), null, ObjectScopes.Wiki, null), data, ct);
        }
        catch (Exception error) when (error is ObjectChangeRejected or ApiException && data.Remove("emails"))
        {
            return await CreateAsync(account, data, ct);
        }
        catch (Exception error) when (error is ObjectChangeRejected or ApiException)
        {
            // A name the directory refuses, or the account's contact created meanwhile: the next sweep asks again.
            logger.LogWarning("The contact of account {AccountId} was not created: {Message}", account.Id, error.Message);
            return null;
        }
        var now = DateTime.UtcNow;
        await session.SaveAsync(new ContentResource
        {
            Id = id, TypeId = ContactObjectType.Id, Scope = ObjectScopes.Wiki, Version = 1, CreatedAt = now, CreatedBy = account.Id, UpdatedAt = now,
            Title = ObjectEnvelopes.Title(write.Title), Data = ObjectEnvelopes.Serialize(write.Data!)
        }, ct);
        outbox.ObjectRevised(id, ContactObjectType.Id);
        await session.SaveAsync(new ObjectChange { ObjectId = id, Version = 1, ChangeId = id, AuthorId = account.Id, AppliedAt = now, PayloadJson = ObjectEnvelopes.Serialize(data) }, ct);
        // The next account's match reads the directory by SQL.
        await session.FlushAsync(ct);
        return id;
    }
}
