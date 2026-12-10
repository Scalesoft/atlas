using System.Globalization;
using NHibernate.Linq;
using Atlas.Server.Features.Auth.OpenIdConnect.Domain;
using Atlas.Server.Features.Auth.Domain;
using Atlas.Server.Features.Administration.Contracts;
using Atlas.Server.Features.Administration.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Administration.Queries;

internal static class ProfileAccountReader
{
    /// <summary>The cookie owns the current session facts; the projection owns the stored ones. Claims arrive as raw
    /// strings on the message so the handler stays free of HttpContext.</summary>
    public static async Task<ProfileAccount> ReadAsync(ISession session, Guid id, string? authTime, string? authenticationMethod, CancellationToken ct)
    {
        // The account and its last sign-in in one round trip.
        var account = (from u in session.Query<UserAccount>()
                       join r in session.Query<UserAccountRevision>() on u.Id equals r.UserId
                       where u.Id == id && r.ActiveTo == null
                       select new ProfileAccountView
                       {
                           Id = u.Id, DisplayName = u.DisplayName, Email = u.Email, ActiveFrom = r.ActiveFrom,
                           HasBuiltinCredential = session.Query<BuiltinCredential>().Any(c => c.UserId == u.Id),
                           HasExternalIdentity = session.Query<ExternalIdentity>().Any(e => e.UserId == u.Id && e.ActiveTo == null),
                       }).ToFuture();
        var signIn = session.Query<UserSignIn>().Where(s => s.UserId == id).OrderByDescending(s => s.AuthenticatedAt).ThenByDescending(s => s.Id)
            .Select(s => new { s.AuthenticatedAt, s.AuthenticationMethod }).Take(1).ToFuture();
        var row = (await account.GetEnumerableAsync(ct)).SingleOrDefault() ?? throw new ApiException(401, "Přihlášení vypršelo.");
        if ((await signIn.GetEnumerableAsync(ct)).SingleOrDefault() is { } last)
        {
            row.LastSignInAt = last.AuthenticatedAt;
            row.LastSignInMethod = last.AuthenticationMethod;
        }
        var source = row.HasBuiltinCredential ? row.HasExternalIdentity ? "linked" : "builtin" : "external";
        DateTimeOffset? authenticatedAt = null;
        if (long.TryParse(authTime, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seconds)
            && seconds >= DateTimeOffset.MinValue.ToUnixTimeSeconds() && seconds <= DateTimeOffset.MaxValue.ToUnixTimeSeconds())
        {
            authenticatedAt = DateTimeOffset.FromUnixTimeSeconds(seconds);
        }
        return new ProfileAccount(row.DisplayName, row.Email, AdministrationVersion.Format(row.ActiveFrom), source, true, true,
            authenticatedAt, authenticationMethod, row.LastSignInAt, row.LastSignInMethod);
    }
}
