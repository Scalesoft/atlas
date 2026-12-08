// Eager part of the page source feature (docs/page-source-editor.md in the editor repository): availability,
// the Monaco prefetch and the host endpoint. Tiny on purpose, App.vue imports it; the draft, the panel and
// Monaco live behind DocumentEditor (src/pageSourceDraft.ts) and the editor's own import().
//
// Load the source entry only on intent; its shared chunks need not block the shell.
import { api, ApiError, errorMessage, type Page } from "./api";
import { documentSizeError } from "./savePage";
import { browserStorage, readStored, removeStored, writeStored } from "./lib/browserStorage";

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

/** Whether two pages hold the same document, whatever order their keys came in (a server round trip reorders them). */
export function sameDocument(left: { document: unknown }, right: { document: unknown }): boolean {
  const canonical = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item);
  return canonical(left.document) === canonical(right.document);
}

/**
 * Maps a failed replace to the draft's outcome: 409 + `collaboration_unsaved` is others' live edits, any other
 * 409 a version conflict. The panel words both itself; only an unexpected error carries the server message.
 */
export function pageSourceFailure(error: unknown): PageSourceSaveResult {
  if (error instanceof ApiError && error.status === 409)
    return { ok: false, reason: error.code === "collaboration_unsaved" ? "live-edits" : "conflict" };
  return { ok: false, reason: "error", message: errorMessage(error) };
}

/** A kept unsaved draft (the editor's `MarkdownSourceBackup`). */
export interface PageSourceBackup { readonly text: string; readonly base: string; readonly savedAt: number }
export interface PageSourceBackupStore { load(): PageSourceBackup | undefined; save(backup: PageSourceBackup | undefined): void }

const BACKUP_PREFIX = "atlas.pageSourceBackup:";
/**
 * Where an unsaved page source draft outlives a crash or a closed tab: this browser's localStorage, by account and page, so another
 * account in the same browser never sees it. Unlike the tab's drafts (lib/unsavedWork.ts) it survives the tab; a sign-out removes
 * them all (`forgetPageSourceBackups`). Blocked or full storage keeps the draft in memory only.
 */
export function pageSourceBackup(accountId: () => string | undefined, pageId: () => string | undefined): PageSourceBackupStore {
  const key = () => { const account = accountId(), page = pageId(); return account && page ? `${BACKUP_PREFIX}${account}:${page}` : undefined; };
  return {
    load() {
      const stored = key() && readStored(key()!);
      if (!stored) return undefined;
      try {
        const kept = JSON.parse(stored) as Partial<PageSourceBackup>;
        return typeof kept.text === "string" && typeof kept.base === "string" && typeof kept.savedAt === "number" ? kept as PageSourceBackup : undefined;
      } catch { return undefined; }
    },
    save(backup) {
      const at = key();
      if (!at) return;
      if (backup) writeStored(at, JSON.stringify(backup)); else removeStored(at);
    },
  };
}

/** Sign-out: nothing typed under an account stays in this browser for whoever uses it next. */
export function forgetPageSourceBackups() {
  const storage = browserStorage();
  if (!storage) return;
  try {
    // Backwards: removing an item renumbers the ones after it.
    for (let index = storage.length - 1; index >= 0; index--) { const key = storage.key(index); if (key?.startsWith(BACKUP_PREFIX)) storage.removeItem(key); }
  } catch { /* blocked storage holds nothing of ours */ }
}
