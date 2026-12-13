// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import type { BoardChange } from "./boardApi";
import { boardBatchStore, forgetBoardBatches } from "./boardBatchStore";

const move = (x: number): BoardChange => ({ type: "move", itemId: "a", x, y: 0, width: 200, height: 120 });

afterEach(() => {
  localStorage.clear();
  delete (navigator as { locks?: unknown }).locks;
});

/** The browser's Web Locks, one origin: a lock is held until its callback's promise settles (or its page goes). */
function fakeLocks() {
  const held = new Set<string>();
  const locks = {
    request: (name: string, callback: () => Promise<void>) => { held.add(name); return Promise.resolve(callback()).finally(() => held.delete(name)); },
    query: async () => ({ held: [...held].map(name => ({ name })) }),
  };
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
  return held;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

it("keeps each tab's batches of an account's board, hands them to the next visit and leaves another account's alone", async () => {
  const one = boardBatchStore("u1", "B1"), two = boardBatchStore("u1", "b1");
  one.save([{ operationId: "o1", changes: [move(1)], after: 0 }]);
  two.save([{ operationId: "o2", changes: [move(2)], after: 0 }]);
  // Another tab's batches stay when this one saves its own.
  one.save([{ operationId: "o1", changes: [move(1)], after: 0 }, { operationId: "o3", changes: [move(3)], after: 0 }]);
  expect(await boardBatchStore("u2", "b1").load()).toEqual([]);

  const next = boardBatchStore("u1", "b1");
  expect((await next.load()).map(batch => batch.operationId)).toEqual(["o2", "o1", "o3"]);
  // Taken over: once the next visit has them confirmed, they are gone, whichever tab kept them.
  next.save([]);
  expect(await boardBatchStore("u1", "b1").load()).toEqual([]);
});

it("never takes over the batches of a board still open in another tab, only once that tab let them go", async () => {
  fakeLocks();
  const open = boardBatchStore("u1", "b1");
  await settle();
  open.save([{ operationId: "o1", changes: [move(1)], after: 0 }]);

  // A second tab: the first one may still send o1 (and merge it as its page hides), so the second neither sends nor drops it.
  const second = boardBatchStore("u1", "b1");
  expect(await second.load()).toEqual([]);
  second.save([{ operationId: "o2", changes: [move(2)], after: 0 }]);
  second.save([]);
  expect(await boardBatchStore("u1", "b1").load()).toEqual([]);
  open.close!();
  await settle();

  // The first tab's board was left and its queue settled (or the tab closed, which releases its lock as well).
  expect((await boardBatchStore("u1", "b1").load()).map(batch => batch.operationId)).toEqual(["o1"]);
});

it("forgets every kept batch at sign-out, and a board still open then keeps nothing more", async () => {
  const open = boardBatchStore("u1", "b1");
  open.save([{ operationId: "o1", changes: [move(1)], after: 0 }]);
  localStorage.setItem("atlas.other", "x");
  forgetBoardBatches();
  // The board being closed by the sign-out still writes its queue.
  open.save([{ operationId: "o2", changes: [move(2)], after: 0 }]);
  expect(await boardBatchStore("u1", "b1").load()).toEqual([]);
  expect(localStorage.getItem("atlas.other")).toBe("x");
});
