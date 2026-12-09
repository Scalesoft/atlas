using Atlas.Server.Features.PersonalApi.Domain;
using ISession = NHibernate.ISession;
using NHibernate.Linq;

namespace Atlas.Server.Features.PersonalApi.Queries;

internal static class ApiTokenCollections
{
    /// <summary>Initializes the scope and channel sets of the listed tokens in two queries instead of two per token.</summary>
    public static async Task LoadAsync(ISession session, IList<PersonalApiToken> tokens, CancellationToken ct)
    {
        if (tokens.Count == 0)
        {
            return;
        }
        var ids = tokens.Select(t => t.Id).ToArray();
        await session.Query<PersonalApiToken>().Where(t => ids.Contains(t.Id)).FetchMany(t => t.Scopes).ToListAsync(ct);
        await session.Query<PersonalApiToken>().Where(t => ids.Contains(t.Id)).FetchMany(t => t.Channels).ToListAsync(ct);
    }
}
