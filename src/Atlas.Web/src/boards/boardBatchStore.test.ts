// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import type { BoardChange } from "./boardApi";
import { boardBatchStore, forgetBoardBatches } from "./boardBatchStore";

const move = (x: number): BoardChange => ({ type: "move", itemId: "a", x, y: 0, width: 200, height: 120 });

afterEach(() => localStorage.clear());

it("keeps each tab's batches of an account's board, hands them to the next visit and leaves another account's alone", () => {
  const one = boardBatchStore("u1", "B1"), two = boardBatchStore("u1", "b1");
  one.save([{ operationId: "o1", changes: [move(1)], after: 0 }]);
  two.save([{ operationId: "o2", changes: [move(2)], after: 0 }]);
  // Another tab's batches stay when this one saves its own.
  one.save([{ operationId: "o1", changes: [move(1)], after: 0 }, { operationId: "o3", changes: [move(3)], after: 0 }]);
  expect(boardBatchStore("u2", "b1").load()).toEqual([]);

  const next = boardBatchStore("u1", "b1");
  expect(next.load().map(batch => batch.operationId)).toEqual(["o2", "o1", "o3"]);
  // Taken over: once the next visit has them confirmed, they are gone, whichever tab kept them.
  next.save([]);
  expect(boardBatchStore("u1", "b1").load()).toEqual([]);
});

it("forgets every kept batch at sign-out, and a board still open then keeps nothing more", () => {
  const open = boardBatchStore("u1", "b1");
  open.save([{ operationId: "o1", changes: [move(1)], after: 0 }]);
  localStorage.setItem("atlas.other", "x");
  forgetBoardBatches();
  // The board being closed by the sign-out still writes its queue.
  open.save([{ operationId: "o2", changes: [move(2)], after: 0 }]);
  expect(boardBatchStore("u1", "b1").load()).toEqual([]);
  expect(localStorage.getItem("atlas.other")).toBe("x");
});
