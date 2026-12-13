using Atlas.Server.Features.Pages.Contracts;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Platform.Objects;
using NHibernate.Criterion;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Pages.Objects;

/// <summary>
/// The page view <c>page:{pageId}</c>: the page and the contacts it shows (F4), so a contact changed anywhere reaches the open page live.
/// They come from the revision each participant reads (PageReader): its readers' contacts from the published revision, or the working
/// one of a live page; those only the working revision adds go to its writers alone, as „Použito na“ keeps drafts to them. A changed
/// publication mode reads it again: the page's own one with its row (PageChangeListener), the space's in SaveSpaceSettingsHandler.
/// </summary>
public sealed class PageObjectView(ISession session) : IObjectView
{
    /// <summary>The most contacts a page view follows, as many as its bundle answers (GetPageWithBundle); the rest show what they were read as.</summary>
    public const int MaxContacts = 200;

    public string Kind => "page";

    public string TypeId => PagesAtlasModule.ContentType;

    public async Task<IReadOnlyCollection<Guid>> MembersAsync(Guid viewId, CancellationToken ct) => (await MembershipAsync(viewId, ct)).Members;

    public async Task<ViewMembership> MembershipAsync(Guid viewId, CancellationToken ct)
    {
        if (await session.GetAsync<Page>(viewId, ct) is not { } page)
        {
            return new ViewMembership([], new HashSet<Guid>());
        }
        var revisions = await session.QueryOver<PageRevision>()
            .Where(Restrictions.Or(Restrictions.Where<PageRevision>(x => x.PageId == viewId && x.ActiveTo == null),
                Restrictions.Where<PageRevision>(x => x.Id == page.PublishedRevisionId)))
            .Select(x => x.Id, x => x.ContentJson)
            .ListAsync<object[]>(ct);
        var working = revisions.Where(row => (Guid)row[0] != page.PublishedRevisionId).Select(Contacts).FirstOrDefault();
        var published = revisions.Where(row => (Guid)row[0] == page.PublishedRevisionId).Select(Contacts).FirstOrDefault();
        // The working revision is the published one: nothing is a draft.
        working ??= published ?? [];
        HashSet<Guid> everyone = published is null ? [] : await PublicationModes.EffectiveAsync(session, page, ct) == PublicationMode.Live ? working : published;
        return new ViewMembership(everyone.Union(working).Take(MaxContacts).ToArray(), working.Except(everyone).ToHashSet());
    }

    private static HashSet<Guid> Contacts(object[] row) => PageBundle.ReferencedIds((string)row[1]).Contacts.ToHashSet();
}
