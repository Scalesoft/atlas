import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { createMarkdownEditorController, loadMarkdownDialect, type MarkdownPlugin, type MarkdownRichValue } from "@atlas/markdown/core";
import { atlasContentPlugins } from "../documentWidgets";
import { createHeadingFoldPlugin } from "../editor/headingFoldPlugin";
import { resetFoldStateForTests, setFolded } from "../editor/foldState";
import { requirementSections } from "./requirementHeading";
import { blockHeading, createLinkedRequirement, linkHeadings, unblockHeading, unlinkHeadings } from "./requirementHeadingView";
import { blockerRecord, dependentsOf, readBlocker, sectionBlocker } from "./requirementLines";
import type { ProjectorHost } from "./requirementsPlugin";

/* The lines under a requirement heading (5.3): the rules of the text they read and write, and the editor's lines from the keyboard. */

const PAGE = "0b5f3c1e-0000-4000-8000-0000000000a1", OTHER = "0b5f3c1e-0000-4000-8000-0000000000b2";
type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string };
const text = (value: string): Json => ({ type: "text", text: value });
const p = (value: string): Json => ({ type: "paragraph", ...(value ? { content: [text(value)] } : {}) });
const link = (headingId: string, title: string, pageId = PAGE): Json => ({ type: "pageReference", attrs: { id: pageId, title, url: `#/pages/${pageId}?heading=${headingId}` } });
const deps = (...links: Json[]): Json => ({ type: "paragraph", attrs: { dependencies: true }, content: links.flatMap((item, index) => index ? [text(", "), item] : [item]) });
const heading = (level: number, headingId: string, title: string, attrs: Record<string, unknown> = {}): Json => ({ type: "heading", attrs: { level, headingId, ...attrs }, content: [text(title)] });
const history = (...lines: string[]): Json => ({ type: "bulletList", content: lines.map(line => ({ type: "listItem", content: [p(line)] })) });
const page = (...content: Json[]) => ({ format: "atlas-rich", version: 1, plugins: [{ id: "heading-anchors", version: 1 }, { id: "atlas-requirements", version: 4 }, { id: "pages", version: 1 }, { id: "contacts", version: 2 }],
  document: { type: "doc", content } }) as MarkdownRichValue;
const host: ProjectorHost = { spaceId: () => "space-1", pageId: () => PAGE, isCatalog: () => false, open: vi.fn(),
  api: { catalog: async () => ({ definitions: [], warnings: [] }), definitions: async () => ({ definitions: [], warnings: [] }), setCatalogPage: async (pageId: string, isCatalog: boolean) => ({ pageId, isCatalog }),
    createDeployment: async () => ({ id: "x", title: "x" }) } };

/** An anonymised deployment (example.test): the portal's inputs, our work on them, a requirement of another section. */
const sample = () => page(
  heading(2, "portal", "Portál pacienta"),
  heading(3, "server", "Server pro portál", { state: "done", direction: "inbound", party: "IT nemocnice" }),
  heading(3, "ssl", "SSL certifikát", { state: "in_progress", direction: "inbound", party: "IT nemocnice" }), deps(link("server", "Server pro portál")),
  heading(3, "install", "Instalace portálu", { state: "planned" }), deps(link("server", "Server pro portál"), link("ssl", "SSL certifikát")), p("Poznámka."),
  heading(2, "souhlasy-oddil", "Informované souhlasy"),
  heading(3, "souhlasy", "Informované souhlasy", { state: "planned" }), p(""));

let made: { editor: Editor; destroy(): void; undo(): void } | undefined;
async function open(value: MarkdownRichValue) {
  let editor!: Editor;
  const capture: MarkdownPlugin = { id: "lines-test-capture", apiVersion: 1, create: () => ({ onCreate: context => { editor = context.editor; } }) };
  const controller = createMarkdownEditorController({ profile: "rich", source: { kind: "local", value }, editable: true,
    plugins: [...atlasContentPlugins({ kind: "edit", projector: host, canWrite: () => true }), createHeadingFoldPlugin(() => PAGE), capture] });
  const element = document.body.appendChild(document.createElement("div"));
  controller.attachView(element, { ariaLabel: "Stránka" });
  made = { editor, destroy: () => { controller.destroy(); element.remove(); }, undo: () => controller.dispatch({ type: "undo" }) };
  await new Promise(resolve => setTimeout(resolve, 0));
  return editor;
}
beforeAll(() => loadMarkdownDialect());
afterEach(() => { made?.destroy(); made = undefined; document.body.replaceChildren(); resetFoldStateForTests(); vi.useRealTimers(); });

