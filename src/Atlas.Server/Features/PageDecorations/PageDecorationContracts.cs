namespace Atlas.Server.Features.PageDecorations;

/// <param name="HeaderImage">5.3 header image of the page: Inherit (the space's setting), Catalog (<paramref name="HeaderCatalogKey"/>),
/// Attachment (<paramref name="HeaderAttachmentId"/>, an image attached to the page; <paramref name="HeaderTinted"/> blends it into the space's
/// colours) or None. An attachment deleted since reads as None.</param>
public sealed record PageDecorationDto(Guid RevisionId, string? Icon, string? Color, string HeaderImage = "Inherit", string? HeaderCatalogKey = null,
    Guid? HeaderAttachmentId = null, bool HeaderTinted = false);

/// <summary>The image a page shows above its title, its own or the space's: Source Catalog (a built-in drawing, CatalogKey, always in the
/// space's colours), Attachment (an image of the page, AttachmentId) or SpaceCover (the image uploaded to the space, /api/spaces/{id}/cover?v=Version).
/// Null when it shows none.</summary>
public sealed record PageHeaderImageDto(string Source, string? CatalogKey, Guid? AttachmentId, string? Version, bool Tinted);

public sealed record PageDecorationState(PageDecorationDto? Decoration, PageHeaderImageDto? HeaderImage = null);

/// <param name="HeaderImage">Inherit, Catalog, Attachment or None; null keeps the current choice (and ignores the other header members).</param>
public sealed record SetPageDecorationRequest(string? Icon, string? Color, Guid? ExpectedRevisionId, string? HeaderImage = null,
    string? HeaderCatalogKey = null, Guid? HeaderAttachmentId = null, bool HeaderTinted = false);
public sealed record AppearanceColorDto(string Id, string Hue, int Tone);
/// <summary>Icon ids (filtered and bounded), the total number of matching icons, the palette and the legacy colours that are still accepted.</summary>
public sealed record AppearanceCatalogDto(IReadOnlyList<string> Icons, int IconTotal, IReadOnlyList<AppearanceColorDto> Colors, IReadOnlyList<string> LegacyColors);
public sealed record GetPageDecoration(Guid PageId);
public sealed record SetPageDecoration(Guid PageId, SetPageDecorationRequest Request);
