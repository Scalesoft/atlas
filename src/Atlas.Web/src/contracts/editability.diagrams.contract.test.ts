import { beforeAll, beforeEach, describe, vi } from "vitest";
import type { Editor } from "@tiptap/core";
import { loadMarkdownDialect, type MarkdownRichValue } from "@atlas/markdown/core";
import { runEditabilityContract } from "./editability";
import { settleModules } from "./editability.modules";

// Mermaid draws nothing in jsdom (no layout, images never decode); a failing render gives the same readable fallback in every state.
vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), render: vi.fn().mockRejectedValue(new Error("Syntax error")) } }));
vi.setConfig({ testTimeout: 30_000 });
beforeAll(() => loadMarkdownDialect(), 60_000);
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); });

const diagram = { version: 1, source: "flowchart LR\n  A[Začátek] --> B[Konec]", caption: "Postup" };
const value = { format: "atlas-rich", version: 1, plugins: [{ id: "diagrams", version: 2 }], document: { type: "doc", content: [{ type: "diagram", attrs: { data: diagram } }] } } as MarkdownRichValue;
const at = (doc: import("@tiptap/pm/model").Node, type: string) => {
  let found = -1;
  doc.descendants((node, pos) => { if (found < 0 && node.type.name === type) found = pos; return found < 0; });
  return found;
};

describe("diagram", () => {
  runEditabilityContract({
    name: "diagram",
    document: value,
    selector: '[data-md-module="diagram"]',
    settle: settleModules,
    // The caption typed in the source panel: every keystroke is the node's typing step. The name is the inline field, built when the
    // panel opens for writing.
    act: async ({ root }) => {
      const field = () => globalThis.document.querySelector<HTMLElement & { editor?: Editor }>(".md-diagram-name .ProseMirror");
      if (!field()) root()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      const typed = await vi.waitFor(() => { const found = field(); if (!found?.editor) throw new Error("no name field"); return found; }).catch(() => null);
      typed?.editor!.chain().selectAll().insertContent("Nový popisek").run();
    },
    // The source panel: Enter on the block opens it.
    open: async ({ root }) => {
      root()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      return root()!.querySelector(".md-diagram-source-editor");
    },
    // A collaborator's caption: since diagrams 4 the data holds no source (it is the node's text).
    remote: editor => { const pos = at(editor.state.doc, "diagram"); return editor.state.tr.setNodeAttribute(pos, "data", { version: 1, caption: "Cizí popisek" }); },
  });
});
