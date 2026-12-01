import { onScopeDispose, shallowRef, type Ref } from "vue";
import type { Awareness } from "y-protocols/awareness";
import type { RemoteDrag } from "../../boards/boardSession";

/**
 * Where a reader's pointer is on the Kanban, in the page's awareness (owner's decision 10: pointers exactly as on boards). Every reader
 * has their own level and width, so a pointer is told relative to what it is over, never in pixels of the page: a card (its heading id)
 * or a column of a lane (`cell`), and the share of its box (`x`, `y` from 0 to 1). `dragging` is the card it carries. A browser-only
 * field; the server passes awareness through unread.
 */
export interface KanbanPointer { readonly card?: string; readonly cell?: string; readonly x: number; readonly y: number; readonly dragging?: string }
export const KANBAN_AWARENESS_FIELD = "kanban";
/** Presence updates at most 20 times a second, as on a board; BoardPresence glides between them. */
const SEND_MS = 50;

interface PeerUser { readonly id?: string; readonly name?: string; readonly color?: string }

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const shown = (element: Element | null | undefined): element is HTMLElement => element instanceof HTMLElement && !!element.offsetParent;

/** What a pointer at (x, y) of the viewport is over on the board under `root`, relative to it; undefined off the board. */
export function pointerOver(root: HTMLElement, target: EventTarget | null, x: number, y: number, dragging?: string): KanbanPointer | undefined {
  const element = target instanceof Element ? target : null;
  const card = element?.closest<HTMLElement>("[data-kb-key]"), cell = element?.closest<HTMLElement>("[data-kb-cell]");
  const over = card && root.contains(card) ? card : cell && root.contains(cell) ? cell : undefined;
  if (!over) return undefined;
  const box = over.getBoundingClientRect(), share = { x: clamp((x - box.left) / (box.width || 1)), y: clamp((y - box.top) / (box.height || 1)) };
  return { ...(over === card ? { card: card.dataset.kbKey } : { cell: cell!.dataset.kbCell }), ...share, ...(dragging ? { dragging } : {}) };
}

/** Where a pointer told relative to a card or a column is on this reader's board (px from `root`'s corner); undefined for one not shown here. */
export function pointerAt(root: HTMLElement, pointer: KanbanPointer): { x: number; y: number } | undefined {
  const key = pointer.card ? `[data-kb-key="${CSS.escape(pointer.card)}"]` : pointer.cell ? `[data-kb-cell="${CSS.escape(pointer.cell)}"]` : "";
  const over = key ? [...root.querySelectorAll(key)].find(shown) : undefined;
  if (!over) return undefined;
  const box = over.getBoundingClientRect(), origin = root.getBoundingClientRect();
  return { x: box.left - origin.left + clamp(pointer.x) * box.width, y: box.top - origin.top + clamp(pointer.y) * box.height };
}

/**
 * The others' pointers over the board as BoardPresence draws them (in `root`'s coordinates), and this reader's pointer told to them.
 * `extra` adds a pointer of the board's own (the agent riding its stack, RequirementKanban.vue). Nothing without an awareness.
 */
export function useKanbanPresence(root: Ref<HTMLElement | undefined>, awareness: Awareness | undefined) {
  const remote = shallowRef<readonly RemoteDrag[]>([]);
  const extra = shallowRef<readonly RemoteDrag[]>([]);
  let sentAt = 0, pending: KanbanPointer | null | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined; sentAt = performance.now();
    if (pending !== undefined && awareness) awareness.setLocalStateField(KANBAN_AWARENESS_FIELD, pending);
    pending = undefined;
  };
  /** Tells where this reader's pointer is (null: off the board), at most 20 times a second, the last one always. */
  function send(pointer: KanbanPointer | null) {
    if (!awareness) return;
    pending = pointer;
    if (timer) return;
    const wait = SEND_MS - (performance.now() - sentAt);
    if (wait <= 0) flush(); else timer = setTimeout(flush, wait);
  }
  function draw() {
    const board = root.value;
    if (!awareness || !board) { remote.value = extra.value; return; }
    const others: RemoteDrag[] = [];
    awareness.getStates().forEach((state, clientId) => {
      const pointer = state[KANBAN_AWARENESS_FIELD] as KanbanPointer | null | undefined, user = state.user as PeerUser | undefined;
      if (clientId === awareness.clientID || !pointer || !user?.name) return;
      const cursor = pointerAt(board, pointer);
      if (!cursor) return;
      const carried = pointer.dragging ? [...board.querySelectorAll(`[data-kb-key="${CSS.escape(pointer.dragging)}"]`)].find(shown) : undefined;
      const box = carried?.getBoundingClientRect();
      others.push({ userId: user.id ?? String(clientId), displayName: user.name, color: user.color ?? "", cursor,
        dragging: box ? [{ itemId: pointer.dragging!, x: cursor.x - 22, y: cursor.y - 22, width: box.width, height: box.height }] : [] });
    });
    remote.value = [...others, ...extra.value];
  }
  const changed = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
    if ([...added, ...updated, ...removed].some(id => id !== awareness?.clientID)) draw();
  };
  awareness?.on("update", changed);
  onScopeDispose(() => {
    awareness?.off("update", changed);
    clearTimeout(timer);
    if (awareness?.getLocalState()?.[KANBAN_AWARENESS_FIELD]) awareness.setLocalStateField(KANBAN_AWARENESS_FIELD, null);
  });
  /** The board's own pointer (or none), drawn with the others'. */
  function own(pointers: readonly RemoteDrag[]) { extra.value = pointers; draw(); }
  return { remote, send, draw, own };
}
