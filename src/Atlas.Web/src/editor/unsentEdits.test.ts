import { nextTick } from "vue";
// @vitest-environment node
import { expect, it, vi } from "vitest";
import { getSchema } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { createUnsentEdits, caretIn, keepCaret, reapplyUnsent } from "./unsentEdits";

const doc = (...texts: string[]) => ({ type: "doc", content: texts.map(text => ({ type: "paragraph", content: [{ type: "text", text }] })) });
const texts = (value: ReturnType<typeof reapplyUnsent>) => value?.content?.map(block => block.content?.[0]?.text);

it("puts back what was typed and keeps what the server changed elsewhere", () => {
  // Acknowledged A B; typed into A, unsent; the page started again from a revision that rewrote B.
  expect(texts(reapplyUnsent(doc("A", "B"), doc("A typed", "B"), doc("A", "B by AI")))).toEqual(["A typed", "B by AI"]);
  // A new block typed right where the server inserted one.
  expect(texts(reapplyUnsent(doc("A", "B"), doc("A", "Mine", "B"), doc("A", "Theirs", "B")))).toEqual(["A", "Mine", "Theirs", "B"]);
  expect(texts(reapplyUnsent(doc("A", "B"), doc("A", "B typed"), doc("A", "New", "B")))).toEqual(["A", "New", "B typed"]);
});

it("puts it in place between two places the server changed, not after them as a second copy", () => {
  // The source replaced the heading and the list; the paragraph typed into stands unchanged between them.
  expect(texts(reapplyUnsent(doc("H", "P", "L"), doc("H", "P typed", "L"), doc("H2", "P", "L2")))).toEqual(["H2", "P typed", "L2"]);
  // A block typed first goes before the block it stood before.
  expect(texts(reapplyUnsent(doc("A", "B"), doc("Mine", "A", "B"), doc("New", "A", "B2")))).toEqual(["New", "Mine", "A", "B2"]);
});

it("tells identical blocks apart by their neighbours and never takes another one's place", () => {
  // Typed into the last of two empty paragraphs, then at the very end; the server added blocks at the top.
  expect(texts(reapplyUnsent(doc("A", "", "B", ""), doc("A", "", "B", "typed"), doc("N1", "N2", "A", "", "B", "")))).toEqual(["N1", "N2", "A", "", "B", "typed"]);
  expect(texts(reapplyUnsent(doc("A", "", "B", ""), doc("A", "", "B", "", "new"), doc("N1", "N2", "A", "", "B", "")))).toEqual(["N1", "N2", "A", "", "B", "", "new"]);
  // The server removed the empty paragraph typed into: the other one stays, the text follows the server's change.
  expect(texts(reapplyUnsent(doc("A", "", "B", ""), doc("A", "typed", "B", ""), doc("A", "B", "")))).toEqual(["A", "typed", "B", ""]);
});

it("keeps both where the server changed the same place, and nothing when there is nothing to put back", () => {
  expect(texts(reapplyUnsent(doc("A", "B"), doc("A", "B typed"), doc("A", "B by AI")))).toEqual(["A", "B by AI", "B typed"]);
  expect(reapplyUnsent(doc("A", "B"), doc("A", "B"), doc("A", "B by AI"))).toBeNull();
  // The server holds the same edit already.
  expect(reapplyUnsent(doc("A", "B"), doc("A typed", "B"), doc("A typed", "B"))).toBeNull();
});

const schema = getSchema([Document, Paragraph, Text]);
const node = (...texts: string[]) => schema.nodeFromJSON({ type: "doc", content: texts.map(text => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })) });
/** The caret `offset` characters into the paragraph `text` of `value`. */
const at = (value: ReturnType<typeof node>, text: string, offset: number) => {
  let found = -1;
  value.forEach((block, start) => { if (found < 0 && block.textContent === text) found = start + 1 + offset; });
  return { anchor: found, head: found };
};
const where = (selection: ReturnType<typeof caretIn>) => [selection.$head.parent.textContent, selection.$head.parentOffset, selection.empty];

it("puts the caret back into its block wherever the new document moved it", () => {
  const before = node("A", "Beta", "C");
  // The page started again with a block added above and the next one rewritten: the caret stays in „Beta“ after „Be“.
  expect(where(caretIn(keepCaret(before, at(before, "Beta", 2)), node("New", "A", "Beta", "C changed")))).toEqual(["Beta", 2, true]);
  // A selection keeps both ends.
  const range = caretIn(keepCaret(before, { anchor: at(before, "A", 0).anchor, head: at(before, "Beta", 4).head }), node("New", "A", "Beta", "C"));
  expect([range.$anchor.parent.textContent, range.$anchor.parentOffset, ...where(range)]).toEqual(["A", 0, "Beta", 4, false]);
});

it("puts the caret into the block now at its place when that block changed, as far into it as it reaches", () => {
  const before = node("A", "Beta", "C");
  expect(where(caretIn(keepCaret(before, at(before, "Beta", 4)), node("A", "Bx", "C")))).toEqual(["Bx", 2, true]);
  expect(where(caretIn(keepCaret(before, at(before, "A", 1)), node("Alpha", "Beta", "C")))).toEqual(["Alpha", 1, true]);
  // Past the end of a shorter document: its last block.
  expect(where(caretIn(keepCaret(before, at(before, "C", 1)), node("Only")))).toEqual(["Only", 1, true]);
});

// The editor's state comes before the session counts the change it made: the first letter typed is not acknowledged by that.
it("puts the whole typing back in place of its block, not beside it, when the session ended before any answer", async () => {
  const doc = (...texts: string[]) => ({ toJSON: () => ({ type: "doc", content: texts.map(text => ({ type: "paragraph", content: [{ type: "text", text }] })) }) });
  const setContent = vi.fn();
  const editor = { state: { doc: doc("start", "druhý") }, isDestroyed: false, isEditable: true, commands: { setContent } };
  const edits = createUnsentEdits(() => editor as never);
  const state = (pendingChanges: number) => ({ binding: "collaborative", lifecycle: "ready", editable: true, pendingChanges }) as never;
  edits.track(state(0));
  await nextTick();
  editor.state = { doc: doc("start X", "druhý") };
  edits.track(state(0));
  edits.track(state(1));
  await nextTick();
  expect(edits.capture(true, 1)).toBe(true);
  editor.state = { doc: doc("start", "druhý") };
  edits.track(state(0));
  await nextTick();
  await nextTick();
  expect(setContent).toHaveBeenCalledWith(doc("start X", "druhý").toJSON(), { emitUpdate: true });
});
