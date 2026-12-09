using System.Text.RegularExpressions;
using Atlas.Server.Features.Auth.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Auth.Commands;

public sealed partial class MarkReleaseNotesSeenHandler
{
    private readonly ISession m_session;
    private readonly ICurrentActor m_actor;

    public MarkReleaseNotesSeenHandler(ISession session, ICurrentActor actor)
    {
        m_session = session;
        m_actor = actor;
    }

    public async Task Handle(MarkReleaseNotesSeen command, CancellationToken ct)
    {
        var user = await m_actor.RequireAsync(ct);
        // Only a released version has notes; a development build ("3.5.0-dev") never asks.
        if (command.Version is null || !Release().IsMatch(command.Version))
        {
            throw new ApiException(400, "Neplatná verze.");
        }
        // An upsert: the account's key held, so two requests of one account never both insert.
        await new AtlasLocks(m_session).AcquireAdvisoryAsync($"release-notes:{user.Id:D}", ct);
        if (await m_session.GetAsync<UserReleaseNotes>(user.Id, ct) is { } seen)
        {
            seen.SeenVersion = command.Version;
        }
        else
        {
            await m_session.SaveAsync(new UserReleaseNotes { UserId = user.Id, SeenVersion = command.Version }, ct);
        }
    }

    [GeneratedRegex(@"^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}\z")]
    private static partial Regex Release();
}
