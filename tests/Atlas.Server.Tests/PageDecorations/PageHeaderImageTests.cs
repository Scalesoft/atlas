using Atlas.Server.Features.Attachments.Contracts;
using Atlas.Server.Features.Attachments.Queries;
using Atlas.Server.Features.PageDecorations;
using Atlas.Server.Features.PageOrganization.Contracts;
using Atlas.Server.Features.PageOrganization.Queries;
using Atlas.Server.Features.SpaceCovers.Commands;
using Atlas.Server.Features.SpaceCovers.Contracts;
using Atlas.Server.Features.SpaceCovers.Domain;
using Atlas.Server.Tests.PersonalLibrary;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.PageDecorations;

/// <summary>5.3 page header image (plan §7a): the page's own choice next to its icon, else the space's image when the space switched it on.</summary>
public sealed class PageHeaderImageTests
{
    [PostgreSqlFact]
    public async Task A_page_inherits_the_space_image_once_the_space_switches_it_on_and_overrides_it()
    {
        await using var f = await PersonalLibraryFixture.CreateAsync();
        var page = await f.Create("Zálohy");
        var drawing = CoverCatalog.Entries[0].Id;
        await f.As<SpaceCoverChange>(f.Admin, new ChooseSpaceCover(f.SpaceId, "Catalog", drawing));
        // Off by default: the space has an image, its pages show none.
        Assert.Null(await Resolve(f, page.Id));

        await f.Execute("""UPDATE "Space" SET "PageHeaderImage"='SpaceCover' WHERE "Id"=:id""", f.SpaceId);
        Assert.Equal(new PageHeaderImageDto("Catalog", drawing, null, null, true), await Resolve(f, page.Id));

        // The page's icon alone keeps inheriting; Bez obrázku overrides the space, and back to Podle prostoru inherits again.
        var icon = (await Save(f, page.Id, new("folder", "blue", null))).Decoration!;
        Assert.Equal("Inherit", icon.HeaderImage);
        var none = await Save(f, page.Id, new("folder", "blue", icon.RevisionId, "None"));
        Assert.Null(await Resolve(f, page.Id));
        Assert.Equal("None", Assert.Single((await f.As<PageTreeDto>(f.Writer, new GetPageTree(f.SpaceId))).Items).Decoration!.HeaderImage);
        var own = CoverCatalog.Entries[1].Id;
        var catalog = await Save(f, page.Id, new("folder", "blue", none.Decoration!.RevisionId, "Catalog", own));
        Assert.Equal(new PageHeaderImageDto("Catalog", own, null, null, true), await Resolve(f, page.Id));
        // Without header members the request keeps the choice (an older client, MCP setting the icon only).
        var kept = await Save(f, page.Id, new("star", "rose", catalog.Decoration!.RevisionId));
        Assert.Equal(("Catalog", own), (kept.Decoration!.HeaderImage, kept.Decoration.HeaderCatalogKey));
        await Save(f, page.Id, new("star", "rose", kept.Decoration.RevisionId, "Inherit"));
        Assert.Equal(drawing, (await Resolve(f, page.Id))!.CatalogKey);
    }

    [PostgreSqlFact]
    public async Task Only_an_image_attached_to_the_page_is_accepted_and_a_deleted_one_reads_as_no_image()
    {
        await using var f = await PersonalLibraryFixture.CreateAsync();
        var page = await f.Create("Kancelář");
        var other = await f.Create("Jiná stránka");
        var photo = await Attach(f, page.Id, true);
        var file = await Attach(f, page.Id, false);
        var foreign = await Attach(f, other.Id, true);
        foreach (var (mode, key, attachment) in new (string, string?, Guid?)[]
                 {
                     ("Attachment", null, foreign), ("Attachment", null, file), ("Attachment", null, Guid.NewGuid()), ("Attachment", null, null),
                     ("Catalog", "no-such-drawing", null), ("Catalog", null, null), ("None", CoverCatalog.Entries[0].Id, null), ("Photo", null, null)
                 })
            Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => Save(f, page.Id, new(null, null, null, mode, key, attachment)))).Status);

        var saved = await Save(f, page.Id, new(null, null, null, "Attachment", null, photo, true));
        Assert.Equal(("Attachment", photo, true), (saved.Decoration!.HeaderImage, saved.Decoration.HeaderAttachmentId, saved.Decoration.HeaderTinted));
        Assert.Equal(new PageHeaderImageDto("Attachment", null, photo, null, true), await Resolve(f, page.Id));

        // A reader of the published page may open the header image although its text does not use it, as the icon reaches it at once.
        await f.Pages.PublishAsync(page.Id, new(1), f.Writer, default);
        Assert.Equal(photo, (await f.As<AttachmentContentDto>(f.Reader, new OpenAttachment(photo, true))).Id);
        await Assert.ThrowsAsync<ApiException>(() => f.As<AttachmentContentDto>(f.Reader, new OpenAttachment(file, true)));

        await f.Execute("""UPDATE "Attachment" SET "ActiveTo"=clock_timestamp() WHERE "Id"=:id""", photo);
        var gone = await Read(f, page.Id);
        Assert.Equal(("None", null), (gone.Decoration!.HeaderImage, gone.Decoration.HeaderAttachmentId));
        Assert.Null(await Resolve(f, page.Id));
        Assert.Equal("None", Assert.Single((await f.As<PageTreeDto>(f.Writer, new GetPageTree(f.SpaceId))).Items, x => x.Id == page.Id).Decoration!.HeaderImage);
    }

    private static Task<PageDecorationState> Read(PersonalLibraryFixture f, Guid pageId) =>
        f.As<PageDecorationState>(f.Writer, new GetPageDecoration(pageId));

    /// <summary>What the page shows: the reader a public link resolves it with; the web resolves it the same way (pageHeaderImage.ts).</summary>
    private static async Task<PageHeaderImageDto?> Resolve(PersonalLibraryFixture f, Guid pageId)
    {
        using var session = f.Host.OpenSession();
        var reader = new PageDecorationReader(session);
        return await reader.ResolveAsync(f.SpaceId, await reader.ReadAsync(pageId, default), default);
    }

    private static Task<PageDecorationState> Save(PersonalLibraryFixture f, Guid pageId, SetPageDecorationRequest request) =>
        f.As<PageDecorationState>(f.Writer, new SetPageDecoration(pageId, request));

    private static async Task<Guid> Attach(PersonalLibraryFixture f, Guid pageId, bool image)
    {
        var id = Guid.NewGuid();
        await f.Host.SeedAsync(session => session.CreateSQLQuery("""
            INSERT INTO "Attachment"("Id","PageId","UploadedBy","Name","MimeType","Size","Sha256","IsImage","ActiveFrom")
            VALUES (:id,:page,:writer,'foto.png',:mime,1,repeat('a',64),:image,clock_timestamp())
            """).SetParameter("id", id).SetParameter("page", pageId).SetParameter("writer", f.Writer.Id)
            .SetParameter("mime", image ? "image/png" : "application/pdf").SetParameter("image", image).ExecuteUpdateAsync());
        return id;
    }
}
