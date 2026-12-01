import { describe, expect, it } from "vitest";
import { headerDraftOf, headerRequestOf } from "./pageHeaderDraft";
import { pageHeaderImage } from "./pageHeaderImage";
import { spaceCoverDrawingKeys, spaceCoverDrawingUrl } from "../spaceCoverDrawings";

const key = spaceCoverDrawingKeys[0]!;
const upload = { id: "s1", cover: { source: "Upload" as const, catalogKey: null, version: "abc", tinted: false } };

describe("page header image", () => {
  it("inherits the space image only where the space switched it on, and the page overrides it", () => {
    expect(pageHeaderImage(upload, null)).toBeNull();
    expect(pageHeaderImage({ ...upload, pageHeaderImage: "SpaceCover" }, null)).toEqual({ src: "/api/spaces/s1/cover?v=abc", tinted: false });
    expect(pageHeaderImage({ id: "s1", pageHeaderImage: "SpaceCover", cover: { source: "Auto", catalogKey: key, version: null, tinted: true } }, { headerImage: "Inherit" }))
      .toEqual({ src: spaceCoverDrawingUrl(key), tinted: true });
    expect(pageHeaderImage({ ...upload, pageHeaderImage: "SpaceCover" }, { headerImage: "None" })).toBeNull();
    expect(pageHeaderImage(upload, { headerImage: "Catalog", headerCatalogKey: key })).toEqual({ src: spaceCoverDrawingUrl(key), tinted: true });
    expect(pageHeaderImage(upload, { headerImage: "Attachment", headerAttachmentId: "a1", headerTinted: true })).toEqual({ src: "/api/attachments/a1/content", tinted: true });
    // A drawing this build does not ship shows nothing.
    expect(pageHeaderImage(upload, { headerImage: "Catalog", headerCatalogKey: "gone" })).toBeNull();
  });

  it("keeps both custom sources in the draft and asks for an unchosen one", () => {
    const draft = headerDraftOf({ headerImage: "Attachment", headerAttachmentId: "a1", headerTinted: true });
    expect(headerRequestOf({ ...draft, source: "Catalog" })).toBeNull();
    expect(headerRequestOf({ ...draft, source: "Catalog", catalogKey: key })).toEqual({ headerImage: "Catalog", headerCatalogKey: key, headerAttachmentId: null, headerTinted: false });
    expect(headerRequestOf(draft)).toEqual({ headerImage: "Attachment", headerCatalogKey: null, headerAttachmentId: "a1", headerTinted: true });
    expect(headerRequestOf({ ...draft, mode: "None" })).toEqual({ headerImage: "None", headerCatalogKey: null, headerAttachmentId: null, headerTinted: false });
  });
});
