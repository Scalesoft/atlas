import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageRequirement } from "../requirementModel";
import type { OutlineEntry } from "../requirementOverview";
import { requirementDefaults, type RequirementAttributes, type RequirementState } from "../requirementTypes";
import { setViewPrefs } from "../requirementViewMode";
import RequirementBlockerLine from "../RequirementBlockerLine.vue";
import type { KanbanHost } from "./kanbanHost";
import RequirementKanban from "./RequirementKanban.vue";

const toasts: { message: string; undo?: () => void }[] = [];
vi.mock("../../composables/useToast", () => ({ useToast: () => ({ success: (message: string, options?: { undo?: () => void }) => toasts.push({ message, undo: options?.undo }), warning: (message: string) => toasts.push({ message }) }) }));

const item = (id: string, attrs: Partial<RequirementAttributes> = {}): PageRequirement => ({ id, title: id, ancestors: [], attrs: { ...requirementDefaults, key: id, ...attrs } });
const entries: OutlineEntry[] = [{ heading: "Portál", level: 2 }, { block: "ssl" }, { block: "install" }, { block: "proxy" }, { block: "pilot" }, { block: "sablona" }];

/** A page whose host writes into the items as the editor would, and records what it was asked to write. */
function page(width = Infinity) {
  const items = ref<PageRequirement[]>([
    item("ssl", { state: "waiting_for_input", party: "IT nemocnice" }), item("install", { state: "planned" }), item("proxy", { state: "in_progress" }),
    item("pilot", { state: "in_progress", stateLabel: "k ověření" }), item("sablona", { state: "in_progress", stateLabel: "k ověření" }),
  ]);
  const writes: string[] = [], popovers: Parameters<KanbanHost["popover"]>[0][] = [];
  const write = (id: string, attrs: Partial<RequirementAttributes>) => { items.value = items.value.map(each => each.id === id ? item(id, { ...each.attrs, ...attrs }) : each); };
  const canEdit = ref(true);
  const host: KanbanHost = {
    editable: () => canEdit.value,
    setState: (id, state, word = "") => { writes.push(`${id}:${state}:${word}`); write(id, { state, stateLabel: word }); },
    setParty: (id, state, party) => { writes.push(`${id}:${state}:party=${party}`); write(id, { state, stateLabel: "", party }); },
    block: (id, blocker, was) => { writes.push(`${id}:blocker=${blocker.who} — ${blocker.reason}:was=${was.state}`); }, blocker: () => null,
    add: (after, title) => { if (canEdit.value) writes.push(`${after}+${title}`); return canEdit.value; }, title: () => null, notes: () => [], suggest: async () => [], lastChange: () => ({ remote: false }),
    popover: options => { popovers.push(options); return () => options.closed?.(); },
  };
  // The board measures its own width (one column below five states' room).
  vi.stubGlobal("ResizeObserver", class { constructor(private readonly report: ResizeObserverCallback) {} observe(target: Element) { this.report([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver); void target; } disconnect() {} unobserve() {} });
  const Board = defineComponent({ setup: () => () => h(RequirementKanban, { items: items.value, entries, notes: new Map(), pageId: `kb-${width}`, host, show: () => {} }) });
  const wrapper = mount(Board, { attachTo: document.body });
  const card = (id: string) => wrapper.find(`[data-kb-key="${id}"]`);
  const state = (id: string): RequirementState => items.value.find(each => each.id === id)!.attrs.state;
  return { wrapper, items, writes, popovers, card, state, canEdit };
}
const drop = async (board: ReturnType<typeof page>, id: string, column: string) => {
  const dataTransfer = { setData: () => {}, effectAllowed: "", dropEffect: "" };
  await board.card(id).trigger("dragstart", { dataTransfer });
  const cell = board.wrapper.find(`[data-kb-cell$="|${column}"]`);
  await cell.trigger("dragover", { dataTransfer });
  await cell.trigger("drop", { dataTransfer });
};

beforeEach(() => { toasts.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("the requirements Kanban", () => {
  it("lays the columns, a word column after its state, and its lane by section", async () => {
    const board = page();
    await flushPromises();
    expect(board.wrapper.findAll(".kb-col .kb-col-name").map(name => name.text())).toEqual(["Neřešeno", "Čeká na vstup", "Blokováno", "Rozpracováno", "K ověření", "Hotovo"]);
    expect(board.wrapper.find(".kb-lane-name").text()).toBe("Portál");
    expect(board.wrapper.find('[data-kb-cell$="|in_progress:k ověření"]').findAll("[data-kb-key]")).toHaveLength(2);
  });

  it("a drag into a word column writes the state and the word, and its Zpět takes back that card only", async () => {
    const board = page();
    await flushPromises();
    await drop(board, "proxy", "in_progress:k ověření");
    expect(board.writes).toEqual(["proxy:in_progress:k ověření"]);
    await drop(board, "install", "done");
    expect(toasts.map(toast => toast.message)).toEqual(["„proxy“ je ve sloupci K ověření.", "„install“ je ve sloupci Hotovo."]);
    toasts[0]!.undo!();
    expect(board.writes.at(-1)).toBe("proxy:in_progress:");
    expect(board.state("install")).toBe("done");
  });

  it("Zpět leaves a card someone moved since where they put it, and says so (BOARD-7)", async () => {
    const board = page();
    await flushPromises();
    await drop(board, "install", "in_progress");
    board.items.value = board.items.value.map(each => each.id === "install" ? item("install", { ...each.attrs, state: "done" }) : each);
    await nextTick();
    const writes = board.writes.length;
    toasts[0]!.undo!();
    expect(board.state("install")).toBe("done");
    expect(board.writes).toHaveLength(writes);
    expect(toasts.at(-1)!.message).toBe("„install“ mezitím změnil někdo jiný, zůstává ve sloupci Hotovo.");
  });

  it("quick add keeps its field and title while the page cannot be written, and writes them after (BOARD-19)", async () => {
    const board = page();
    await flushPromises();
    await board.wrapper.find('[data-kb-cell$="|planned"] [data-kb-add]').trigger("click");
    const field = () => board.wrapper.find<HTMLInputElement>("[data-kb-add-input]");
    await field().setValue("Záloha");
    board.canEdit.value = false;
    await nextTick();
    expect(field().exists()).toBe(true);
    await board.wrapper.find(".kb-add-form").trigger("submit");
    expect(field().element.value).toBe("Záloha");
    expect(board.writes).toEqual([]);
    expect(board.wrapper.find("[data-kb-add]").exists()).toBe(false);
    board.canEdit.value = true;
    await nextTick();
    await board.wrapper.find(".kb-add-form").trigger("submit");
    expect(board.writes).toEqual(["sablona+Záloha"]);
    expect(field().element.value).toBe("");
  });

  it("Alt+→ into Blokováno asks once the card has travelled; Esc takes the move back, an answer writes the record", async () => {
    const board = page();
    await flushPromises();
    await board.card("ssl").find("[data-kb-title]").trigger("keydown", { key: "ArrowRight", altKey: true });
    expect(board.state("ssl")).toBe("blocked");
    expect(board.popovers).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(board.popovers.map(each => each.component)).toEqual([RequirementBlockerLine]);
    board.popovers[0]!.closed!();
    await nextTick();
    expect(board.state("ssl")).toBe("waiting_for_input");
    expect(board.writes.at(-1)).toBe("ssl:waiting_for_input:");

    await board.card("ssl").find("[data-kb-title]").trigger("keydown", { key: "ArrowRight", altKey: true });
    vi.advanceTimersByTime(1000);
    (board.popovers[1]!.props.onSave as (blocker: { who: string; reason: string; since: string }) => void)({ who: "Dodavatel NIS", reason: "chybí specifikace", since: "2026-12-01" });
    board.popovers[1]!.closed!();
    await nextTick();
    expect(board.state("ssl")).toBe("blocked");
    expect(board.writes.at(-1)).toBe("ssl:blocker=Dodavatel NIS — chybí specifikace:was=waiting_for_input");
  });

  it("closes a question whose card a colleague moved meanwhile and keeps the colleague's change", async () => {
    const board = page();
    await flushPromises();
    await board.card("ssl").find("[data-kb-title]").trigger("keydown", { key: "ArrowRight", altKey: true });
    vi.advanceTimersByTime(1000);
    const writes = board.writes.length;
    board.items.value = board.items.value.map(each => each.id === "ssl" ? item("ssl", { ...each.attrs, state: "done" }) : each);
    await nextTick();
    // The dropped question's field saves as it closes (its blur): no answer, nothing written.
    (board.popovers[0]!.props.onSave as (blocker: { who: string; reason: string; since: string }) => void)({ who: "", reason: "", since: "2026-12-01" });
    expect(board.writes).toHaveLength(writes);
    expect(board.state("ssl")).toBe("done");
  });

  it("on a narrow board shows one column and moves a card from the keyboard to its tab, with Zpět", async () => {
    const board = page(600);
    setViewPrefs("kb-600", { column: "in_progress" });
    await flushPromises();
    expect(board.wrapper.find("[data-kanban]").attributes("data-narrow")).toBe("true");
    expect(board.wrapper.findAll(".kb-col[data-shown]")).toHaveLength(1);
    await board.card("proxy").find("[data-kb-title]").trigger("keydown", { key: "ArrowRight", altKey: true });
    await flushPromises();
    vi.advanceTimersByTime(10);
    await flushPromises();
    expect(board.writes).toEqual(["proxy:in_progress:k ověření"]);
    expect((document.activeElement as HTMLElement | null)?.dataset.value).toBe("in_progress:k ověření");
    expect(toasts).toHaveLength(1);
    toasts[0]!.undo!();
    expect(board.state("proxy")).toBe("in_progress");
    expect(board.items.value.find(each => each.id === "proxy")!.attrs.stateLabel).toBe("");
  });

  it("moves a card of the folded „netýká se“ back by the keyboard, past the last column into it and out", async () => {
    const board = page();
    board.items.value = [...board.items.value, item("archiv", { state: "done" })];
    await flushPromises();
    await board.card("archiv").find("[data-kb-title]").trigger("keydown", { key: "ArrowRight", altKey: true });
    expect(board.state("archiv")).toBe("not_applicable");
    await board.wrapper.find(".kb-fold-toggle").trigger("click");
    await flushPromises();
    await board.card("archiv").find("[data-kb-title]").trigger("keydown", { key: "ArrowLeft", altKey: true });
    expect(board.state("archiv")).toBe("done");
  });
});
