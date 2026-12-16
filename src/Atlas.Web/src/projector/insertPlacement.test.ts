import { afterEach, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { TextSelection } from "@tiptap/pm/state";
import { insertPlace } from "./requirementsPlugin";

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });

/** Three paragraphs; the caret in the last one, whose line `caretTop` places on the screen (900 px tall); the first block in view. */
function page(caretTop: number) {
  // A test that builds two pages destroys the first: a live view's DOM observer flushes on a timer after jsdom is gone.
  editor?.destroy();
  editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: [Document, Paragraph, Text],
    content: { type: "doc", content: ["Úvod", "Střed", "Konec"].map(text => ({ type: "paragraph", content: [{ type: "text", text }] })) } });
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)));
  vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({ left: 300, right: 301, top: caretTop, bottom: caretTop + 20 });
  [...editor.view.dom.children].forEach((block, index) => vi.spyOn(block, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 100 + index * 40, 600, 30)));
  return editor;
}

// W4-2: the page menu's insert panels put new blocks where the reader is when the caret is out of view.
it("puts a page menu's insert where the reader is when the caret is out of view, at the caret when it shows", () => {
  expect(insertPlace(page(1200))).toBe(0);
  expect(insertPlace(page(500))).toBeUndefined();
});

// 5.4: a panel opened by typing at the caret (the slash menu) inserts there, whether or not the page has scrolled to the caret yet:
// under load the slash command ran before the page followed the caret below the screen's edge, and „SSL certifikát“ landed at the
// page's top (projector-kbn-from-scratch.spec.ts).
it("puts what a panel opened from the slash menu inserts at the caret, also before the page has scrolled to it", () => {
  expect(insertPlace(page(1200), { typedAtCaret: true })).toBeUndefined();
});
