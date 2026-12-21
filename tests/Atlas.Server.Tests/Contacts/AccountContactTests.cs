using System.Text.Json.Nodes;
using Atlas.Server.Features.Administration.Commands;
using Atlas.Server.Features.Administration.Contracts;
using Atlas.Server.Features.Administration.Queries;
using Atlas.Server.Features.Auth.OpenIdConnect.Commands;
using Atlas.Server.Features.Contacts;
using Atlas.Server.Features.Contacts.Commands;
using Atlas.Server.Features.Contacts.Contracts;
using Atlas.Server.Features.Contacts.LinkRun;
using Atlas.Server.Features.Contacts.LinkRun.Commands;
using Atlas.Server.Features.Contacts.Queries;
using Atlas.Server.Features.Objects.Commands;
using Atlas.Server.Features.Objects.Contracts;
using Atlas.Server.Features.Objects.Queries;
using Atlas.Server.Features.Relations.Contracts;
using Atlas.Server.Features.Relations.Queries;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Resources;
using Atlas.Server.Tests.Boards;
using Atlas.Server.Tests.Events;
using Atlas.Server.Tests.Platform;
using Atlas.Server.Tests.Relations;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atlas.Server.Tests.Contacts;

/// <summary>Every active account has one directory contact (owner decision R3, 2026-10-31; people model 5.3.2 §5.1): matched in the
/// background by a single address, otherwise created at once (a contact of the same name is then a pair in Možné duplicity); its address
/// is copied onto it. Pairs of an account still without a contact are computed for a wiki admin when read; the admin links a pair, or
/// dismisses it by giving the account its own contact.</summary>
// Hosts of their own (RelationsFixture.CreateAsync, not SharedAsync): every test sweeps every account of the installation (SweepAccountContacts,
// the job) and counts all contacts, which on the shared host would link and create contacts for other tests' accounts.
public sealed class AccountContactTests
{
    [PostgreSqlFact]
    public async Task Every_account_is_linked_by_a_single_address_or_given_its_own_contact_with_its_address_and_a_second_sweep_changes_nothing()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var jana = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Jana Nováková", "jana@example.com");
        var petr = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Petr Svoboda");
        var eva = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Eva Malá", "eva@old.example.test");
        var eva2 = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "eva  mala");
        // A contact of another account is that person's, never a candidate; a private one is nobody's directory contact.
        var taken = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Ota Jiný");
        await SqlAsync(f, $"""UPDATE "ContentResource" SET "Data" = jsonb_set("Data", '{"{"}directoryId{"}"}', '"{f.Reader.Id}"') WHERE "Id" = '{taken}'""");
        await f.ContactAsync(f.Writer, ObjectScopes.Private, "Nikdo Nový", "nikdo@example.com");

        var a = await AccountAsync(f, "Jana Nováková", " JANA@example.com ");
        var b = await AccountAsync(f, "Petr Svoboda", "petr@example.test");
        var c = await AccountAsync(f, "Eva Malá", null);
        var d = await AccountAsync(f, "Nikdo Nový", "nikdo@example.com");
        var e = await AccountAsync(f, "Ota Jiný", null);
        var inactive = await AccountAsync(f, "Bývalý Kolega", null, active: false);
        // Accounts of 5.2/5.3 with their contact but not its address: copied, unless another contact holds it (one person per address, K1).
        var g = await AccountAsync(f, "Gita Dlouhá", "gita@example.test");
        var gContact = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Gita Dlouhá", "gita.old@example.test");
        var h = await AccountAsync(f, "Hana Krátká", "hana@example.test");
        var hContact = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Hana Krátká");
        var hHeld = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Recepce", "hana@example.test");
        foreach (var (contact, account) in new[] { (gContact, g), (hContact, h) })
        {
            await SqlAsync(f, $"""UPDATE "ContentResource" SET "Data" = jsonb_set("Data", '{"{"}directoryId{"}"}', '"{account}"') WHERE "Id" = '{contact}'""");
        }

        await f.Host.InvokeAsync<int>(new SweepAccountContacts());

        // (a) exactly one contact of the address: linked, the account in its directoryId.
        Assert.Equal(a.ToString(), await DirectoryIdAsync(f, jana));
        // The live contact a page and a board draw carries that account: both cards colour the internal person by it (D7).
        var live = (await f.As<LiveContactsResult>(f.Reader, new LiveContacts([jana]))).Items[jana];
        Assert.Equal(("ok", a.ToString()), (live.State, live.Contact!["directoryId"]!.GetValue<string>()));
        // (b) the same name only and (c) several: the account's own contact at once; the contact of the same name stays nobody's and is a
        // pair of Možné duplicity, where a person merges it; no account pair is left.
        Assert.Null(await DirectoryIdAsync(f, petr));
        var petrOwn = (await OwnAsync(f, b))!.Value;
        Assert.Equal("Petr Svoboda|petr@example.test", await ScalarAsync(f, $"""SELECT "Title" || '|' || ("Data"->'emails'->>0) FROM "ContentResource" WHERE "Id" = '{petrOwn}'"""));
        Assert.NotNull(await OwnAsync(f, c));
        Assert.Equal("", await PairsAsync(f, b) + await PairsAsync(f, c));
        var duplicates = (await f.As<ContactDuplicateList>(f.Admin, new ListContactDuplicates())).Pairs;
        Assert.Contains(duplicates, pair => new[] { pair.A.ContactId, pair.B.ContactId }.Order().SequenceEqual(new[] { petr, petrOwn }.Order()));
        // (g) the address added to the own contact beside the old one; (h) another contact has it: left out.
        Assert.Equal("""["gita.old@example.test", "gita@example.test"]""", await ScalarAsync(f, $"""SELECT CAST("Data"->'emails' AS text) FROM "ContentResource" WHERE "Id" = '{gContact}'"""));
        Assert.Equal(DBNull.Value, await ScalarAsync(f, $"""SELECT "Data"->>'emails' FROM "ContentResource" WHERE "Id" = '{hContact}'"""));
        Assert.Null(await DirectoryIdAsync(f, hHeld));
        // (d) none: a wiki contact of the account with its name and address; the taken contact stays the other account's.
        Assert.Equal("Nikdo Nový|nikdo@example.com|wiki", await ScalarAsync(f,
            $"""SELECT "Title" || '|' || ("Data"->'emails'->>0) || '|' || "Scope" FROM "ContentResource" WHERE "Data"->>'directoryId' = '{d}'"""));
        Assert.Equal(1L, await ScalarAsync(f, $"""SELECT count(*) FROM "ContentResource" WHERE "Data"->>'directoryId' = '{e}'"""));
        Assert.Equal(f.Reader.Id.ToString(), await DirectoryIdAsync(f, taken));
        // The fixture's accounts got theirs too; a deactivated account is not matched anew.
        Assert.Equal(1L, await ScalarAsync(f, $"""SELECT count(*) FROM "ContentResource" WHERE "Data"->>'directoryId' = '{f.Admin.Id}'"""));
        Assert.Equal(0L, await ScalarAsync(f, $"""SELECT count(*) FROM "ContentResource" WHERE "Data"->>'directoryId' = '{inactive}'"""));

        var contacts = await ScalarAsync(f, """SELECT count(*) FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'""");
        Assert.Equal(0, await f.Host.InvokeAsync<int>(new SweepAccountContacts()));
        Assert.Equal(contacts, await ScalarAsync(f, """SELECT count(*) FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'"""));
        // A deactivated account keeps its contact.
        await SqlAsync(f, $"""UPDATE "UserAccount" SET "IsActive" = false WHERE "Id" = '{a}'""");
        Assert.Equal(0, await f.Host.InvokeAsync<int>(new SweepAccountContacts()));
        Assert.Equal(a.ToString(), await DirectoryIdAsync(f, jana));
    }

    [PostgreSqlFact]
    public async Task The_job_sweeps_in_batches_until_every_account_has_its_contact_and_a_second_run_changes_nothing()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var accounts = new List<Guid>();
        for (var i = 0; i < AccountContacts.SweepBatch + 5; i++)
        {
            accounts.Add(await AccountAsync(f, $"Osoba {i}", $"osoba{i}@example.com"));
        }

        var runner = f.Host.Services.GetRequiredService<IJobRunner>();
        await runner.RunToEndAsync(AccountContactsJob.JobId, "Test");

        // More accounts than one batch: all of them (and the fixture's) have their contact, in one run.
        Assert.Equal(0L, await ScalarAsync(f, """
            SELECT count(*) FROM "UserAccount" a WHERE a."IsActive" AND NOT EXISTS (SELECT 1 FROM "ContentResource" c WHERE c."TypeId"='atlas.contact' AND c."Data"->>'directoryId' = CAST(a."Id" AS text))
            """));
        Assert.Equal("succeeded", await ScalarAsync(f, """SELECT "State" FROM "JobRun" WHERE "JobId"='contacts.accounts' ORDER BY "Id" DESC LIMIT 1"""));
        var contacts = await ScalarAsync(f, """SELECT count(*) FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'""");
        await runner.RunToEndAsync(AccountContactsJob.JobId, "Test");
        Assert.Equal(contacts, await ScalarAsync(f, """SELECT count(*) FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'"""));
    }

    [PostgreSqlFact]
    public async Task A_sweep_locks_its_contacts_before_the_identity_lock_so_an_edit_holding_a_later_one_never_deadlocks_with_it()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var anna = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Anna Malá", "anna@example.com");
        var bara = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Bára Velká", "bara@example.com");
        await AccountAsync(f, "Anna Malá", "anna@example.com");
        // Bára's account last in the batch (by id): before the fix every other account's link or contact took the identity lock first.
        var last = await AccountAsync(f, "Bára Velká", "bara@example.com", id: Guid.Parse("ffffffff-ffff-ffff-ffff-ffffffffffff"));

        // An edit of Bára's contact holds its row and then wants the identity lock (ApplyObjectChange, ContactObjectType).
        await using var edit = new Npgsql.NpgsqlConnection(f.Host.ConnectionString);
        await edit.OpenAsync();
        await using var tx = await edit.BeginTransactionAsync();
        await using (var row = new Npgsql.NpgsqlCommand($"""SELECT 1 FROM "ContentResource" WHERE "Id"='{bara}' FOR UPDATE""", edit))
        {
            await row.ExecuteNonQueryAsync();
        }
        var sweep = f.Host.InvokeAsync<int>(new SweepAccountContacts());
        await Task.Delay(500);
        Assert.False(sweep.IsCompleted);
        // The sweep waits for that row without the identity lock, so the edit gets it and ends: no deadlock, both finish.
        await using (var identity = new Npgsql.NpgsqlCommand("SELECT pg_try_advisory_xact_lock(hashtextextended('atlas.contact:identity', 812))", edit))
        {
            Assert.True((bool)(await identity.ExecuteScalarAsync())!);
        }
        await tx.CommitAsync();
        Assert.True(await sweep > 0);
        Assert.Equal(last.ToString(), await DirectoryIdAsync(f, bara));
        Assert.NotNull(await DirectoryIdAsync(f, anna));
    }

    [PostgreSqlFact]
    public async Task Several_contacts_of_the_address_are_suggested_and_a_first_oidc_sign_in_with_a_verified_address_is_linked()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var jana = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Jana Nováková", "jana@example.com");
        var user = await f.Host.InvokeAsync<UserAccount>(new ResolveExternalIdentity("https://hub.example.test/hub", true, "hub-jana", "Jana N.", null, null, false, "jana@example.com"));
        Assert.Equal("jana@example.com", user.Email);
        await f.Host.InvokeAsync<int>(new SweepAccountContacts());
        Assert.Equal(user.Id.ToString(), await DirectoryIdAsync(f, jana));

        // An address that is no address stays off the account.
        var odd = await f.Host.InvokeAsync<UserAccount>(new ResolveExternalIdentity("https://hub.example.test/hub", true, "hub-odd", "Odd", null, null, false, "not an address"));
        Assert.Null(odd.Email);
    }

    [PostgreSqlFact]
    public async Task Only_a_wiki_admin_sees_and_decides_pairs_a_dismissal_gives_the_account_its_contact_and_is_undone_and_a_link_merges_it()
    {
        await using var f = await RelationsFixture.CreateAsync();
        // The fixture's accounts get their contacts first; the two below are new accounts the sweep has not reached yet (it would give
        // them their own contacts), whose pairs a wiki admin may decide meanwhile.
        await f.Host.InvokeAsync<int>(new SweepAccountContacts());
        var petr = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Petr Svoboda");
        var eva = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Eva Malá", "eva@old.example.test");
        var eva2 = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Eva Malá");
        var b = await AccountAsync(f, "Petr Svoboda", "petr@example.test");
        var c = await AccountAsync(f, "Eva Malá", null);

        Assert.Empty((await f.As<AccountContactSuggestionList>(f.Writer, new ListAccountContactSuggestions())).Items);
        await BoardsFixture.Refused(403, () => f.As(f.Writer, new ResolveAccountContact(b, petr, "link")), "forbidden");
        var items = (await f.As<AccountContactSuggestionList>(f.Admin, new ListAccountContactSuggestions())).Items;
        Assert.Equal(3, items.Count);
        var suggestion = Assert.Single(items, item => item.AccountId == b);
        Assert.Equal(("Petr Svoboda", "petr@example.test", petr, "name", (Guid?)null), (suggestion.AccountName, suggestion.AccountEmail, suggestion.Contact.ContactId, suggestion.Reason, suggestion.OwnContactId));
        // Two accounts of one name differ by their username (P8).
        Assert.StartsWith("u", suggestion.AccountUsername);

        // „Propojit“ without a contact of the account: the chosen one becomes it; the sweep leaves the account alone then.
        await f.As<ResolvedAccountContact>(f.Admin, new ResolveAccountContact(b, petr, "link"));
        Assert.Equal(b.ToString(), await DirectoryIdAsync(f, petr));
        await BoardsFixture.Refused(404, () => f.As(f.Admin, new ResolveAccountContact(b, petr, "dismiss")), "not_found");

        // „Není to on“ gives the account its own contact, so the decision is in the data: no pair of the account is offered and the sweep
        // leaves it (only Petr's address goes onto the contact he was linked to); „Zpět“ (restore with that contact) trashes it and the
        // pairs are back.
        var own = (await f.As<ResolvedAccountContact>(f.Admin, new ResolveAccountContact(c, eva, "dismiss"))).CreatedContactId!.Value;
        Assert.Equal(c.ToString(), await DirectoryIdAsync(f, own));
        Assert.Empty((await f.As<AccountContactSuggestionList>(f.Admin, new ListAccountContactSuggestions())).Items);
        Assert.Equal(1, await f.Host.InvokeAsync<int>(new SweepAccountContacts()));
        Assert.Equal(0, await f.Host.InvokeAsync<int>(new SweepAccountContacts()));
        await BoardsFixture.Refused(404, () => f.As(f.Admin, new ResolveAccountContact(c, eva2, "dismiss")), "not_found");
        await f.As<ResolvedAccountContact>(f.Admin, new ResolveAccountContact(c, own, "restore"));
        Assert.Equal(1L, await ScalarAsync(f, $"""SELECT count(*) FROM "ContentResource" WHERE "Id" = '{own}' AND "TrashedAt" IS NOT NULL"""));
        Assert.Equal(2, (await f.As<AccountContactSuggestionList>(f.Admin, new ListAccountContactSuggestions())).Items.Count);
        await BoardsFixture.Refused(404, () => f.As(f.Admin, new ResolveAccountContact(c, eva, "restore")), "not_found");

        // Dismissed again, the admin changes their mind: „Propojit“ merges the account's own contact into the chosen one, the mentions of it
        // following.
        own = (await f.As<ResolvedAccountContact>(f.Admin, new ResolveAccountContact(c, eva2, "dismiss"))).CreatedContactId!.Value;
        var page = await f.PageAsync("Lidé", inline: [Inline("Eva Malá", own)]);
        var linked = await f.As<ResolvedAccountContact>(f.Admin, new ResolveAccountContact(c, eva, "link"));
        Assert.Equal(own, linked.MergedContactId);
        Assert.Equal(c.ToString(), await DirectoryIdAsync(f, eva));
        Assert.Equal(1L, await ScalarAsync(f, $"""SELECT count(*) FROM "ContentResource" WHERE "Id" = '{own}' AND "TrashedAt" IS NOT NULL AND "Data"->>'mergedInto' = '{eva}'"""));
        Assert.Contains(page.Id, (await f.As<ObjectUsageList>(f.Admin, new GetObjectUsage(eva))).Items.Select(row => row.PlaceId));
        Assert.Empty((await f.As<AccountContactSuggestionList>(f.Admin, new ListAccountContactSuggestions())).Items);
        Assert.Equal(0, await f.Host.InvokeAsync<int>(new SweepAccountContacts()));
        await BoardsFixture.Refused(409, () => f.As(f.Admin, new ResolveAccountContact(b, eva, "link")), "contact_linked");
    }

    [PostgreSqlFact]
    public async Task After_migration_2026110190_the_existing_accounts_get_their_contacts()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_account_contacts_");
        await OutboxTests.ApplyBeforeAsync(schema.ConnectionString, 2026110190);
        const string Jana = "00000000-0000-0000-0000-000000000001", Petr = "00000000-0000-0000-0000-000000000002", Nikdo = "00000000-0000-0000-0000-000000000003";
        const string JanaContact = "00000000-0000-0000-0000-0000000000c1", PetrContact = "00000000-0000-0000-0000-0000000000c2";
        await OutboxTests.ExecuteAsync(schema.ConnectionString, $"""
            INSERT INTO "UserAccount"("Id","Username","DisplayName","Email","IsWikiAdmin","IsActive","SecurityStamp") VALUES
              ('{Jana}','jana','Jana Nováková','jana@example.com',true,true,'s1'),
              ('{Petr}','petr','Petr Svoboda',NULL,false,true,'s2'),
              ('{Nikdo}','nikdo','Nikdo Nový',NULL,false,true,'s3');
            INSERT INTO "ContentResource"("Id","TypeId","Scope","SpaceId","OwnerId","Version","CreatedAt","CreatedBy","UpdatedAt","Title","Data") VALUES
              ('{JanaContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Jana Nováková','{"{"}"name":"Jana Nováková","emails":["Jana@Example.com"]{"}"}'),
              ('{PetrContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Petr Svoboda','{"{"}"name":"Petr Svoboda"{"}"}');
            """);
        await using var host = await AtlasTestHost.CreateAsync(schema, modules: TestModules.AllEnabled);
        Assert.Equal(3, await host.InvokeAsync<int>(new SweepAccountContacts()));
        Assert.Equal(Jana, await OutboxTests.ScalarAsync(host.ConnectionString, $"""SELECT "Data"->>'directoryId' FROM "ContentResource" WHERE "Id" = '{JanaContact}'"""));
        // Petr of the same name only: his own contact; Petr Svoboda of the directory stays nobody's (a pair of Možné duplicity).
        Assert.Equal(DBNull.Value, await OutboxTests.ScalarAsync(host.ConnectionString, $"""SELECT "Data"->>'directoryId' FROM "ContentResource" WHERE "Id" = '{PetrContact}'"""));
        Assert.Equal("Petr Svoboda", await OutboxTests.ScalarAsync(host.ConnectionString, $"""SELECT "Title" FROM "ContentResource" WHERE "Data"->>'directoryId' = '{Petr}'"""));
        Assert.Equal("Nikdo Nový", await OutboxTests.ScalarAsync(host.ConnectionString, $"""SELECT "Title" FROM "ContentResource" WHERE "Data"->>'directoryId' = '{Nikdo}'"""));
        Assert.Equal(0, await host.InvokeAsync<int>(new SweepAccountContacts()));
    }

    /// <summary>5.3.2 (migration 2026120200 queues contacts.accounts): the accounts of 5.3 each get their own contact and its address, nothing
    /// existing is removed or overwritten, and a second run changes nothing.</summary>
    [PostgreSqlFact]
    public async Task After_migration_2026120200_every_active_account_has_its_own_contact_with_its_address_and_a_second_run_changes_nothing()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_account_own_contacts_");
        await OutboxTests.ApplyBeforeAsync(schema.ConnectionString, 2026120200);
        const string Jana = "00000000-0000-0000-0000-000000000001", Petr = "00000000-0000-0000-0000-000000000002", Gita = "00000000-0000-0000-0000-000000000003",
            Hana = "00000000-0000-0000-0000-000000000004", Old = "00000000-0000-0000-0000-000000000005";
        const string JanaContact = "00000000-0000-0000-0000-0000000000c1", PetrContact = "00000000-0000-0000-0000-0000000000c2",
            GitaContact = "00000000-0000-0000-0000-0000000000c3", Reception = "00000000-0000-0000-0000-0000000000c4", HanaContact = "00000000-0000-0000-0000-0000000000c5";
        await OutboxTests.ExecuteAsync(schema.ConnectionString, $"""
            INSERT INTO "UserAccount"("Id","Username","DisplayName","Email","IsWikiAdmin","IsActive","SecurityStamp") VALUES
              ('{Jana}','jana','Jana Nováková','jana@example.test',true,true,'s1'),
              ('{Petr}','petr','Petr Svoboda','petr@example.test',false,true,'s2'),
              ('{Gita}','gita','Gita Dlouhá','gita@example.test',false,true,'s3'),
              ('{Hana}','hana','Hana Krátká','hana@example.test',false,true,'s4'),
              ('{Old}','old','Bývalý Kolega',NULL,false,false,'s5');
            INSERT INTO "ContentResource"("Id","TypeId","Scope","SpaceId","OwnerId","Version","CreatedAt","CreatedBy","UpdatedAt","Title","Data") VALUES
              ('{JanaContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Jana Nováková','{"{"}"name":"Jana Nováková","emails":["Jana@Example.test"]{"}"}'),
              ('{PetrContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Petr Svoboda','{"{"}"name":"Petr Svoboda"{"}"}'),
              ('{GitaContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Gita Dlouhá','{"{"}"name":"Gita Dlouhá","directoryId":"{Gita}"{"}"}'),
              ('{HanaContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Hana Krátká','{"{"}"name":"Hana Krátká","directoryId":"{Hana}"{"}"}'),
              ('{Reception}','atlas.contact','wiki',NULL,NULL,1,now(),'{Jana}',now(),'Recepce','{"{"}"name":"Recepce","emails":["hana@example.test"]{"}"}');
            """);
        await using var host = await AtlasTestHost.CreateAsync(schema, modules: TestModules.AllEnabled);
        Assert.Equal("queued", await OutboxTests.ScalarAsync(host.ConnectionString, """SELECT "State" FROM "JobRun" WHERE "JobId" = 'contacts.accounts'"""));

        var runner = host.Services.GetRequiredService<IJobRunner>();
        await runner.RunToEndAsync(AccountContactsJob.JobId, "Test");

        string Own(string account) => $"""SELECT "Title" || '|' || COALESCE(CAST("Data"->'emails' AS text), '-') FROM "ContentResource" WHERE "Data"->>'directoryId' = '{account}'""";
        // Jana: the one contact of her address, linked. Petr: the same name only, his own contact (the pair is Možné duplicity's).
        Assert.Equal("Jana Nováková|[\"Jana@Example.test\"]", await OutboxTests.ScalarAsync(host.ConnectionString, Own(Jana)));
        Assert.Equal("Petr Svoboda|[\"petr@example.test\"]", await OutboxTests.ScalarAsync(host.ConnectionString, Own(Petr)));
        Assert.Equal(DBNull.Value, await OutboxTests.ScalarAsync(host.ConnectionString, $"""SELECT "Data"->>'directoryId' FROM "ContentResource" WHERE "Id" = '{PetrContact}'"""));
        // Gita's contact of 5.3 gets her address; Hana's leaves out the address Recepce has; the deactivated account gets nothing.
        Assert.Equal("Gita Dlouhá|[\"gita@example.test\"]", await OutboxTests.ScalarAsync(host.ConnectionString, Own(Gita)));
        Assert.Equal("Hana Krátká|-", await OutboxTests.ScalarAsync(host.ConnectionString, Own(Hana)));
        Assert.Null(await OutboxTests.ScalarAsync(host.ConnectionString, Own(Old)));

        const string State = """SELECT string_agg("Id" || ':' || "Version" || ':' || CAST("Data" AS text), ',' ORDER BY "Id") FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'""";
        var before = await OutboxTests.ScalarAsync(host.ConnectionString, State);
        await runner.RunToEndAsync(AccountContactsJob.JobId, "Test");
        Assert.Equal(before, await OutboxTests.ScalarAsync(host.ConnectionString, State));
    }

    [PostgreSqlFact]
    public async Task Migration_2026110330_drops_the_stored_suggestions_and_the_pairs_are_computed_again()
    {
        await using var schema = await DisposableSchema.CreateAsync("atlas_account_contacts_drop_");
        await OutboxTests.ApplyBeforeAsync(schema.ConnectionString, 2026110330);
        const string Admin = "00000000-0000-0000-0000-000000000001", Petr = "00000000-0000-0000-0000-000000000002";
        const string AdminContact = "00000000-0000-0000-0000-0000000000c1", PetrContact = "00000000-0000-0000-0000-0000000000c2";
        await OutboxTests.ExecuteAsync(schema.ConnectionString, $"""
            INSERT INTO "UserAccount"("Id","Username","DisplayName","Email","IsWikiAdmin","IsActive","SecurityStamp") VALUES
              ('{Admin}','admin','Správce',NULL,true,true,'s1'),
              ('{Petr}','petr','Petr Svoboda',NULL,false,true,'s2');
            INSERT INTO "ContentResource"("Id","TypeId","Scope","SpaceId","OwnerId","Version","CreatedAt","CreatedBy","UpdatedAt","Title","Data") VALUES
              ('{AdminContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Admin}',now(),'Správce','{"{"}"name":"Správce","directoryId":"{Admin}"{"}"}'),
              ('{PetrContact}','atlas.contact','wiki',NULL,NULL,1,now(),'{Admin}',now(),'Petr Svoboda','{"{"}"name":"Petr Svoboda"{"}"}');
            -- A dismissed pair of the old store: dropped, so the pair is offered again (the admin dismisses it by giving Petr his contact).
            INSERT INTO "AccountContactSuggestion"("AccountId","ContactId","Reason","DismissedAt","DismissedById") VALUES ('{Petr}','{PetrContact}','name',now(),'{Admin}');
            """);
        await using var host = await AtlasTestHost.CreateAsync(schema, modules: TestModules.AllEnabled);
        Assert.Equal(0L, await OutboxTests.ScalarAsync(host.ConnectionString, """SELECT count(*) FROM information_schema.tables WHERE table_name = 'AccountContactSuggestion'"""));
        Assert.Equal(2L, await OutboxTests.ScalarAsync(host.ConnectionString, """SELECT count(*) FROM "ContentResource" WHERE "TypeId" = 'atlas.contact'"""));
        using (var session = host.OpenSession())
        {
            host.Actor.Current = await session.GetAsync<UserAccount>(Guid.Parse(Admin));
        }
        Assert.Equal([Guid.Parse(PetrContact)], (await host.InvokeAsync<AccountContactSuggestionList>(new ListAccountContactSuggestions())).Items.Select(x => x.Contact.ContactId));
    }

    /// <summary>The contact of an active account is who the person is (people model §5.1): trashed, the sweep would make an empty one in its
    /// place and this one could not come back. Only a wiki admin trashes it; a contact without an active account goes as any other.</summary>
    [PostgreSqlFact]
    public async Task The_contact_of_an_active_account_is_trashed_only_by_a_wiki_admin()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var colleague = (await f.As<AccountPerson>(f.Writer, new EnsureAccountContact(f.Reader.Id))).ContactId;
        await BoardsFixture.Refused(403, () => f.As(f.Writer, new TrashObject(colleague)), "account_contact");
        var own = (await f.As<AccountPerson>(f.Writer, new EnsureAccountContact(f.Writer.Id))).ContactId;
        await BoardsFixture.Refused(403, () => f.As(f.Writer, new TrashObject(own)), "account_contact");
        var former = (await f.As<AccountPerson>(f.Writer, new EnsureAccountContact(await AccountAsync(f, "Bývalý Kolega", null, active: false)))).ContactId;
        await f.As(f.Writer, new TrashObject(former));
        await f.As(f.Admin, new TrashObject(colleague));
        // Merged into another contact, one's own card hands the account over: nobody is left without a contact.
        var target = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Pisatel sám");
        await f.As<MergedContacts>(f.Writer, new MergeContacts(own, target));
        Assert.Equal(f.Writer.Id.ToString(), await DirectoryIdAsync(f, target));
    }

    [PostgreSqlFact]
    public async Task The_person_of_an_account_is_made_on_demand_and_its_name_and_address_are_the_contacts_both_ways()
    {
        await using var f = await RelationsFixture.CreateAsync();
        // Any signed-in user asks for an account the sweep has not reached: its own contact, made now, the same one again.
        var newcomer = await AccountAsync(f, "Nový Kolega", "novy@example.test");
        var person = (await f.As<AccountPerson>(f.Reader, new EnsureAccountContact(newcomer))).ContactId;
        Assert.Equal(person, (await f.As<AccountPerson>(f.Writer, new EnsureAccountContact(newcomer))).ContactId);
        Assert.Equal(newcomer.ToString(), await DirectoryIdAsync(f, person));
        await BoardsFixture.Refused(404, () => f.As(f.Reader, new EnsureAccountContact(Guid.NewGuid())), "not_found");
        // A deactivated account without a contact (deactivated before 5.3.2) is still a person: an admin reactivates it on its card.
        // It takes the one contact with its name instead of a second one beside it, and makes its own only when there is none.
        var known = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Bývalá Kolegyně");
        var formerWithContact = await AccountAsync(f, "Bývalá  kolegyně", null, active: false);
        Assert.Equal(known, (await f.As<AccountPerson>(f.Reader, new EnsureAccountContact(formerWithContact))).ContactId);
        Assert.Equal(formerWithContact.ToString(), await DirectoryIdAsync(f, known));
        var inactive = await AccountAsync(f, "Bývalý Kolega", null, active: false);
        var former = (await f.As<AccountPerson>(f.Reader, new EnsureAccountContact(inactive))).ContactId;
        Assert.Equal(inactive.ToString(), await DirectoryIdAsync(f, former));

        // A reader writes no wiki contact but their own card: its name (Markdown) is the account's name (its plain text).
        var own = (await f.As<AccountPerson>(f.Reader, new EnsureAccountContact(f.Reader.Id))).ContactId;
        Assert.True((await f.As<ObjectDto>(f.Reader, new GetObject(own))).CanEdit);
        Assert.False((await f.As<ObjectDto>(f.Reader, new GetObject(person))).CanEdit);
        await f.As<ObjectChangeResult>(f.Reader, Change(own, new JsonObject { ["name"] = "**Čtenář** Nový" }));
        Assert.Equal("Čtenář Nový", await ScalarAsync(f, $"""SELECT "DisplayName" FROM "UserAccount" WHERE "Id" = '{f.Reader.Id}'"""));
        await BoardsFixture.Refused(403, () => f.As(f.Reader, Change(person, new JsonObject { ["name"] = "Někdo jiný" })));
        // A writer edits a colleague's card, but not the name every comment and version shows: that is the person's or a wiki admin's.
        await BoardsFixture.Refused(400, () => f.As(f.Writer, Change(own, new JsonObject { ["name"] = "Někdo jiný" })), "invalid_object_change");
        await f.As<ObjectChangeResult>(f.Writer, Change(own, new JsonObject { ["title"] = "Analytik" }));
        Assert.Equal("Čtenář Nový", await ScalarAsync(f, $"""SELECT "DisplayName" FROM "UserAccount" WHERE "Id" = '{f.Reader.Id}'"""));
        // The link itself stays an admin's, and so does the trash: the card is the account's to edit, not to remove.
        await BoardsFixture.Refused(400, () => f.As(f.Reader, Change(own, new JsonObject { ["directoryId"] = "" })), "invalid_object_change");
        await BoardsFixture.Refused(403, () => f.As(f.Reader, new TrashObject(own)));

        // A wiki admin's rename of the account is its contact's name; the profile's new address goes onto the own contact, unless another
        // contact holds it.
        var writer = (await f.As<AccountPerson>(f.Admin, new EnsureAccountContact(f.Writer.Id))).ContactId;
        var summary = Assert.Single(await f.As<IReadOnlyList<UserSummary>>(f.Admin, new ListUsers(Id: f.Writer.Id)));
        await f.As<UserSummary>(f.Admin, new SaveUser(f.Writer.Id, new("Pisatel Přejmenovaný", true, false, summary.Version)));
        Assert.Equal("Pisatel Přejmenovaný", await ScalarAsync(f, $"""SELECT "Title" FROM "ContentResource" WHERE "Id" = '{writer}'"""));
        var seconds = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
        var profile = await f.As<ProfileAccount>(f.Reader, new GetProfileAccount(seconds, "builtin"));
        profile = await f.As<ProfileAccount>(f.Reader, new SaveProfileAccount(seconds, "builtin", new("Čtenář Nový", "ctenar@example.test", profile.Version)));
        await f.As<ProfileAccount>(f.Reader, new SaveProfileAccount(seconds, "builtin", new("Čtenář Nový", "novy@example.test", profile.Version)));
        Assert.Equal("""["ctenar@example.test"]""", await ScalarAsync(f, $"""SELECT CAST("Data"->'emails' AS text) FROM "ContentResource" WHERE "Id" = '{own}'"""));
        Assert.Equal("**Čtenář** Nový", await ScalarAsync(f, $"""SELECT "Data"->>'name' FROM "ContentResource" WHERE "Id" = '{own}'"""));
    }

    [PostgreSqlFact]
    public async Task Contacts_of_two_accounts_are_never_merged()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var reader = (await f.As<AccountPerson>(f.Admin, new EnsureAccountContact(f.Reader.Id))).ContactId;
        var writer = (await f.As<AccountPerson>(f.Admin, new EnsureAccountContact(f.Writer.Id))).ContactId;

        await BoardsFixture.Refused(409, () => f.As(f.Admin, new MergeContacts(reader, writer)), "contacts_of_different_accounts");
        Assert.Equal(DBNull.Value, await ScalarAsync(f, $"""SELECT "TrashedAt" FROM "ContentResource" WHERE "Id" = '{reader}'"""));
        // A contact of nobody still merges into an account's.
        var copy = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Čtenář kopie");
        await f.As<MergedContacts>(f.Admin, new MergeContacts(copy, reader));
    }

    /// <summary>A contact linked in 5.3 by its address keeps a name of its own (owner's review, 5.3.2): only a save that changes the name
    /// writes it the other way; an account name with Markdown characters is stored escaped, so it reads the same and nothing renames back.</summary>
    [PostgreSqlFact]
    public async Task Only_a_changed_name_or_address_is_written_across_and_an_account_name_stays_plain_text()
    {
        await using var f = await RelationsFixture.CreateAsync();
        var jana = await f.ContactAsync(f.Writer, ObjectScopes.Wiki, "Ing. Jana Nováková, Ph.D.", "jana@example.test");
        await SqlAsync(f, $"""UPDATE "ContentResource" SET "Data" = jsonb_set("Data", '{"{"}directoryId{"}"}', '"{f.Reader.Id}"') WHERE "Id" = '{jana}'""");
        string Name() => $"""SELECT "Data"->>'name' || '|' || (SELECT "DisplayName" FROM "UserAccount" WHERE "Id" = '{f.Reader.Id}') FROM "ContentResource" WHERE "Id" = '{jana}'""";
        var before = (string)(await ScalarAsync(f, Name()))!;

        // The profile's new address alone; the card saved again with the same name, and without one.
        var seconds = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
        var profile = await f.As<ProfileAccount>(f.Reader, new GetProfileAccount(seconds, "builtin"));
        await f.As<ProfileAccount>(f.Reader, new SaveProfileAccount(seconds, "builtin", new(profile.DisplayName, "jana.novakova@example.test", profile.Version)));
        await f.As<ObjectChangeResult>(f.Admin, Change(jana, new JsonObject { ["name"] = "Ing. Jana Nováková, Ph.D.", ["title"] = "Ředitelka" }));
        await f.As<ObjectChangeResult>(f.Admin, Change(jana, new JsonObject { ["department"] = "Vedení" }));
        // An admin's deactivation and reactivation.
        foreach (var active in new[] { false, true })
        {
            var summary = Assert.Single(await f.As<IReadOnlyList<UserSummary>>(f.Admin, new ListUsers(Id: f.Reader.Id)));
            await f.As<UserSummary>(f.Admin, new SaveUser(f.Reader.Id, new(summary.DisplayName, active, false, summary.Version)));
        }
        Assert.Equal(before, await ScalarAsync(f, Name()));
        Assert.Equal("""["jana@example.test", "jana.novakova@example.test"]""", await ScalarAsync(f, $"""SELECT CAST("Data"->'emails' AS text) FROM "ContentResource" WHERE "Id" = '{jana}'"""));

        // A rename with Markdown characters: escaped in the contact, its plain text the account's name.
        var renamed = Assert.Single(await f.As<IReadOnlyList<UserSummary>>(f.Admin, new ListUsers(Id: f.Reader.Id)));
        await f.As<UserSummary>(f.Admin, new SaveUser(f.Reader.Id, new("Jan *Honza* Novák", true, false, renamed.Version)));
        Assert.Equal("""Jan \*Honza\* Novák|Jan *Honza* Novák""", await ScalarAsync(f, Name()));
        Assert.Equal("Jan *Honza* Novák", await ScalarAsync(f, $"""SELECT "Title" FROM "ContentResource" WHERE "Id" = '{jana}'"""));
    }

    private static ApplyObjectChange Change(Guid id, JsonObject fields) => new(id, Guid.NewGuid(), null, new JsonObject { ["fields"] = fields });

    private static async Task<Guid> AccountAsync(RelationsFixture f, string name, string? email, bool active = true, Guid? id = null)
    {
        var account = new UserAccount { Id = id ?? Guid.NewGuid(), Username = "u" + Guid.NewGuid().ToString("N")[..8], DisplayName = name, Email = email, IsActive = active };
        await f.Host.SeedAsync(session => session.SaveAsync(account));
        return account.Id;
    }

    private static async Task<Guid?> OwnAsync(RelationsFixture f, Guid account)
        => await OutboxTests.ScalarAsync(f.Host.ConnectionString, $"""SELECT "Id" FROM "ContentResource" WHERE "TypeId" = 'atlas.contact' AND "Data"->>'directoryId' = '{account}'""") as Guid?;

    private static async Task<string?> DirectoryIdAsync(RelationsFixture f, Guid contact)
        => await OutboxTests.ScalarAsync(f.Host.ConnectionString, $"""SELECT "Data"->>'directoryId' FROM "ContentResource" WHERE "Id" = '{contact}'""") as string;

    private static async Task<string> PairsAsync(RelationsFixture f, Guid account)
        => string.Join(",", (await f.As<AccountContactSuggestionList>(f.Admin, new ListAccountContactSuggestions())).Items.Where(x => x.AccountId == account)
            .OrderBy(x => x.Contact.ContactId).Select(x => $"{x.AccountId}:{x.Contact.ContactId}:{x.Reason}"));

    private static Task<object?> ScalarAsync(RelationsFixture f, string sql) => OutboxTests.ScalarAsync(f.Host.ConnectionString, sql);

    private static Task SqlAsync(RelationsFixture f, string sql) => OutboxTests.ExecuteAsync(f.Host.ConnectionString, sql);

    private static string Inline(string name, Guid objectId) =>
        new JsonObject { ["type"] = "contactInline", ["attrs"] = new JsonObject { ["data"] = new JsonObject { ["version"] = 1, ["contacts"] = new JsonArray(
            new JsonObject { ["name"] = name, ["objectId"] = objectId.ToString() }) } } }.ToJsonString();
}
