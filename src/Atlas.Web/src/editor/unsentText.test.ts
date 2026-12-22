import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliverUnsent, forgetUnsentText, holdUnsentText, releaseUnsentText, setUnsentAccount, unsentTexts, unsentTextLeft, untilDelivered, type UnsentText } from "./unsentText";

const text = (account = "ann", markdown = "typed"): UnsentText => ({ account, pageId: "p", title: "Page", markdown: () => markdown });
/** A document session that outlived its editor (createSignalRMarkdownAdapter `onUnsent`). */
function session() {
  let settle!: (acknowledged: boolean) => void;
  const settled = new Promise<boolean>(resolve => { settle = resolve; });
  return { pendingChanges: 1, settled, settle, stop: vi.fn(() => settle(false)) };
}
beforeEach(() => { vi.useFakeTimers(); setUnsentAccount("ann"); });
afterEach(() => { forgetUnsentText(); setUnsentAccount(undefined); vi.useRealTimers(); });

it("counts what is still on its way as unsent and says nothing once the server has it all, two pages at once included", async () => {
  const first = session(), second = session();
  deliverUnsent(first, text()); deliverUnsent(second, text());
  expect(unsentTextLeft()).toBe(true);
  const delivered = untilDelivered(5000);
  first.settle(true); second.settle(true);
  await delivered;
  expect(unsentTextLeft()).toBe(false);
  expect(unsentTexts.value).toEqual([]);
});

it("holds the text to copy when the server refuses it or does not answer in time", async () => {
  const refused = session(), silent = session();
  deliverUnsent(refused, text("ann", "refused")); deliverUnsent(silent, text("ann", "silent"));
  refused.settle(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(unsentTexts.value.map(held => held.markdown())).toEqual(["refused"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(silent.stop).toHaveBeenCalled();
  expect(unsentTexts.value.map(held => held.markdown())).toEqual(["refused", "silent"]);
  // Copied, it no longer keeps the tab from closing, but stays until the person puts it away.
  for (const held of unsentTexts.value) held.copied = true;
  expect(unsentTextLeft()).toBe(false);
  releaseUnsentText(unsentTexts.value[0]!);
  expect(unsentTexts.value.map(held => held.markdown())).toEqual(["silent"]);
});

it("holds a text once and lets its owner take it back (it reached the next session after all)", () => {
  const typed = text();
  holdUnsentText(typed); holdUnsentText(typed);
  expect(unsentTexts.value).toHaveLength(1);
  releaseUnsentText(typed);
  expect(unsentTexts.value).toEqual([]);
});

it("keeps the text of a session that ended for its own account only", async () => {
  const draining = session();
  deliverUnsent(draining, text());
  // The session ended: nothing goes to the server under whoever signs in next, and nobody signed out sees whose text waits.
  setUnsentAccount(undefined);
  expect(draining.stop).toHaveBeenCalled();
  const late = session();
  deliverUnsent(late, text("ann", "the page still open"));
  expect(late.stop).toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(0);
  expect(unsentTexts.value).toEqual([]);
  expect(unsentTextLeft()).toBe(true);
  setUnsentAccount("ann");
  expect(unsentTexts.value.map(held => held.markdown())).toEqual(["typed", "the page still open"]);
  setUnsentAccount("bob");
  setUnsentAccount("ann");
  expect(unsentTexts.value).toEqual([]);
});

it("keeps nothing of an account that signed out on purpose, whatever its editor reports while it goes", async () => {
  holdUnsentText(text());
  forgetUnsentText();
  setUnsentAccount(undefined);
  deliverUnsent(session(), text());
  await vi.advanceTimersByTimeAsync(0);
  expect(unsentTextLeft()).toBe(false);
  setUnsentAccount("ann");
  expect(unsentTexts.value).toEqual([]);
});