const section = (editor: Editor, id: string) => requirementSections(editor.state.doc).find(item => item.id === id)!;
const requires = (editor: Editor, id: string) => section(editor, id).facts.dependencies.map(dependency => dependency.headingId);
const titles = (editor: Editor) => requirementSections(editor.state.doc).map(item => item.facts.title);
const key = (editor: Editor, el: Element, value: string, extra: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...extra });
  el.dispatchEvent(event);
  // The editor's own keys (an Enter or a Backspace in the text) as ProseMirror runs them.
  if (el === editor.view.dom && !event.defaultPrevented) editor.view.someProp("handleKeyDown", handler => handler(editor.view, event));
};
const type = (input: HTMLInputElement, value: string) => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };

describe("the blocker's text record (R3)", () => {
  it("writes who — what with the date as since, and reads it back; a record without a dash is only the reason", () => {
    const blocker = { who: "Petr Dvořák", reason: "Šablony nedodány", since: "2026-11-25" };
    expect(blockerRecord(blocker)).toBe("25. 11. 2026 — Blokováno: Petr Dvořák — Šablony nedodány");
    expect(blockerRecord(blocker, "09:30")).toBe("25. 11. 2026 9:30 — Blokováno: Petr Dvořák — Šablony nedodány".replace(" 9:30", " 09:30"));
    expect(readBlocker(blockerRecord(blocker))).toEqual(blocker);
    expect(readBlocker(blockerRecord(blocker, "09:30"))).toEqual(blocker);
    expect(readBlocker("25. 11. 2026 — Blokováno: chybí prostup")).toEqual({ who: "", reason: "chybí prostup", since: "2026-11-25" });
    expect(readBlocker(blockerRecord({ ...blocker, reason: "" }))).toEqual({ ...blocker, reason: "" });
    expect(readBlocker(blockerRecord({ who: "", reason: "", since: "2026-11-25" }))).toEqual({ who: "", reason: "", since: "2026-11-25" });
    expect(readBlocker("25. 11. 2026 — Vyzváno: IT nemocnice")).toBeNull();
  });

  it("reads the newest „Blokováno“ record of a section, whatever else its history holds", async () => {
    const editor = await open(page(heading(3, "a", "Šablony", { state: "blocked" }), history("26. 11. 2026 — Vyzváno: nemocnice", "25. 11. 2026 — Blokováno: Petr Dvořák — Šablony",
      "20. 11. 2026 — Blokováno: staré")));
    expect(sectionBlocker(editor.state.doc, section(editor, "a"))?.blocker).toEqual({ who: "Petr Dvořák", reason: "Šablony", since: "2026-11-25" });
  });

  it("blocks with a new record on top, rewrites it while blocked (an own state word kept), unblocks to the state before; each one undo step", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T09:15:00Z"));
    const editor = await open(page(heading(3, "a", "Šablony", { state: "in_progress" }), p("Poznámka.")));
    blockHeading(editor, "a", { who: "", reason: "", since: "2026-12-01" });
    expect(section(editor, "a").facts.state).toBe("blocked");
    expect(editor.state.doc.textContent).toContain("1. 12. 2026 10:15 — Blokováno");
    blockHeading(editor, "a", { who: "Dodavatel NIS", reason: "chybí šablony", since: "2026-12-01" });
    expect(sectionBlocker(editor.state.doc, section(editor, "a"))?.blocker).toEqual({ who: "Dodavatel NIS", reason: "chybí šablony", since: "2026-12-01" });
    // One record: the line is the record's better face, not a second one; its time stays on its day.
    expect(editor.state.doc.textContent.match(/Blokováno/g)).toHaveLength(1);
    expect(editor.state.doc.textContent).toContain("1. 12. 2026 10:15 — Blokováno: Dodavatel NIS — chybí šablony");
    unblockHeading(editor, "a");
    expect(section(editor, "a").facts.state).toBe("in_progress");
    expect(editor.state.doc.textContent).toContain("Blokováno: Dodavatel NIS");
    made!.undo();
    expect(section(editor, "a").facts.state).toBe("blocked");
    // A blocked one's own word („blokováno Staprem“) stays when the line is written.
    const own = await open(page(heading(3, "b", "Prostup", { state: "blocked", stateLabel: "blokováno Staprem" })));
    blockHeading(own, "b", { who: "Staprem", reason: "firewall", since: "2026-11-30" });
    expect(section(own, "b").facts.stateLabel).toBe("blokováno Staprem");
  });
});

