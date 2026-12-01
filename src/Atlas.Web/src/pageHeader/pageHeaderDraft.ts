import type { PageDecoration } from "../pageDecorations";

/** The page's choice as the Vzhled panel edits it (its own module: only the panel and the gallery import it, so it stays out of the
 * eager bundle): one mode, and both custom sources kept, so switching between them loses nothing. */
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
