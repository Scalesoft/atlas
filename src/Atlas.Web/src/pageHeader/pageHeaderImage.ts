import type { Space } from "../api";
import type { PageDecoration } from "../pageDecorations";
import { spaceCoverSrc } from "../spaceCover";
import { spaceCoverDrawingUrl } from "../spaceCoverDrawings";

/**
 * The header image of a page (5.3, docs/page-header-cover.md): an image behind the top of the page that the title stands on. The space
 * switches it on for its pages („Obrázek v záhlaví stránek“: Off, the default, or SpaceCover); a page inherits that, or chooses a drawing of
 * the cover catalogue, an image attached to it, or none, next to its icon (PageDecoration). Drawings are always in the space's colours.
 */
export type SpacePageHeaderImage = "Off" | "SpaceCover";
export type PageHeaderMode = "Inherit" | "Catalog" | "Attachment" | "None";
export interface PageHeaderImage { src: string; tinted: boolean }
type HeaderSpace = Pick<Space, "id"> & Partial<Pick<Space, "cover" | "pageHeaderImage">>;

const attachmentContentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}/content`;

/** What a page shows above its title: its own choice, else the space's image where the space switched it on; null for none. */
export function pageHeaderImage(space: HeaderSpace | null | undefined, decoration: Partial<PageDecoration> | null | undefined): PageHeaderImage | null {
  switch (decoration?.headerImage) {
    case "None": return null;
    case "Catalog": { const src = spaceCoverDrawingUrl(decoration.headerCatalogKey); return src ? { src, tinted: true } : null; }
    case "Attachment": return decoration.headerAttachmentId ? { src: attachmentContentUrl(decoration.headerAttachmentId), tinted: !!decoration.headerTinted } : null;
  }
  if (!space || space.pageHeaderImage !== "SpaceCover") return null;
  const src = spaceCoverSrc(space.id, space.cover);
  return src ? { src, tinted: space.cover?.source !== "Upload" || space.cover.tinted } : null;
}
