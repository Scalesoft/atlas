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

export const attachmentContentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}/content`;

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

/** The page's choice as the Vzhled panel edits it: one mode, and both custom sources kept, so switching between them loses nothing. */
export interface PageHeaderDraft { mode: "Inherit" | "Custom" | "None"; source: "Catalog" | "Attachment"; catalogKey: string | null; attachmentId: string | null; tinted: boolean }
export type PageHeaderRequest = Pick<PageDecoration, "headerImage" | "headerCatalogKey" | "headerAttachmentId" | "headerTinted">;

export function headerDraftOf(decoration: Partial<PageDecoration> | null | undefined): PageHeaderDraft {
  const mode = decoration?.headerImage ?? "Inherit";
  return {
    mode: mode === "Catalog" || mode === "Attachment" ? "Custom" : mode, source: mode === "Attachment" ? "Attachment" : "Catalog",
    catalogKey: decoration?.headerCatalogKey ?? null, attachmentId: decoration?.headerAttachmentId ?? null, tinted: !!decoration?.headerTinted,
  };
}

/** The request members of a draft; null while a custom image is still unchosen. Only an attachment carries `tinted`. */
export function headerRequestOf(draft: PageHeaderDraft): PageHeaderRequest | null {
  if (draft.mode !== "Custom") return { headerImage: draft.mode, headerCatalogKey: null, headerAttachmentId: null, headerTinted: false };
  if (draft.source === "Catalog") return draft.catalogKey ? { headerImage: "Catalog", headerCatalogKey: draft.catalogKey, headerAttachmentId: null, headerTinted: false } : null;
  return draft.attachmentId ? { headerImage: "Attachment", headerCatalogKey: null, headerAttachmentId: draft.attachmentId, headerTinted: draft.tinted } : null;
}
