using System.Net;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Contacts;

/// <summary>What HTTP adds to the people model's reads (5.3.2): the routes, the JSON names the web binds and the 404 of an unknown account.</summary>
public sealed class PeopleHttpTests
{
    [PostgreSqlFact]
    public async Task The_person_of_an_account_the_own_contact_of_me_and_the_own_audit_are_served()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_people_http_");
        using var client = site.Client();
        var me = (await site.CompleteSetupAsync(client))["id"]!.GetValue<Guid>();

        var person = await AtlasHttpSite.Json(await client.GetAsync($"/api/people/by-account/{me}"), HttpStatusCode.OK);
        var contactId = person["contactId"]!.GetValue<Guid>();
        Assert.Equal(contactId, (await AtlasHttpSite.Json(await client.GetAsync("/api/auth/me"), HttpStatusCode.OK))["contactId"]!.GetValue<Guid>());
        var missing = await AtlasHttpSite.Json(await client.GetAsync($"/api/people/by-account/{Guid.NewGuid()}"), HttpStatusCode.NotFound);
        Assert.Equal("not_found", missing["code"]!.GetValue<string>());

        var audit = await AtlasHttpSite.Json(await client.GetAsync("/api/access/me/audit?limit=5"), HttpStatusCode.OK);
        Assert.All(audit["items"]!.AsArray(), item => Assert.Equal(me, item!["userId"]!.GetValue<Guid>()));
        Assert.NotNull(audit["hasMore"]);
    }
}
