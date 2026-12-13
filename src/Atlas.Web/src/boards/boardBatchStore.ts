import { readStored, removeStored, removeStoredByPrefix, writeStored } from "../lib/browserStorage";
import type { MarkdownDocumentSchema } from "@atlas/markdown/core";
import type { BoardChange } from "./boardApi";

/** The key prefix of the kept batches: a sign-out finds them all by it. */
export const BOARD_BATCHES_PREFIX = "atlas.boardBatches:";

/** A local batch the server has not confirmed, as it is sent again: under its own operation id, with the block editor's schema it was
 *  written with when it writes a block (a visit of a newer release must not send it as its own). */
export interface KeptBatch { readonly operationId: string; readonly changes: readonly BoardChange[]; readonly schema?: MarkdownDocumentSchema }
export interface BoardBatchStore { load(): KeptBatch[]; save(batches: readonly KeptBatch[]): void }

type Stored = KeptBatch & { readonly tab: string };
const isStored = (value: unknown): value is Stored => !!value && typeof (value as Stored).operationId === "string"
  && typeof (value as Stored).tab === "string" && Array.isArray((value as Stored).changes);

/**
 * Where the batches of a board the server has not confirmed outlive a reload, a crashed or a closed tab: this browser's localStorage by
 * account and board, as a page source draft (editor/pageSourceBackup.ts). The board's next visit sends them again under their operation
 * ids, which the server answers as duplicates when they had reached it. Each tab keeps its own batches under the one key (two tabs of
 * a board do not overwrite each other); a visit takes over every tab's batches it loads, so they go once it has them confirmed. A
 * sign-out removes them all (`forgetBoardBatches`). Blocked or full storage keeps them in memory only.
 */
export function boardBatchStore(accountId: string, boardId: string, tab: string = crypto.randomUUID()): BoardBatchStore {
  const key = `${BOARD_BATCHES_PREFIX}${accountId}:${boardId.toLowerCase()}`;
  const adopted = new Set<string>();
  const read = (): Stored[] => {
    try {
      const stored = JSON.parse(readStored(key) ?? "[]") as unknown;
      return Array.isArray(stored) ? stored.filter(isStored) : [];
    } catch { return []; }
  };
  return {
    load() {
      const seen = new Set<string>();
      return read().filter(batch => !seen.has(batch.operationId) && seen.add(batch.operationId)).map(({ operationId, changes, schema }) => {
        adopted.add(operationId);
        return { operationId, changes, ...(schema && { schema }) };
      });
    },
    save(batches) {
      const mine = new Set(batches.map(batch => batch.operationId));
      const next = [...read().filter(batch => batch.tab !== tab && !adopted.has(batch.operationId) && !mine.has(batch.operationId)),
        ...batches.map(batch => ({ ...batch, tab }))];
      if (next.length) writeStored(key, JSON.stringify(next)); else removeStored(key);
    },
  };
}

/** Sign-out: no change made under an account waits in this browser for whoever uses it next. */
export function forgetBoardBatches() {
  removeStoredByPrefix(BOARD_BATCHES_PREFIX);
}
