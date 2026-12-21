using System.Text.Json.Nodes;
using Atlas.Server.Features.Contacts.Domain;
using Atlas.Server.Features.Contacts.Persistence;
using Atlas.Server.Platform.Objects;
using Atlas.Server.Platform.Persistence;
using Atlas.Server.Platform.Resources;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Contacts;

/// <summary>
/// The contact (<c>atlas.contact</c>, objects spec §2.2): fields in the envelope's data, changed by <c>{ "fields": { … } }</c>, the
/// last writer winning per field (ContactFields). Access is the envelope's scope; the wiki directory is written by a WikiAdmin and
/// by everyone who writes in a space, since the directory belongs to the people who write the wiki, not only to its
/// administrators, while an account that only reads stays a reader of it too. A new contact with an address the scope already has
/// is refused with that contact (ContactDuplicates). Its projection is the plain text of its fields, one chunk.
/// </summary>
public sealed class ContactObjectType : IObjectType, IObjectChangeHandler, IWikiWriters
{
    public const string Id = "atlas.contact";

    private readonly ISession m_session;
    private readonly ObjectScopeAccess m_scopes;
    private readonly ContactDuplicates m_duplicates;
    private readonly ContactDirectory m_directory;
    private readonly IAtlasLocks m_locks;

    public ContactObjectType(ISession session, ObjectScopeAccess scopes, ContactDuplicates duplicates, ContactDirectory directory, IAtlasLocks locks)
    {
        m_locks = locks;
        m_session = session;
        m_scopes = scopes;
        m_duplicates = duplicates;
        m_directory = directory;
    }

    public string TypeId => Id;

    public ObjectEditingModel EditingModel => ObjectEditingModel.Fields;

    /// <summary>The scope's access; a wiki contact is written by who writes the wiki, and everyone who reads their own contact (its
    /// directoryId the account's, people model §5.2) writes its card too: the profile's name and address live there. Moving the link
    /// itself stays an admin's (<see cref="RefuseIdentityMoveAsync"/>).</summary>
    public async Task<ObjectAccess> AuthorizeAsync(ObjectActor actor, Guid objectId, CancellationToken ct)
    {
        var access = await AuthorizeDirectoryAsync(actor, objectId, ct);
        return access == ObjectAccess.Read && actor.Account.IsActive && IsOwn((await m_session.GetAsync<ContentResource>(objectId, ct))!.Data, actor.Account.Id)
            ? ObjectAccess.Write
            : access;
    }

    /// <summary>The access without the own card: who may trash the contact (TrashObjectHandler), as its restore is the scope's
    /// (ObjectScopeAccess.MayManageTrashAsync) and a trashed own contact would be replaced by the sweep.</summary>
    public async Task<ObjectAccess> AuthorizeDirectoryAsync(ObjectActor actor, Guid objectId, CancellationToken ct)
    {
        var access = await m_scopes.AuthorizeAsync(actor, objectId, ct);
        return access == ObjectAccess.Read && (await m_session.GetAsync<ContentResource>(objectId, ct))!.Scope == ObjectScopes.Wiki && await MayWriteWikiAsync(actor, ct)
            ? ObjectAccess.Write
            : access;
    }

    /// <summary>The contact is the account's own card (its directoryId the account's id).</summary>
    public static bool IsOwn(string? data, Guid accountId)
        => data is not null && string.Equals(JsonNode.Parse(data)!["directoryId"]?.GetValue<string>(), accountId.ToString(), StringComparison.OrdinalIgnoreCase);

    /// <summary>The contact is an active account's person (AccountContacts.OwnContact). In the trash it would leave the account without one: the
    /// sweep makes an empty contact in its place, the knowledge and mentions stay with this one and its restore is refused (the account has
    /// another). So only a wiki admin trashes it (TrashObjectHandler).</summary>
    public async Task<bool> IsActivePersonAsync(ContentResource contact, CancellationToken ct)
        => contact is { Scope: not ObjectScopes.Private, Data: { } data } && Guid.TryParse(JsonNode.Parse(data)!["directoryId"]?.GetValue<string>(), out var accountId)
            && await m_session.GetAsync<UserAccount>(accountId, ct) is { IsActive: true };

    public Task<bool> MayWriteWikiAsync(ObjectActor actor, CancellationToken ct) => m_scopes.IsWikiAdminOrSpaceWriterAsync(actor, ct);

    public async Task<ObjectProjection?> ProjectAsync(Guid objectId, CancellationToken ct)
    {
        if (await m_session.GetAsync<ContentResource>(objectId, ct) is not { TrashedAt: null, Data: { } json } envelope || envelope.TypeId != Id)
        {
            return null;
        }
        var data = JsonNode.Parse(json)!.AsObject();
        var title = ContactFields.Title(data);
        var text = ContactFields.PlainText(data);
        var markdown = string.Join("\n\n", data.Where(field => field.Key is not ("photo" or "directoryId" or ContactFields.AliasPicks or ContactDirectory.MergedInto))
            .Select(field => field.Value is JsonArray list ? string.Join(", ", list.Select(item => item!.GetValue<string>())) : field.Value!.GetValue<string>()));
        return new ObjectProjection(title, markdown, text, [new ObjectChunk(null, title, text)]);
    }

    public async Task<ObjectWrite> CreateAsync(ObjectChangeContext context, JsonObject data, CancellationToken ct)
    {
        var contact = ContactFields.Create(data);
        await RefuseDuplicateAsync(context, contact, ct);
        return new ObjectWrite(contact, ContactFields.Title(contact), contact.DeepClone());
    }