describe("dependencies in both directions", () => {
  it("„Závisí na“ writes this requirement's line, „Blokuje“ the other's; both read back from either side and unlink with one undo step", async () => {
    const editor = await open(sample());
    expect(linkHeadings(editor, "souhlasy", { headingId: "install", title: "Instalace portálu" }, "requires")).toBeUndefined();
    expect(requires(editor, "souhlasy")).toEqual(["install"]);
    linkHeadings(editor, "ssl", { headingId: "souhlasy", title: "Informované souhlasy" }, "blocks");
    expect(requires(editor, "souhlasy")).toEqual(["install", "ssl"]);
    expect(dependentsOf(editor.state.doc, "ssl", PAGE).map(item => item.id)).toEqual(["install", "souhlasy"]);
    unlinkHeadings(editor, "install", { headingId: "server", pageId: PAGE });
    expect(requires(editor, "install")).toEqual(["ssl"]);
    unlinkHeadings(editor, "install", { headingId: "ssl", pageId: PAGE });
    // The line goes with its last link.
    expect(section(editor, "install").depsPos).toBeUndefined();
    made!.undo();
    expect(requires(editor, "install")).toEqual(["ssl"]);
  });

  it("refuses a link that closes a circle and names it; „Blokuje“ never writes into another page (R2)", async () => {
    const editor = await open(sample());
    expect(linkHeadings(editor, "server", { headingId: "install", title: "Instalace portálu" }, "requires"))
      .toBe("Nelze: vznikl by kruh Server pro portál → Instalace portálu → Server pro portál.");
    expect(linkHeadings(editor, "install", { headingId: "server", title: "Server pro portál" }, "blocks")).toContain("kruh");
    linkHeadings(editor, "souhlasy", { headingId: "vpn", title: "VPN", pageId: OTHER }, "blocks");
    expect(requirementSections(editor.state.doc).every(item => !item.facts.dependencies.some(dependency => dependency.headingId === "souhlasy"))).toBe(true);
    // „Závisí na“ another page's requirement is this page's own line.
    linkHeadings(editor, "souhlasy", { headingId: "vpn", title: "VPN", pageId: OTHER }, "requires");
    expect(section(editor, "souhlasy").facts.dependencies).toEqual([{ pageId: OTHER, headingId: "vpn", title: "VPN" }]);
  });

  it("a name nobody has becomes a new requirement „neřešeno“ at the end of the section (R5), linked at once; one undo step", async () => {
    const editor = await open(sample());
    const id = createLinkedRequirement(editor, "ssl", "Objednávka certifikátu", "requires")!;
    expect(titles(editor)).toEqual(["Server pro portál", "SSL certifikát", "Instalace portálu", "Objednávka certifikátu", "Informované souhlasy"]);
    expect(section(editor, id).facts).toMatchObject({ state: "planned", level: 3 });
    expect(requires(editor, "ssl")).toEqual(["server", id]);
    const blocked = createLinkedRequirement(editor, "souhlasy", "Právní posudek", "blocks")!;
    expect(titles(editor).at(-1)).toBe("Právní posudek");
    expect(requires(editor, blocked)).toEqual(["souhlasy"]);
    made!.undo();
    expect(titles(editor)).not.toContain("Právní posudek");
    expect(titles(editor)).toContain("Objednávka certifikátu");
  });
});

