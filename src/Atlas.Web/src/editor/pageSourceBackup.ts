// The kept draft of the page source, behind DocumentEditor (lazy): the first screen carries only its removal on sign-out
// (`forgetPageSourceBackups` in src/pageSource.ts).
import { readStored, removeStored, writeStored } from "../lib/browserStorage";
import { PAGE_SOURCE_BACKUP_PREFIX } from "../pageSource";

/** A kept unsaved draft (the editor's `MarkdownSourceBackup`). */
export interface PageSourceBackup { readonly text: string; readonly base: string; readonly savedAt: number }
export interface PageSourceBackupStore { load(): PageSourceBackup | undefined; save(backup: PageSourceBackup | undefined): void }

/**
 * Where an unsaved page source draft outlives a crash or a closed tab: this browser's localStorage, by account and page, so another
 * account in the same browser never sees it. Unlike the tab's drafts (lib/unsavedWork.ts) it survives the tab; a sign-out removes
 * them all (`forgetPageSourceBackups`). Blocked or full storage keeps the draft in memory only.
 */
export function pageSourceBackup(accountId: () => string | undefined, pageId: () => string | undefined): PageSourceBackupStore {
  const key = () => { const account = accountId(), page = pageId(); return account && page ? `${PAGE_SOURCE_BACKUP_PREFIX}${account}:${page}` : undefined; };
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
