// Eager part of the page source feature (docs/page-source-editor.md in the editor repository): availability,
// the Monaco prefetch, the host endpoint and the sign-out's removal of kept drafts. Tiny on purpose, App.vue imports it; the
// draft, its backup, the panel and Monaco live behind DocumentEditor (src/pageSourceDraft.ts, src/editor/pageSourceBackup.ts) and the
// editor's own import().
//
// Load the source entry only on intent; its shared chunks need not block the shell.
import { api, ApiError, errorMessage, type Page } from "./api";
import { documentSizeError } from "./savePage";
import { browserStorage } from "./lib/browserStorage";

/** Warms the Monaco chunk on hover/focus of an entry point to the source. Never at page start or idle. */
export function prefetchPageSource() {
  void import("@atlas/markdown/source").then(module => module.prefetchSourceEditor()).catch(() => {
    // Speculative prefetch may fail offline; opening the source editor retries its own import.
  });
}

/** Outcome of the host save, as the editor's `useMarkdownSourceDraft` understands it. */
export type PageSourceSaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "conflict" | "live-edits" | "error"; readonly message?: string };

export interface ReplacePageSourceRequest { contentJson: string; markdown: string; expectedVersion: number }

export const pageSourceApi = {
  /** Replaces the page body like a history restore: new working revision, collaboration reset, audit event.
   *  Content over a stored limit is refused before the upload, with the limit it exceeds. */
  replace(pageId: string, request: ReplacePageSourceRequest, signal?: AbortSignal) {
    const tooLarge = documentSizeError(request.contentJson, request.markdown);
    if (tooLarge) return Promise.reject(new Error(tooLarge));
    return api<Page>(`/pages/${encodeURIComponent(pageId)}/source`, { method: "PUT", body: JSON.stringify(request), signal });
  },
};

/**
 * Maps a failed replace to the draft's outcome: 409 + `collaboration_unsaved` is others' live edits, any other
 * 409 a version conflict. The panel words both itself; only an unexpected error carries the server message.
 */
export function pageSourceFailure(error: unknown): PageSourceSaveResult {
  if (error instanceof ApiError && error.status === 409)
    return { ok: false, reason: error.code === "collaboration_unsaved" ? "live-edits" : "conflict" };
  return { ok: false, reason: "error", message: errorMessage(error) };
}

/** The key prefix of the kept drafts (editor/pageSourceBackup.ts): a sign-out finds them all by it. */
export const PAGE_SOURCE_BACKUP_PREFIX = "atlas.pageSourceBackup:";

/** Sign-out: nothing typed under an account stays in this browser for whoever uses it next. */
export function forgetPageSourceBackups() {
  const storage = browserStorage();
  if (!storage) return;
  try {
    // Backwards: removing an item renumbers the ones after it.
    for (let index = storage.length - 1; index >= 0; index--) { const key = storage.key(index); if (key?.startsWith(PAGE_SOURCE_BACKUP_PREFIX)) storage.removeItem(key); }
  } catch { /* blocked storage holds nothing of ours */ }
}