describe("the lines in the editor (Detail M and S)", () => {
  const dom = (editor: Editor) => editor.view.dom;
  const line = (editor: Editor, id: string, kind: string) => {
    let found: HTMLElement | null = null;
    for (let element = dom(editor).querySelector(`[data-heading-id="${id}"]`)?.nextElementSibling; element && !/^H\d$/.test(element.tagName); element = element.nextElementSibling)
      if (element.matches(`.rq-line--${kind}`)) found = element as HTMLElement;
    return found;
  };

  it("draws „Kdo“, „Blokuje“ and „Blokováno“ under an open requirement and the document's „Závisí na“ with its field; folded, chips instead", async () => {
    const editor = await open(page(heading(2, "g", "Portál"), heading(3, "server", "Server", { state: "done", party: "IT nemocnice", direction: "inbound" }),
      heading(3, "ssl", "SSL", { state: "blocked" }), deps(link("server", "Server")), history("25. 11. 2026 — Blokováno: Petr Dvořák — Šablony")));
    expect(line(editor, "server", "party")!.textContent).toBe("IT nemocnice");
    expect(line(editor, "server", "party")!.querySelector<HTMLElement>(".rq-party-line")!.dataset.label).toBe("Od koho");
    expect(line(editor, "server", "blocks")!.querySelector(".rq-dep-chips")!.textContent).toContain("SSL");
    expect(line(editor, "ssl", "blocked")!.textContent).toBe("Petr Dvořák — Šablony · od 25. 11. 2026");
    expect(dom(editor).querySelector('[data-heading-id="ssl"] [data-rq-chip="blocker"]')!.textContent).toBe("blokováno: Petr Dvořák");
    expect(dom(editor).querySelector("p[data-dependencies] .rq-dep-inline input")).not.toBeNull();
    expect(dom(editor).querySelectorAll("p[data-dependencies] .rq-dep-remove")).toHaveLength(1);
    // Folded (Detail S): the dependencies are one chip, the blocker chip says since when, the lines go.
    setFolded(`${PAGE}#ssl`, true);
    await vi.waitFor(() => expect(line(editor, "ssl", "blocked")).toBeNull());
    expect(dom(editor).querySelector('[data-heading-id="ssl"] [data-rq-chip="deps"]')!.textContent).toBe("závisí na 1");
    expect(dom(editor).querySelector('[data-heading-id="ssl"] [data-rq-chip="blocker"]')!.textContent).toBe("blokováno: Petr Dvořák · od 25. 11.");
  });

  it("types a dependency into the line: the page's requirements offered, Enter links it, Backspace in the empty field selects the last link", async () => {
    const editor = await open(sample());
    const input = () => dom(editor).querySelector<HTMLInputElement>(`[data-heading-id="install"] ~ p[data-dependencies] .rq-dep-input`)!;
    input().focus();
    type(input(), "souhl");
    const rows = () => [...document.querySelectorAll<HTMLElement>(".rq-dep-list [role=option]")].map(row => row.querySelector(".t")!.textContent);
    expect(rows()).toEqual(["Informované souhlasy", "Nový požadavek „souhl“"]);
    key(editor, input(), "Enter");
    expect(requires(editor, "install")).toEqual(["server", "ssl", "souhlasy"]);
    // The field is kept across the change: the keys stay in it.
    expect(document.activeElement).toBe(input());
    key(editor, input(), "Backspace");
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).node.attrs.title).toBe("Informované souhlasy");
  });

  it("„+“ offers only what is not there, asks a line with the keys in it, and adds notes written from the keyboard", async () => {
    const editor = await open(sample());
    const plus = dom(editor).querySelector<HTMLElement>('[data-heading-id="souhlasy"] .rq-add')!;
    plus.click();
    const items = await vi.waitFor(() => { const rows = [...document.querySelectorAll<HTMLElement>("[data-rq-add]")]; expect(rows.length).toBeGreaterThan(0); return rows; });
    expect(items.map(row => row.dataset.rqAdd)).toEqual(["party", "requires", "blocks", "note"]);
    expect(items.map(row => row.textContent!.trim())).toEqual(["Kdo", "Závisí na", "Blokuje", "Poznámka"]);
    // „Kdo“: the line comes with the keys in its party field; Enter saves the typed name as the heading's party.
    items[0]!.click();
    const party = await vi.waitFor(() => { const field = line(editor, "souhlasy", "party")?.querySelector<HTMLInputElement>("input"); expect(field).toBeTruthy(); expect(document.activeElement).toBe(field); return field!; });
    party.value = "Právní oddělení"; party.dispatchEvent(new Event("input", { bubbles: true }));
    party.closest("form")!.requestSubmit();
    // Written as the line is left (one step), the caret back in the title.
    await vi.waitFor(() => expect(section(editor, "souhlasy").facts.party).toBe("Právní oddělení"));
    expect(line(editor, "souhlasy", "party")!.textContent).toBe("Právní oddělení");
    // A requirement with a party and a dependency line is not offered them again.
    const ssl = dom(editor).querySelector<HTMLElement>('[data-heading-id="ssl"] .rq-add')!;
    ssl.click();
    await vi.waitFor(() => expect([...document.querySelectorAll<HTMLElement>('[data-heading-id="ssl"] ~ * [data-rq-add], body > * [data-rq-add]')].map(row => row.dataset.rqAdd)).toContain("note"));
    expect([...document.querySelectorAll<HTMLElement>("[data-rq-add]")].map(row => row.dataset.rqAdd)).not.toContain("party");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });

  it("notes: „+ Poznámka“ puts the caret into a new one after the last, Enter starts the next, Backspace in an empty one removes it", async () => {
    const editor = await open(sample());
    const texts = () => (editor.getJSON() as Json).content!.map(node => node.content?.map(child => child.text ?? "").join("") ?? "");
    const { addNote } = await import("./requirementHeadingView");
    addNote(editor, "install");
    const at = editor.state.selection.$head;
    expect(at.parent.type.name).toBe("paragraph");
    expect(texts().slice(5, 9)).toEqual([", ", "Poznámka.", "", "Informované souhlasy"]);
    editor.view.dispatch(editor.state.tr.insertText("Druhá poznámka"));
    key(editor, dom(editor), "Enter");
    expect(texts().slice(6, 9)).toEqual(["Poznámka.", "Druhá poznámka", ""]);
    key(editor, dom(editor), "Backspace");
    expect(texts().slice(6, 9)).toEqual(["Poznámka.", "Druhá poznámka", "Informované souhlasy"]);
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.$head.parent.textContent).toBe("Druhá poznámka");
    // An empty paragraph at the section's end is taken, not a second one made.
    addNote(editor, "souhlasy");
    expect(texts().at(-1)).toBe("");
    expect(editor.getJSON().content!.filter(node => node.type === "paragraph" && !node.content).length).toBe(1);
  });
});
