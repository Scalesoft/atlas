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
type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string; marks?: Json[] };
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
    // The editor's choice menu, as the heading's other chips open (no title; the first row has the keys).
    const rows = () => [...document.querySelectorAll<HTMLElement>(".rq-add-menu [role=menuitem]")];
    const items = await vi.waitFor(() => { expect(rows().length).toBeGreaterThan(0); return rows(); });
    expect(items.map(row => row.textContent!.trim())).toEqual(["Kdo", "Závisí na", "Blokuje", "Poznámka"]);
    expect(plus.getAttribute("aria-expanded")).toBe("true");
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
    // SSL has its party, its dependency line and a requirement it blocks: only a note is left to add.
    await vi.waitFor(() => expect(rows().map(row => row.textContent!.trim())).toEqual(["Poznámka"]));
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

describe("pages saved by 5.2 (no data change: read in the new lines, written back in the same shape)", () => {
  const timed = (...lines: string[]): Json => ({ type: "timedList", content: lines.map(line => ({ type: "timedItem", content: [p(line)] })) });
  /** A 5.2 deployment page as the editor saved it: a „Kdo:“ note copied from the catalog, the dependency line, the history as timed lists (a dated
   * bullet list is read as one by the editor's loader since 3.6, before these lines see it). */
  const saved = () => page(
    heading(2, "g", "Portál"),
    heading(3, "server", "Server", { state: "done", direction: "inbound", party: "IT nemocnice" }),
    heading(3, "install", "Instalace", { state: "blocked", party: "Tým nasazení" }), deps(link("server", "Server"), link("vpn", "VPN", OTHER)),
    p("Kdo: Tým nasazení."), p("Instalace podle příručky."),
    timed("26. 11. 2026 10:05 — Vyzváno: IT nemocnice", "25. 11. 2026 — Blokováno: chybí prostup", "20. 11. 2026 — Blokováno: Staprem — staré — ještě starší"),
    heading(3, "sms", "SMS brána", { state: "blocked", stateLabel: "blokováno Staprem" }), timed("24. 11. 2026 14:05 — Blokováno"),
    heading(3, "dns", "DNS", { state: "blocked" }), timed("23. 11. 2026 — Blokováno:Staprem   —   ručně upravený text "));
  const json = (editor: Editor) => JSON.stringify(editor.getJSON());

  it("opens without a change and reads today's text in the lines", async () => {
    const value = saved(), editor = await open(value);
    // Opening changes nothing: no rule rewrites a 5.2 document.
    expect(editor.state.doc.eq(editor.schema.nodeFromJSON(value.document))).toBe(true);
    const dom = editor.view.dom, lineOf = (id: string, kind: string) => {
      for (let element = dom.querySelector(`[data-heading-id="${id}"]`)?.nextElementSibling; element && !/^H\d$/.test(element.tagName); element = element.nextElementSibling)
        if (element.matches(`.rq-line--${kind}`)) return element.textContent;
      return null;
    };
    // „Kdo“ from the heading's attribute; the copied „Kdo: …“ note stays a note (R6).
    expect(lineOf("install", "party")).toBe("Tým nasazení");
    expect([...dom.querySelectorAll("p")].map(item => item.textContent)).toContain("Kdo: Tým nasazení.");
    // The newest „Blokováno“ record, whatever newer record of another kind stands above it; a record without a dash is only the reason.
    expect(lineOf("install", "blocked")).toBe("Bez určení — chybí prostup · od 25. 11. 2026");
    expect(lineOf("sms", "blocked")).toBe("Bez určení · od 24. 11. 2026");
    expect(lineOf("dns", "blocked")).toBe("Staprem — ručně upravený text · od 23. 11. 2026");
    expect(readBlocker("20. 11. 2026 — Blokováno: Staprem — staré — ještě starší")).toEqual({ who: "Staprem", reason: "staré — ještě starší", since: "2026-11-20" });
    // A lowercase word is no record (as the Přehled and the server read it).
    expect(readBlocker("20. 11. 2026 — blokováno: Staprem")).toBeNull();
    // The dependency line is the same paragraph; this page's link and another page's both read.
    expect(section(editor, "install").facts.dependencies.map(item => item.headingId)).toEqual(["server", "vpn"]);
    expect(lineOf("server", "blocks")).toContain("Instalace");
  });

  it("writes back in 5.2's shape: only the newest blocker record, the one link, the party attribute; notes and older records untouched", async () => {
    const editor = await open(saved()), before = editor.getJSON() as Json;
    blockHeading(editor, "install", { who: "Dodavatel", reason: "prostup ve firewallu", since: "2026-11-25" });
    unlinkHeadings(editor, "install", { headingId: "server", pageId: PAGE });
    blockHeading(editor, "sms", { who: "Staprem", reason: "", since: "2026-11-24" });
    const after = editor.getJSON() as Json, texts = (doc: Json) => JSON.stringify(doc).match(/"text":"[^"]*"/g)!;
    // The rewritten records are what 5.2 writes and reads („<date> — Blokováno: kdo — co“), their stamps kept.
    expect(texts(after)).toContain('"text":"25. 11. 2026 — Blokováno: Dodavatel — prostup ve firewallu"');
    // Who without what keeps the dash (R3: who is what stands before it; without it the name would read as the reason).
    expect(texts(after)).toContain('"text":"24. 11. 2026 14:05 — Blokováno: Staprem —"');
    expect(readBlocker("24. 11. 2026 14:05 — Blokováno: Staprem —")).toEqual({ who: "Staprem", reason: "", since: "2026-11-24" });
    // Everything else as it was: the „Kdo:“ note, the other records, the other link with no separator left, the states and own words.
    const changed = new Set(["25. 11. 2026 — Blokováno: chybí prostup", "24. 11. 2026 14:05 — Blokováno", ", "]);
    expect(texts(before).filter(item => !changed.has(JSON.parse(`{${item}}`).text))).toEqual(texts(after).filter(item => !/Dodavatel|Staprem —"$/.test(item)));
    const install = after.content!.findIndex(node => node.attrs?.headingId === "install");
    expect(after.content![install + 1]).toMatchObject({ type: "paragraph", attrs: { dependencies: true }, content: [link("vpn", "VPN", OTHER)] });
    expect(section(editor, "sms").facts).toMatchObject({ state: "blocked", stateLabel: "blokováno Staprem" });
    expect(json(editor)).not.toBe(JSON.stringify(before));
  });
});

describe("review findings", () => {
  it("„Blokuje“ shows other pages' requirements that depend on one with none of this page's, once the page's one answer arrives", async () => {
    let answer!: () => void;
    const answered = new Promise<void>(resolve => { answer = resolve; });
    let asked = 0;
    host.api.dependents = async () => { asked++; await answered; return { rows: [{ key: "souhlasy",
      row: { pageId: OTHER, pageTitle: "Nasazení B", requirement: { blockId: "x", key: "pilot", title: "Pilotní provoz", state: "planned" } } }] }; };
    try {
      const editor = await open(sample()), remote = () => [...editor.view.dom.querySelectorAll(".rq-line--blocks")].filter(line => line.textContent!.includes("Pilotní provoz"));
      // The consents have no dependent on this page: their „Blokuje“ comes when the server has answered, without holding the page up.
      expect(remote()).toHaveLength(0);
      answer();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(remote()).toHaveLength(1);
      // One question for the whole page, not one per requirement.
      expect(asked).toBe(1);
    } finally { delete host.api.dependents; }
  });

  it("unlinking takes only the link and its „, “: other text and plain page links in the line stay", async () => {
    const plain: Json = { type: "pageReference", attrs: { id: OTHER, title: "Příručka", url: `#/pages/${OTHER}` } };
    const editor = await open(page(heading(3, "a", "A", { state: "planned" }), heading(3, "b", "B", { state: "planned" }),
      { type: "paragraph", attrs: { dependencies: true }, content: [link("a", "A"), text(", "), plain, text(", "), link("c", "C")] },
      heading(3, "c", "C", { state: "planned" }), heading(3, "d", "D", { state: "planned" }), { type: "paragraph", attrs: { dependencies: true }, content: [link("a", "A"), text(" (viz mail)")] }));
    unlinkHeadings(editor, "b", { headingId: "c", pageId: PAGE });
    const line = (id: string) => { const json = editor.getJSON() as Json, at = json.content!.findIndex(node => node.attrs?.headingId === id); return json.content![at + 1]!; };
    expect(line("b").content!.map(node => node.type === "text" ? node.text : node.attrs!.title)).toEqual(["A", ", ", "Příručka"]);
    unlinkHeadings(editor, "d", { headingId: "a", pageId: PAGE });
    // The line's own text stays, a note again (the editor's rule for a line left with text and no link).
    expect(line("d")).toMatchObject({ type: "paragraph", attrs: { dependencies: false }, content: [{ type: "text", text: " (viz mail)" }] });
  });

  it("a record with marks keeps them: the line adds a new record on top instead of rewriting it", async () => {
    const editor = await open(page(heading(3, "a", "A", { state: "blocked" }),
      { type: "timedList", content: [{ type: "timedItem", content: [{ type: "paragraph", content: [text("25. 11. 2026 — Blokováno: Stapro — "), { type: "text", text: "chybí prostup", marks: [{ type: "bold" }] }] }] }] }));
    expect(sectionBlocker(editor.state.doc, section(editor, "a"))).toMatchObject({ blocker: { who: "Stapro", reason: "chybí prostup" }, plain: false });
    blockHeading(editor, "a", { who: "Stapro", reason: "prostup objednán", since: "2026-11-26" });
    const json = JSON.stringify(editor.getJSON());
    expect(json).toContain('"marks":[{"type":"bold"}]');
    expect(sectionBlocker(editor.state.doc, section(editor, "a"))?.blocker).toEqual({ who: "Stapro", reason: "prostup objednán", since: "2026-11-26" });
  });

  it("a lock toggle draws the writer's controls of the lines away and back", async () => {
    const editor = await open(sample()), controls = () => editor.view.dom.querySelectorAll(".rq-dep-input, .rq-dep-remove").length;
    const writer = controls();
    expect(writer).toBeGreaterThan(0);
    editor.setEditable(false);
    await vi.waitFor(() => expect(controls()).toBe(0));
    editor.setEditable(true);
    await vi.waitFor(() => expect(controls()).toBe(writer));
  });
});
