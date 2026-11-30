using Atlas.Server.Features.Attachments.Domain;
using Atlas.Server.Features.PageDecorations.Domain;
using Atlas.Server.Features.PageOrganization.Domain;
using Atlas.Server.Features.PersonalLibrary.Domain;
using Atlas.Server.Features.SpaceCovers.Domain;
using Atlas.Server.Platform.Validation;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.PageDecorations;

public sealed class PageDecorationHandler(ISession session, PersonalPageGuard guard, OrganizationLocks locks, PageDecorationReader reader)
{
    // Spaces and page icons share one catalog of icons and colours.
    private static IReadOnlySet<string> Icons => AppearanceCatalog.Icons;
    private static IReadOnlySet<string> Colors => AppearanceCatalog.Colors;

    public async Task<PageDecorationState> Handle(GetPageDecoration query, CancellationToken ct)
    {
        await guard.RequirePageAsync(query.PageId, false, ct);
        var page = await session.GetAsync<Page>(query.PageId, ct);
        var decoration = await reader.ReadAsync(query.PageId, ct);
        return new(decoration, await reader.ResolveAsync(page.SpaceId, decoration, ct));
    }

    public async Task<PageDecorationState> Handle(SetPageDecoration command, CancellationToken ct)
    {
        // A readable page without EditContent answers 403, anything else 404.
        var (page, _) = await locks.LockPageAsync(command.PageId, false, AccessOperation.EditContent, ct);
        var request = command.Request;
        if ((request.Icon is null) != (request.Color is null)
            || request.Icon is not null && (!Icons.Contains(request.Icon) || !Colors.Contains(request.Color!)))
            throw new ApiException(400, "Vyberte podporovanou ikonu a barvu.");

        var current = await session.GetAsync<PageDecoration>(command.PageId, ct);
        if (current?.RevisionId != request.ExpectedRevisionId)
            throw new ApiException(409, "Vzhled stránky byl změněn. Načtěte ho znovu.", "decoration_changed");
        var header = request.HeaderImage is null
            ? (current?.HeaderImage ?? PageHeaderImage.Inherit, current?.HeaderCatalogKey, current?.HeaderAttachmentId, current?.HeaderTinted ?? false)
            : await HeaderAsync(page.Id, request, ct);
        if (current is not null && current.Icon == request.Icon && current.Color == request.Color
            && (current.HeaderImage, current.HeaderCatalogKey, current.HeaderAttachmentId, current.HeaderTinted) == header
            || current is null && request.Icon is null && header.Item1 == PageHeaderImage.Inherit)
            return await StateAsync(page.SpaceId, current, ct);

        if (current is null)
        {
            current = new PageDecoration { PageId = command.PageId };
            await session.SaveAsync(current, ct);
        }
        current.Icon = request.Icon;
        current.Color = request.Color;
        (current.HeaderImage, current.HeaderCatalogKey, current.HeaderAttachmentId, current.HeaderTinted) = header;
        current.RevisionId = Guid.CreateVersion7();
        await session.FlushAsync(ct);
        return await StateAsync(page.SpaceId, current, ct);
    }

    private async Task<PageDecorationState> StateAsync(Guid spaceId, PageDecoration? row, CancellationToken ct)
    {
        var decoration = row is null ? null : PageDecorationReader.Describe(row, await PageDecorationReader.AttachmentGoneAsync(session, row, ct));
        return new(decoration, await reader.ResolveAsync(spaceId, decoration, ct));
    }

    /// <summary>The requested header image, checked: a drawing the catalog knows, or an image attached to this very page.</summary>
    private async Task<(PageHeaderImage, string?, Guid?, bool)> HeaderAsync(Guid pageId, SetPageDecorationRequest request, CancellationToken ct)
    {
        var mode = Enum.GetValues<PageHeaderImage>().Where(x => x.ToString() == request.HeaderImage).Cast<PageHeaderImage?>().FirstOrDefault()
            ?? throw new ApiException(400, "Vyberte obrázek v záhlaví: podle prostoru, kresbu z katalogu, obrázek z příloh stránky, nebo bez obrázku.");
        if ((request.HeaderCatalogKey is not null) != (mode == PageHeaderImage.Catalog) || (request.HeaderAttachmentId is not null) != (mode == PageHeaderImage.Attachment))
            throw new ApiException(400, "Kresba patří jen k volbě Catalog, příloha jen k volbě Attachment.");
        if (mode == PageHeaderImage.Catalog && !CoverCatalog.Knows(request.HeaderCatalogKey))
            throw new ApiException(400, "Tato kresba v katalogu není. Vyberte jinou.");
        // Ownership as for images in the content: another page's attachment, a deleted one or a file that is no image is refused.
        if (mode == PageHeaderImage.Attachment && await session.GetAsync<Attachment>(request.HeaderAttachmentId!.Value, ct) is var attachment
            && (attachment is not { ActiveTo: null, IsImage: true } || attachment.PageId != pageId))
            throw new ApiException(400, "Vyberte obrázek z příloh této stránky.");
        return (mode, request.HeaderCatalogKey, request.HeaderAttachmentId, mode == PageHeaderImage.Attachment && request.HeaderTinted);
    }
}
