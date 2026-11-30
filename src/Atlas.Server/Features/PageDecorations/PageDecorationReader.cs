using NHibernate;
using NHibernate.Criterion;
using Atlas.Server.Features.Attachments.Domain;
using Atlas.Server.Features.PageDecorations.Domain;
using Atlas.Server.Features.SpaceCovers.Contracts;
using Atlas.Server.Features.SpaceCovers.Domain;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.PageDecorations;

/// <summary>Metadata projection for callers that already checked page visibility.</summary>
public sealed class PageDecorationReader(ISession session)
{
    public async Task<PageDecorationDto?> ReadAsync(Guid pageId, CancellationToken ct)
    {
        var row = await session.GetAsync<PageDecoration>(pageId, ct);
        return row is null ? null : Describe(row, await AttachmentGoneAsync(session, row, ct));
    }

    public async Task<IReadOnlyDictionary<Guid, PageDecorationDto>> ReadManyAsync(Guid[] pageIds, CancellationToken ct)
    {
        if (pageIds.Length == 0) return new Dictionary<Guid, PageDecorationDto>();
        // The ids travel as one text parameter, not one parameter per page: PostgreSQL takes at most 65,535 per statement, and
        // the statement keeps one shape whatever the page count.
        var rows = await session.QueryOver<PageDecoration>()
            .Where(Expression.Sql("{alias}.\"PageId\" = ANY(CAST(string_to_array(?, ',') AS uuid[]))", string.Join(',', pageIds), NHibernateUtil.String))
            .Take(pageIds.Length).ListAsync(ct);
        // A header attachment is checked only where a page has one: one more statement for those pages only.
        var attached = rows.Where(x => x.HeaderImage == PageHeaderImage.Attachment).Select(x => x.HeaderAttachmentId!.Value).ToArray();
        var live = attached.Length == 0 ? [] : (await session.QueryOver<Attachment>()
            .WhereRestrictionOn(x => x.Id).IsIn(attached).And(x => x.ActiveTo == null).Select(x => x.Id).ListAsync<Guid>(ct)).ToHashSet();
        return rows.ToDictionary(row => row.PageId, row => Describe(row, row.HeaderImage == PageHeaderImage.Attachment && !live.Contains(row.HeaderAttachmentId!.Value)));
    }

    /// <summary>A page whose header attachment has been deleted shows no image: it reads as None.</summary>
    public static PageDecorationDto Describe(PageDecoration row, bool attachmentGone = false) => attachmentGone
        ? new(row.RevisionId, row.Icon, row.Color, nameof(PageHeaderImage.None))
        : new(row.RevisionId, row.Icon, row.Color, row.HeaderImage.ToString(), row.HeaderCatalogKey, row.HeaderAttachmentId, row.HeaderTinted);

    public static async Task<bool> AttachmentGoneAsync(ISession session, PageDecoration row, CancellationToken ct) =>
        row.HeaderImage == PageHeaderImage.Attachment && await session.GetAsync<Attachment>(row.HeaderAttachmentId!.Value, ct) is not { ActiveTo: null };

    /// <summary>The image the page shows above its title: its own choice, else the space's image when the space switched it on. With
    /// <paramref name="publicOnly"/> (a public link) a space's uploaded image is left out: it is not public, a drawing is.</summary>
    public async Task<PageHeaderImageDto?> ResolveAsync(Guid spaceId, PageDecorationDto? decoration, CancellationToken ct, bool publicOnly = false)
    {
        switch (decoration?.HeaderImage)
        {
            case nameof(PageHeaderImage.None):
                return null;
            case nameof(PageHeaderImage.Catalog):
                return CoverCatalog.Knows(decoration.HeaderCatalogKey) ? new(nameof(PageHeaderImage.Catalog), decoration.HeaderCatalogKey, null, null, true) : null;
            case nameof(PageHeaderImage.Attachment):
                return new(nameof(PageHeaderImage.Attachment), null, decoration.HeaderAttachmentId, null, decoration.HeaderTinted);
        }
        var space = await session.GetAsync<Space>(spaceId, ct);
        if (space?.PageHeaderImage != SpacePageHeaderImage.SpaceCover) return null;
        var cover = SpaceCoverDto.From(await SpaceCoverHistory.CurrentAsync(session, spaceId, ct), space);
        return cover switch
        {
            { Source: nameof(SpaceCoverSource.Upload), Version: { } version } when !publicOnly => new("SpaceCover", null, null, version, cover.Tinted),
            { Source: nameof(SpaceCoverSource.Catalog) or nameof(SpaceCoverSource.Auto), CatalogKey: { } key } => new(nameof(PageHeaderImage.Catalog), key, null, null, true),
            _ => null
        };
    }
}
