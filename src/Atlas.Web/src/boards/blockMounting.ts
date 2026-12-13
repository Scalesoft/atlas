import { nextTick } from "vue";

/**
 * When the blocks of a board get their editor (BoardBlock: one editor per block, read-only at rest, editing flips it in place). A
 * board of twenty diagrams mounted twenty editors in one task as it opened (1.6 s at 4× CPU); now each block asks, and each frame
 * mounts the next one (those in view before those only near it), more of them while the frame's budget lasts, so no mount of many
 * blocks is one long task. A block far from the view does not ask until it comes near (its IntersectionObserver margin).
 */
interface Request { grant: () => void; visible: () => boolean }
/** Milliseconds of mounting a frame may take before the rest waits for the next frame; at least one block a frame. */
const BUDGET = 8;
const waiting: Request[] = [];
let scheduled = false;

/** Asks for a block's turn: `grant` mounts it (in Vue's next flush); `visible` says whether it is in view now. Returns a cancel. */
export function requestBlockMount(grant: () => void, visible: () => boolean): () => void {
  const request = { grant, visible };
  waiting.push(request);
  schedule();
  return () => { const at = waiting.indexOf(request); if (at >= 0) waiting.splice(at, 1); };
}
function schedule() {
  if (scheduled || !waiting.length) return;
  scheduled = true;
  requestAnimationFrame(() => void pump());
}
async function pump() {
  const start = performance.now();
  try {
    // Every block may have gone before its frame came (a board closed): then nothing is granted.
    while (waiting.length) {
      const [next] = waiting.splice(Math.max(0, waiting.findIndex(request => request.visible())), 1);
      next!.grant();
      // The granted block's editor mounts in this flush: what it cost counts against the frame.
      await nextTick();
      if (performance.now() - start >= BUDGET) break;
    }
  } finally {
    scheduled = false;
    schedule();
  }
}
