import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@tiptap/core";
import { effectScope } from "vue";
import { createMarkdownEditorController, type MarkdownPlugin, type MarkdownRichValue } from "@atlas/markdown/core";
import { atlasContentPlugins } from "../../documentWidgets";
import { pageRequirements } from "../requirementNode";
import { recordHeading, setHeadingParty, setHeadingState } from "../requirementHeadingView";
import type { ProjectorHost } from "../requirementsPlugin";
import { editorKanbanHost } from "./kanbanHost";

/* A Kanban move writes the page exactly as the heading's state chip does: a 5.2 page (custom states included) opened twice, one changed by
   the state menu's functions, one by the Kanban's host, ends as the same document. */

const pageId = "0b5f3c1e-0000-4000-8000-0000000000a1";
const text = (value: string) => ({ type: "text", text: value });
const heading = (headingId: string, title: string, attrs: Record<string, unknown>) => ({ type: "heading", attrs: { level: 3, headingId, ...attrs }, content: [text(title)] });
const page = (): MarkdownRichValue => ({ format: "atlas-rich", version: 1, plugins: [{ id: "heading-anchors", version: 1 }, { id: "atlas-requirements", version: 4 }, { id: "pages", version: 1 }],
  document: { type: "doc", content: [
    { type: "heading", attrs: { level: 2 }, content: [text("Portál")] },
    heading("ssl", "SSL certifikát", { state: "waiting_for_input", direction: "inbound", party: "IT nemocnice" }), { type: "paragraph", content: [text("do 4. 12. 2026")] },
    heading("pilot", "Pilotní provoz", { state: "in_progress", stateLabel: "k ověření" }),
    heading("install", "Instalace", { state: "planned" }),
  ] } }) as MarkdownRichValue;
const host = { spaceId: () => "space-1", pageId: () => pageId, isCatalog: () => false, open: () => {},
  api: { catalog: async () => ({ definitions: [], warnings: [] }), definitions: async () => ({ definitions: [], warnings: [] }),
    setCatalogPage: async (id: string, isCatalog: boolean) => ({ pageId: id, isCatalog }), createDeployment: async () => ({ id: "x", title: "x" }) } } as ProjectorHost;

const opened: (() => void)[] = [];
async function open(): Promise<Editor> {
  let editor!: Editor;
  const capture: MarkdownPlugin = { id: "kanban-host-capture", apiVersion: 1, create: () => ({ onCreate: context => { editor = context.editor; } }) };
  const controller = createMarkdownEditorController({ profile: "rich", source: { kind: "local", value: page() }, editable: true,
    plugins: [...atlasContentPlugins({ kind: "edit", projector: host, canWrite: () => true }), capture] });
  const element = document.body.appendChild(document.createElement("div"));
  controller.attachView(element, { ariaLabel: "Stránka" });
  opened.push(() => { controller.destroy(); element.remove(); });
  await new Promise(resolve => setTimeout(resolve, 0));
  return editor;
}
afterEach(() => { opened.splice(0).forEach(close => close()); });
// The history lines carry today's stamp: both editors write the same day.
const content = (editor: Editor) => JSON.stringify(editor.state.doc.toJSON());

describe("the Kanban's host", () => {
  it("reads a 5.2 page with its custom states and writes moves in the state menu's shape", async () => {
    const menu = await open(), board = await open();
    expect(pageRequirements(board.state.doc, pageId).map(item => [item.id, item.attrs.state, item.attrs.stateLabel]))
      .toEqual([["ssl", "waiting_for_input", ""], ["pilot", "in_progress", "k ověření"], ["install", "planned", ""]]);
    const scope = effectScope();
    const kanban = scope.run(() => editorKanbanHost(board))!;

    setHeadingState(menu, "pilot", "done");
    kanban.setState("pilot", "done");
    setHeadingState(menu, "install", "in_progress", "k ověření");
    kanban.setState("install", "in_progress", "k ověření");
    setHeadingParty(menu, "ssl", "Dodavatel NIS", "", "waiting_for_input");
    kanban.setParty("ssl", "waiting_for_input", "Dodavatel NIS", "");
    recordHeading(menu, "install", "blocked", "IT nemocnice — chybí certifikát");
    kanban.block("install", "IT nemocnice — chybí certifikát");
    expect(content(board)).toBe(content(menu));
    expect(pageRequirements(board.state.doc, pageId).find(item => item.id === "install")!.attrs).toMatchObject({ state: "blocked", stateLabel: "" });
    scope.stop();
  });
});
