import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mount, type VueWrapper } from "@vue/test-utils";
import PrintDocument from "./PrintDocument.vue";
import type { PrintSnapshot } from "./main";

/*
 * The PDF prints the page's one editor, read-only (UX review 3.6, F1): the Přehled counts the requirement headings, and each heading
 * keeps its checkbox, state and party. The static renderer printed „0 % · 0 z 0“ and plain headings.
 */
type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string };
const text = (value: string): Json => ({ type: "text", text: value });
const heading = (headingId: string, title: string, attrs: Record<string, unknown>): Json => ({ type: "heading", attrs: { level: 3, headingId, ...attrs }, content: [text(title)] });
const document_ = { format: "atlas-rich", version: 1, plugins: [{ id: "heading-anchors", version: 1 }, { id: "atlas-requirements", version: 4 }],
  document: { type: "doc", content: [
    { type: "overview", attrs: { id: "5d1b8a3e-2c47-4e9f-8a60-7b3c9d2e1f40", kind: "requirements" } },
    heading("smlouva", "Smlouva podepsána", { state: "done", direction: "inbound", party: "DODAVATEL" }),
    heading("predani", "Předání dokumentace", { state: "waiting_for_input", direction: "outbound", party: "Nemocnice" }),
    { type: "paragraph", content: [text("Kde uloženo: C:\\TMP\\Projekty\\dlouhá\\cesta.pdf")] },
  ] } };
const snapshot: PrintSnapshot = { sourceOrigin: "https://atlas.example", title: "Zakázka", space: "Prostor", version: 3, isPublished: true,
  activeFrom: "2026-11-01T10:00:00Z", exportedAt: "2026-11-04T10:00:00Z", pageId: "0b5f3c1e-0000-4000-8000-0000000000a1",
  contentJson: JSON.stringify(document_), details: ["revision"] };

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren(); });

it("prints the requirement overview's numbers and each heading's state and party", async () => {
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
  const ready = vi.fn(), failure = vi.fn();
  wrapper = mount(PrintDocument, { props: { snapshot, onReady: ready, onFailure: failure }, attachTo: document.body });
  await vi.waitFor(() => expect(ready.mock.calls.length + failure.mock.calls.length).toBe(1), { timeout: 10_000 });
  expect(failure).not.toHaveBeenCalled();
  const content = document.querySelector(".print-content")!, squash = (value?: string | null) => (value ?? "").replace(/\s+/g, " ");
  // The overview over the live document, not the old requirement blocks (its percentage counts up in motion, which jsdom does not end).
  // The card leads with the states and then the parties' counts (b12068488).
  const overview = squash(content.querySelector("[data-overview-kind='requirements']")?.textContent);
  expect(overview).toContain("1 z 2 hotovo");
  expect(overview).toContain("1 vstup · 1 předání");
  const rows = [...content.querySelectorAll<HTMLElement>(".ProseMirror > h3[data-state]")];
  // The party is the „Kdo“ line under the heading (5.3), its label drawn: „Od koho“, and „Na koho čekáme“ while it waits for input.
  const party = (row: HTMLElement) => { const line = row.nextElementSibling?.querySelector<HTMLElement>(".rq-party-line"); return line ? `${line.dataset.label}: ${squash(line.textContent).trim()}` : ""; };
  expect(rows.map(row => [row.dataset.state, (row.querySelector("input.rq-check") as HTMLInputElement | null)?.checked,
    squash(row.querySelector("[data-rq-chip='state']")?.textContent).trim(), party(row)]))
    .toEqual([["done", true, "hotovo", "Od koho: DODAVATEL"], ["waiting_for_input", false, "čeká na vstup", "Na koho čekáme: Nemocnice"]]);
});

it("keeps Atlas links relative without a configured public origin (a recurring export never takes the Host header)", async () => {
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
  const linked = { format: "atlas-rich", version: 1, document: { type: "doc", content: [{ type: "paragraph", content: [
    { type: "text", text: "Příručka", marks: [{ type: "link", attrs: { href: "/spaces/x" } }] }] }] } };
  const ready = vi.fn(), failure = vi.fn();
  wrapper = mount(PrintDocument, { props: { snapshot: { ...snapshot, sourceOrigin: "", contentJson: JSON.stringify(linked) }, onReady: ready, onFailure: failure },
    attachTo: document.body });
  await vi.waitFor(() => expect(ready.mock.calls.length + failure.mock.calls.length).toBe(1), { timeout: 10_000 });
  expect(failure).not.toHaveBeenCalled();
  expect(document.querySelector(".print-content a")?.getAttribute("href")).toBe("/spaces/x");
});

/*
 * On the page a large diagram keeps half its natural size and its block scrolls (the editor's drawing.css). Paper cannot scroll: a wide
 * flow printed clipped at the block's edge. In print it fits the column and 640 px of height again, as before.
 */
it("prints a large diagram whole, fitted to the column, not cut off at the edge of a scrolling block", () => {
  // vitest runs in src/Atlas.Web, and a ?raw import of CSS comes back empty there.
  const printCss = readFileSync("src/print/print.css", "utf8");
  const rule = (selector: string) => printCss.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  expect(rule(".print-content .md-diagram-drawing::part(stage)")).toMatch(/max-height:\s*none;\s*overflow:\s*visible/);
  expect(rule(".print-content .md-diagram-drawing::part(drawing)")).toMatch(/width:\s*auto;\s*max-width:\s*100%;\s*max-height:\s*640px/);
});