    public async Task<ObjectWrite> ApplyAsync(ObjectChangeContext context, JsonObject payload, CancellationToken ct)
    {
        // A person picked after a search (ContactPicker): the change path's Write access means only who may change the contact teaches
        // it an alias; aliases show on the card to every reader, so a reader's pick must not write them.
        if (payload.Count == 1 && payload["learnAlias"] is JsonValue learned && learned.TryGetValue<string>(out var query))
        {
            var (taught, learnedChange) = ContactFields.Learn(context.Data!, query);
            return new ObjectWrite(taught, ContactFields.Title(taught), new JsonObject { ["fields"] = learnedChange });
        }
        if (payload.Count != 1 || payload["fields"] is not JsonObject fields)
        {
            throw new ObjectChangeRejected("Změna kontaktu nastavuje pole: { \"fields\": { … } }.");
        }
        var (data, change) = ContactFields.Apply(context.Data!, fields, context.ObjectId);
        await RefuseIdentityMoveAsync(context, data, ct);
        if (fields.Any(field => field.Key is "emails" or "directoryId"))
        {
            await RefuseDuplicateAsync(context, data, ct);
        }
        // Only a changed name: a whole card saved again keeps the account's name of a contact linked in 5.3 by its address.
        if (fields.ContainsKey("name") && context.Data?["name"]?.GetValue<string>() != data["name"]?.GetValue<string>())
        {
            await SyncAccountNameAsync(context, data, ct);
        }
        // A removed or replaced picture goes at once (privacy: neither served nor in a backup); only the field's own address keeps it.
        if (fields.ContainsKey("photo") && await m_session.GetAsync<ContactPhoto>(context.ObjectId, ct) is { } photo
            && data["photo"]?.GetValue<string>() != ContactPhotos.Url(context.ObjectId, photo.Sha256))
        {
            await m_session.DeleteAsync(photo, ct);
        }
        return new ObjectWrite(data, ContactFields.Title(data), new JsonObject { ["fields"] = change });
    }

    /// <summary>
    /// The account link (directoryId) is who a person is: their own contact, their self-estimate in Mapa znalostí, the pages they wrote.
    /// An editor may link a contact of nobody to themself (the account's own contact, as the sweep does); unlinking, moving the link or
    /// linking another account is a wiki admin's (AccountContactCommands), so nobody becomes somebody else by editing a field.
    /// </summary>
    private async Task RefuseIdentityMoveAsync(ObjectChangeContext context, JsonObject data, CancellationToken ct)
    {
        var (before, after) = (context.Data?["directoryId"]?.GetValue<string>(), data["directoryId"]?.GetValue<string>());
        if (string.Equals(before, after, StringComparison.OrdinalIgnoreCase)
            || before is null && string.Equals(after, context.Actor.Account.Id.ToString(), StringComparison.OrdinalIgnoreCase)
            || await EffectiveWikiAdmin.IsAdminAsync(m_session, context.Actor.Account, ct))
        {
            return;
        }
        throw new ObjectChangeRejected("Propojení kontaktu s účtem mění jen správce wiki (při sloučení slučte kontakt do toho s účtem, ne naopak).");
    }

    /// <summary>The person's name is their contact's (people model §5.2): a new name of an account's own contact is the account's
    /// DisplayName (its plain text) in the same transaction, whoever may change the contact; the account's history records it. An unchanged
    /// plain text writes nothing, so the account's own rename (AccountContacts.SyncOwnAsync) does not come back here.</summary>
    private async Task SyncAccountNameAsync(ObjectChangeContext context, JsonObject data, CancellationToken ct)
    {
        var name = ContactFields.Title(data);
        // A private contact is nobody's directory contact (AccountContacts.OwnContact).
        if (context.Scope == ObjectScopes.Private || !Guid.TryParse(data["directoryId"]?.GetValue<string>(), out var accountId) || name.Length == 0
            || await m_session.GetAsync<UserAccount>(accountId, ct) is not { } account)
        {
            return;
        }
        // The account's limit (Rules.Required); a contact's name may be longer.
        name = name[..Math.Min(name.Length, 200)].Trim();
        if (account.DisplayName == name)
        {
            return;
        }
        // The name shows as the author of every comment, version and change: a colleague who may edit the card (any space writer) must not
        // rename someone else's account. Only the person or a wiki admin does.
        if (context.Actor.Account.Id != accountId && !await EffectiveWikiAdmin.IsAdminAsync(m_session, context.Actor.Account, ct))
        {
            throw new ObjectChangeRejected("Jméno kolegy s účtem v Atlasu mění jen on sám nebo správce wiki. Ostatní údaje kontaktu upravit můžete.");
        }
        await m_locks.LockAccountForUpdateAsync(accountId, ct);
        await m_session.RefreshAsync(account, ct);
        account.DisplayName = name;
        await AccountHistory.RecordAsync(m_session, account, context.Actor.Account.Id, ct);
    }

    /// <summary>One person once (K1): a contact of the wiki or a space whose address or account another live one of them has is refused with
    /// that contact, on creation and on a change of the address; a private one only within its owner's contacts (ContactDuplicates).</summary>
    private async Task RefuseDuplicateAsync(ObjectChangeContext context, JsonObject contact, CancellationToken ct)
    {
        if (context.Scope == ObjectScopes.Private)
        {
            await m_duplicates.RefuseAsync(context, ContactFields.EmailKeys(contact), ct);
            return;
        }
        await m_directory.LockAsync(ct);
        if ((await m_directory.MatchUnfilteredAsync(contact, context.ObjectId, ct)).Strong is { } existing)
        {
            throw ContactErrors.Duplicate(await m_directory.ReadableIdAsync(context.Actor.Account, existing.Id, ct));
        }
    }
}
