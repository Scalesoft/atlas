<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";
import AtlasIcon from "../../components/AtlasIcon.vue";
import BoardPresence from "../../components/boards/canvas/BoardPresence.vue";
import InlineReveal from "../../components/settings/InlineReveal.vue";
import OptionPills from "../../components/settings/OptionPills.vue";
import { useToast } from "../../composables/useToast";
import { useWorkspacePanel } from "../../composables/useWorkspacePanel";
import t from "../../i18n/projector";
import tk from "../../i18n/projector-kanban";
import { isAgentUser } from "../../live/agentUser";
import { animateAtlas, FEEDBACK_HOLD_MS, literalMs, motionMs, prefersReducedMotion, RISE_IN_ROWS, riseIn, travelTiming } from "../../motion/aiMotion";
import { setOverviewLevel } from "../../overview/overviewKinds";
import { foldAll } from "../../editor/foldState";
import { headingKey } from "../../editor/headingFold";
import { pragueNow, scrollMarkdownIntoView } from "@atlas/markdown/core";
import RequirementBlockerLine from "../RequirementBlockerLine.vue";
import RequirementStateMenu from "../RequirementStateMenu.vue";
import { stateIcons } from "../requirementLook";
import { requirementName, type PageRequirement } from "../requirementModel";
import { overviewSections, sectionName, type OutlineEntry } from "../requirementOverview";
import { awaitedOf, columnId, dealUnits, kanbanColumns, kanbanLanes, movedCards, placeOf, stepColumn, wordRoom, type KanbanColumn, type KanbanLane } from "../requirementKanban";
import { capital, partyName, requirementStateLabel, unknownParty } from "../requirementSummary";
import type { Blocker } from "../requirementLines";
import type { RequirementState } from "../requirementTypes";
import { compareRequirements, setViewPrefs, viewPrefs } from "../requirementViewMode";
import KanbanCard from "./KanbanCard.vue";
import KanbanDock from "./KanbanDock.vue";
import { editorKanbanHost, type KanbanHost } from "./kanbanHost";
import type { Editor } from "@tiptap/core";
import { flyerOf, flyTo, offsetTo, offsetToMiddle, spotIn, type Flyer, type Spot } from "./kanbanFly";
import { pointerOver, useKanbanPresence } from "./kanbanPresence";

/**
 * The page's requirements as a Kanban (plan 5.3 § 7c, docs/projector-kanban-5.3.md, owner's decisions 1–14): a view of the document's
 * requirement headings at the overview's level K, never a board of its own. Columns are the states and up to three words of „Vlastní…“
 * (requirementKanban.ts), lanes the page's sections (or its parties, or none: „Seskupit“). A card moves by a drag, by Alt+←/→ or by
 * its state menu; every way writes the heading's state (and word) only, through the host. Into „Blokováno“ and „Čeká na vstup“ a move
 * asks what the state menu asks, once the card has travelled; Esc there takes the move back. A drag offers „Zpět“ for that card.
 * Short of room for the five states (the dock, a small window, a phone: the board's own width) one column shows at a time with a
 * switcher of the columns and their counts; a card moved there flies to its column's tab and a toast offers „Zpět“.
 * The others' pointers are a board's (BoardPresence); a bulk change of someone else's gathers into a stack with its count that the
 * writer's pointer carries to the columns and deals out (owner's decisions 9, 12). No author stays on a card (decision 13).
 */
const props = defineProps<{
  items: readonly PageRequirement[];
  /** The page's outline (its headings, for the lanes by section). */
  entries: readonly OutlineEntry[];
  /** The blocked requirements' records, by id (the outline's: they change with the records, the board reads them anew then). */
  notes: ReadonlyMap<string, string>;
  /** The page whose view (its lanes, the column shown) this is. */
  pageId: string;
  /** The page's editor the moves write into (its host made here, so it lives while the board does); none: read only. */
  editor?: Editor;
  /** What writes the page instead of the editor's host (a test's). */
  host?: KanbanHost;
  /** Takes the reader to a requirement's heading on the page. */
  show: (item: PageRequirement) => void;
}>();

const root = ref<HTMLElement>();
const layer = ref<HTMLElement>();
const host = props.host ?? (props.editor ? editorKanbanHost(props.editor) : undefined);
const editable = computed(() => !!host?.editable());
const view = computed(() => viewPrefs(props.pageId).value);
const today = pragueNow().date;
const label = (state: RequirementState) => capital(requirementStateLabel(state));
// In the order of the page, or as „Řadit“ sorts the overview (a stable sort: equal ones keep the page's order).
const ordered = computed(() => view.value.sort ? [...props.items].sort((a, b) => compareRequirements(view.value.sort, a.attrs, b.attrs)) : props.items);
const active = computed(() => ordered.value.filter(item => item.attrs.state !== "not_applicable"));
const folded = computed(() => ordered.value.filter(item => item.attrs.state === "not_applicable"));
const unfolded = ref(false);

/** The room decides (the board's own width, measured): words give way first, below the five states one column at a time. */
const width = ref(Infinity);
const room = computed(() => wordRoom(width.value));
const narrow = computed(() => room.value < 0);
const columns = computed(() => kanbanColumns(props.items, narrow.value ? 3 : room.value));
const lanes = computed(() => kanbanLanes(active.value, view.value.group, props.entries));
const fold: KanbanColumn = { id: "not_applicable", state: "not_applicable", word: "" };
const placed = (item: PageRequirement) => placeOf(columns.value, item);
const inColumn = (items: readonly PageRequirement[], column: KanbanColumn) => items.filter(item => placed(item) === column.id);
const columnLabel = (column: KanbanColumn) => column.word ? capital(column.word) : label(column.state);
/** A card's word when its word has no column: a chip. */
const wordOf = (item: PageRequirement) => item.attrs.stateLabel.trim() && placed(item) === item.attrs.state ? item.attrs.stateLabel.trim() : "";
const awaited = computed(() => awaitedOf(props.items));
const waitedBy = computed(() => {
  const found = new Map<string, PageRequirement[]>();
  awaited.value.forEach((open, id) => { const item = props.items.find(each => each.id === id); if (item) open.forEach(other => found.set(other.id, [...found.get(other.id) ?? [], item])); });
  return found;
});
const none: readonly PageRequirement[] = [];
const noBlocker = { who: "", reason: "" };
// Read as the „Blokováno“ line reads it (requirementLines.ts sectionBlocker); `notes` is what changes with the records.
const blockers = computed(() => {
  void props.notes;
  return new Map(props.items.filter(item => item.attrs.state === "blocked").map(item => [item.id, host?.blocker(item.id) ?? noBlocker]));
});
/** A card's section, named when the lanes are not the sections. */
const sections = computed(() => new Map(overviewSections(props.items, props.entries).flatMap(section => section.items.map(item => [item.id, sectionName(section.path)] as const))));
const sectionOf = (item: PageRequirement) => view.value.group === "section" ? "" : sections.value.get(item.id) ?? "";
const laneLabel = (lane: KanbanLane) => view.value.group === "party" ? partyName(lane.label || unknownParty) : lane.label || t.card.untitledSection;
const cellId = (lane: string, column: string) => `${lane}|${column}`;

let observer: ResizeObserver | undefined, measured = false;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => { width.value = entry?.contentRect.width ?? 0; void nextTick(() => { measured = true; }); });
  if (root.value) observer.observe(root.value);
  // The board arrives: its cards rise in as list rows do (not while it is built hidden under the page it replaces, `.editor-hydrating`).
  if (!root.value?.closest(".editor-hydrating")) riseIn(cards(), { ms: RISE_IN_ROWS.ms, stagger: RISE_IN_ROWS.stagger, cap: RISE_IN_ROWS.cap });
});

// One column at a time: the one chosen (kept in the page's view), a word column that went giving way to its state.
const column = computed(() => columns.value.some(each => each.id === view.value.column) ? view.value.column : view.value.column.split(":")[0]!);
const setColumn = (id: string) => setViewPrefs(props.pageId, { column: id });
const switcher = computed(() => columns.value.map(each => ({
  value: each.id, label: columnLabel(each), icon: each.word ? "pencil" : stateIcons[each.state], badge: String(inColumn(active.value, each).length),
})));
const shownColumn = computed(() => columns.value.find(each => each.id === column.value));
const tabOf = (id: string) => root.value?.querySelector<HTMLElement>(`.kb-switch [data-value="${CSS.escape(id)}"]`) ?? undefined;
const cards = () => [...root.value?.querySelectorAll<HTMLElement>("[data-kb-key]") ?? []].filter(element => element.offsetParent);
const cardOf = (id?: string) => cards().find(element => element.dataset.kbKey === id);
const focusCard = (id?: string) => cardOf(id)?.querySelector<HTMLElement>("[data-kb-title]")?.focus();

const toaster = useToast();
const columnOf = (item: PageRequirement) => { const where = columns.value.find(each => each.id === placed(item)); return where ? columnLabel(where) : label(item.attrs.state); };
/** Where a card is now, in words: the live region of the wide board, the toast of one column. */
function whereIs(id: string) {
  const item = props.items.find(each => each.id === id);
  return item ? tk.where(requirementName(item), columnOf(item)) : "";
}
const said = ref("");
const announce = (id: string) => void nextTick(() => { said.value = whereIs(id); });

// ——— Moves ———

interface Before { readonly state: RequirementState; readonly word: string; readonly party: string; readonly contactId: string }
const beforeOf = (item: PageRequirement): Before => ({ state: item.attrs.state, word: item.attrs.stateLabel, party: item.attrs.party, contactId: item.attrs.partyContactId });
const stands = (id: string) => { const item = props.items.find(each => each.id === id); return JSON.stringify(item && beforeOf(item)); };
/** One card back to how it was before its move; someone else's change meanwhile, of it or of another, is not touched otherwise. */
function restore(id: string, before: Before) {
  const item = props.items.find(each => each.id === id);
  if (!item || !host) return;
  if (item.attrs.party !== before.party) host.setParty(id, before.state, before.party, before.contactId);
  host.setState(id, before.state, before.word);
  announce(id);
}
/** A move that asks (into „blokováno“, or „čeká na vstup“ without a party): kept until it is answered, for Esc. */
const pending = shallowRef<{ id: string; state: RequirementState; before: Before; column: string; close?: () => void }>();
/**
 * A card to another column: the heading's state (and word, a party with it from the state menu's question). A move by a drag, or any on
 * one column, offers „Zpět“ for that card; one by the keys or the menu on the wide board is read out.
 */
function move(item: PageRequirement, target: KanbanColumn, via: "drag" | "menu" | "keys", party?: { name: string; contactId: string }) {
  if (!host || (item.attrs.state === target.state && item.attrs.stateLabel.trim().toLowerCase() === target.word.trim().toLowerCase() && !party)) return;
  const before = beforeOf(item), shown = column.value;
  const asks = !pending.value && (target.state === "blocked" || (target.state === "waiting_for_input" && !party));
  // One column shown: a move that asks takes the reader along to the card's new column, where it asks.
  if (asks && narrow.value) setColumn(target.id);
  if (party) host.setParty(item.id, target.state, party.name, party.contactId); else host.setState(item.id, target.state, target.word);
  if (asks) { pending.value = { id: item.id, state: target.state, before, column: shown }; ask(item.id); return; }
  announce(item.id);
  if (via === "drag" || narrow.value) void nextTick(() => { const after = stands(item.id); toaster.success(whereIs(item.id), { id: "kb-move", undo: () => undo(item.id, before, after) }); });
}
/** „Zpět“ of a move: only while the card is still as the move left it, never over someone else's newer change. */
function undo(id: string, before: Before, after: string) {
  if (stands(id) === after) { restore(id, before); return; }
  const item = props.items.find(each => each.id === id);
  toaster.warning(item ? tk.changedMeanwhile(requirementName(item), columnOf(item)) : tk.gone);
}
/** Esc at the question (its panel closed unanswered): the card goes back, and so does the column shown. */
function cancel(id: string) {
  const was = pending.value;
  if (was?.id !== id) return;
  pending.value = undefined;
  if (narrow.value) setColumn(was.column);
  restore(id, was.before);
  void nextTick(() => focusCard(id));
}
const travel = () => motionMs(root.value ?? document.documentElement, "--atlas-motion-base") * 1.25;
/** The question opens at the card's state chip once the card has arrived (the longest travel); a move taken back before stays quiet. */
function ask(id: string) {
  const chip = () => cardOf(id)?.querySelector<HTMLElement>("[data-kb-state]");
  setTimeout(() => {
    const now = pending.value, item = props.items.find(each => each.id === id);
    if (now?.id !== id || !item || !root.value || !host) return;
    let answered = false;
    const closed = () => { if (pending.value?.id === id) { if (answered) pending.value = undefined; else cancel(id); } };
    // The „Blokováno“ line itself (its keys: Enter or leaving saves, Esc and its × close unanswered, which takes the move back).
    now.close = now.state === "blocked"
      ? host.popover({ anchor: chip, title: t.lines.blockerQuestion, variant: "panel", component: RequirementBlockerLine, closed, className: "rq-line-panel is-wide-line",
        props: { blocker: null, today, suggest: host.suggest, editable: true, autofocus: true,
          // A question dropped meanwhile (its card moved by someone else, the board gone) blurs its field on closing: that is no answer.
          onSave: (blocker: Blocker) => { if (pending.value?.id !== id) return; answered = true; host.block(id, blocker, { state: now.before.state, stateLabel: now.before.word }); } } })
      : host.popover({ anchor: chip, title: t.summary.waitingOn, variant: "panel", component: RequirementStateMenu, closed,
        props: { state: item.attrs.state, party: item.attrs.party, partyContactId: item.attrs.partyContactId, asking: true, suggest: host.suggest, focus: item.attrs.state,
          back: () => now.close?.(),
          pick: (_state: RequirementState, who?: string, contact?: string) => { if (who === undefined) return; answered = true; host.setParty(id, "waiting_for_input", who, contact ?? ""); } } });
  }, travel());
}
// A question whose card went (someone else's change, the level switched): it does not wait for an answer that cannot come.
const dropQuestion = () => { const now = pending.value; pending.value = undefined; now?.close?.(); };
watch(() => props.items, items => { const now = pending.value; if (now && !items.some(item => item.id === now.id && item.attrs.state === now.state)) dropQuestion(); });
onBeforeUnmount(dropQuestion);

/** The state chip's menu: the states (the menu asks on whom we wait, and first when prerequisites are missing), „Vlastní…“. */
function menu(item: PageRequirement, chip: HTMLElement) {
  if (!host) return;
  const anchor = () => cardOf(item.id)?.querySelector<HTMLElement>("[data-kb-state]") ?? (chip.isConnected ? chip : null);
  const state = (next: RequirementState): KanbanColumn => ({ id: next, state: next, word: "" });
  let close: (() => void) | undefined;
  const open = (asking: boolean) => {
    close = host.popover({ anchor, title: asking ? t.summary.waitingOn : t.heading.stateTitle, variant: asking ? "panel" : "menu", component: RequirementStateMenu,
      props: { state: item.attrs.state, party: item.attrs.party, partyContactId: item.attrs.partyContactId, stateLabel: item.attrs.stateLabel, missing: awaited.value.get(item.id)?.length ?? 0,
        asking, focus: item.attrs.state, suggest: asking ? host.suggest : undefined,
        pick: (next: RequirementState, who?: string, contact?: string) => move(item, state(next), "menu", who !== undefined ? { name: who, contactId: contact ?? "" } : undefined),
        label: (word: string, next: RequirementState) => move(item, { id: columnId(next, word), state: next, word }, "menu"),
        ask: () => { close?.(); open(true); }, back: () => { close?.(); open(false); } } });
  };
  open(false);
}

/** Alt+←/→: the neighbour column (a word's too); past the last, „netýká se“ under the board, and back from it. */
function step(item: PageRequirement, by: -1 | 1) {
  const target = stepColumn([...columns.value, fold], item, by);
  if (!target) return;
  move(item, target, "keys");
  // Gone to a column not shown: the keys stay with its tab.
  void nextTick(() => setTimeout(() => (cardOf(item.id) ? focusCard(item.id) : tabOf(target.id)?.focus()), 0));
}
/** ↑↓ in a column, ←→ to the nearest card of the next column with any. */
function walk(id: string, direction: "up" | "down" | "left" | "right") {
  const card = cardOf(id), cell = card?.closest<HTMLElement>("[data-kb-cell]");
  if (!card || !cell) return;
  const inCell = [...cell.querySelectorAll<HTMLElement>("[data-kb-key]")], at = inCell.indexOf(card);
  let target: HTMLElement | undefined;
  if (direction === "up" || direction === "down") target = inCell[at + (direction === "up" ? -1 : 1)];
  else {
    const cells = [...cell.parentElement!.querySelectorAll<HTMLElement>(":scope > [data-kb-cell]")].filter(each => each.offsetParent), by = direction === "left" ? -1 : 1;
    for (let index = cells.indexOf(cell) + by; index >= 0 && index < cells.length && !target; index += by) {
      const others = cells[index]!.querySelectorAll<HTMLElement>("[data-kb-key]");
      target = others[Math.min(at, others.length - 1)];
    }
  }
  target?.querySelector<HTMLElement>("[data-kb-title]")?.focus();
}

// ——— The drag: a card goes to another column of its own lane (moving between lanes would move the heading). ———
const dragging = ref<{ id: string; lane: string }>();
const over = ref("");
const dimmed = ref("");
const DRAG_TYPE = "application/x-atlas-kanban";
function dragStart(item: PageRequirement, lane: string, event: DragEvent) {
  if (!event.dataTransfer) return;
  // Its own type only: the page around (the editor) takes no text from it.
  event.dataTransfer.setData(DRAG_TYPE, item.id);
  event.dataTransfer.effectAllowed = "move";
  // The card's own image is taken first, then the original dims.
  requestAnimationFrame(() => { if (dragging.value?.id === item.id) dimmed.value = item.id; });
  dragging.value = { id: item.id, lane };
}
function dragEnd() { dimmed.value = ""; dragging.value = undefined; over.value = ""; presence.send(null); }
function dragOver(lane: string, target: string, event: DragEvent) {
  if (!dragging.value || (dragging.value.lane !== lane && lane !== "fold")) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  over.value = cellId(lane, target);
}
function drop(target: KanbanColumn) {
  const item = props.items.find(each => each.id === dragging.value?.id);
  dragEnd();
  // Back into its own column (a word's card into its state's, where it stands as a chip) is no move.
  if (item && placed(item) !== target.id) move(item, target, "drag");
}
/** The lane a card belongs to: a card of the folded „netýká se“ goes back only into its own lane. */
const laneOf = computed(() => new Map(kanbanLanes(props.items, view.value.group, props.entries).flatMap(lane => lane.items.map(item => [item.id, lane.key] as const))));

// ——— Quick add: Enter writes the heading and keeps the field for the next; Esc, or leaving it empty, closes it. ———
const adding = ref("");
const title = ref("");
function startAdd(lane: string, target: string) {
  adding.value = cellId(lane, target); title.value = "";
  void nextTick(() => root.value?.querySelector<HTMLInputElement>("[data-kb-add-input]")?.focus());
}
function add(lane: KanbanLane, target: KanbanColumn) {
  const last = props.items.filter(item => lane.items.includes(item)).at(-1);
  if (!title.value.trim()) { adding.value = ""; return; }
  // Into „Čeká na vstup“ too without a question (owner's decision 6); grouped by party, the lane's party.
  // Refused (offline): the title stays for the next Enter.
  if (last && host?.add(last.id, title.value, target.state, view.value.group === "party" ? lane.label : undefined)) title.value = "";
}

// ——— A card opens its requirement: one who may change the page gets that piece of the page itself (5.3: the section as at M, the page
// dimmed around it, requirements.css; Esc or leaving it returns to the board); a reader its preview in the dock. ———
const panel = useWorkspacePanel();
function previewOf(id: string) {
  const item = props.items.find(each => each.id === id);
  return item && { item, today, section: sections.value.get(id) ?? "", blocker: blockers.value.get(id) ?? noBlocker, awaited: awaited.value.get(id) ?? none,
    waitedBy: waitedBy.value.get(id) ?? none, notes: host?.notes(id) ?? [], render: host?.title };
}
function open(item: PageRequirement) {
  if (host?.editable()) {
    if (panel.content.value === KanbanDock) panel.hide();
    foldAll([headingKey(item.id, props.pageId)], false);
    props.show(item);
    // The caret's own scroll (the editor's, a frame later: deferredScroll.ts) stops as soon as the heading's end reaches the window's edge:
    // after it, the opened requirement comes to the top. Earlier, the editor's scroll cut this one short.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const heading = root.value?.closest(".ProseMirror")?.querySelector<HTMLElement>(`[data-heading-id="${CSS.escape(item.id)}"]`);
      if (heading) scrollMarkdownIntoView(heading);
    }));
    return;
  }
  panel.show({ label: tk.dock, content: KanbanDock, props: { read: () => previewOf(item.id), show: () => showInPage(item.id) } });
}
/** „Ukázat ve stránce (M)“: the level M, then the heading. */
function showInPage(id: string) {
  setOverviewLevel("requirements", props.pageId, "m");
  setTimeout(() => { const item = props.items.find(each => each.id === id); if (item) props.show(item); }, motionMs(document.documentElement, "--atlas-motion-base"));
}

// ——— Others: their pointers as on a board, this reader's told to them. ———
const presence = useKanbanPresence(root, host?.awareness);
const presenceView = { x: 0, y: 0, zoom: 1 };
function pointed(event: PointerEvent | DragEvent) {
  if (!root.value || ("pointerType" in event && event.pointerType === "touch")) return;
  presence.send(pointerOver(root.value, event.target, event.clientX, event.clientY, dragging.value?.id) ?? null);
}

// ——— Motion: what changed travels (FLIP over data-kb-key), what is new rises in, someone else's bulk change is a stack. ———
/** The cards a stack carries: their new places are kept, not drawn; their copies fly. */
const held = ref<ReadonlySet<string>>(new Set());
const FLIP = "kb-flip";
let before: Map<string, DOMRect> | undefined, tints: Map<string, Tint> | undefined;
interface Tint { backgroundColor: string; borderColor: string; color: string }
const tintOf = (element: HTMLElement): Tint => { const style = getComputedStyle(element); return { backgroundColor: style.backgroundColor, borderColor: style.borderTopColor, color: style.color }; };
/** One column shown: copies of the cards that leave it for a column not shown, made before the change takes them away. */
let leaving: { id: string; flyer: Flyer }[] = [];
watch([() => props.items, () => view.value.group, () => view.value.sort, narrow, () => columns.value.map(each => each.id).join(), column], ([items], [previous]) => {
  if (!root.value || !layer.value || !measured) return;
  const change = items !== previous ? host?.lastChange() : undefined, moved = items !== previous ? movedCards(previous, items) : [];
  // Someone else's bulk change (one update, several cards): the stack.
  const stacked = !!change?.remote && moved.length > 1;
  if (stacked) void stack(moved.map(each => each.id), change.client);
  before ??= new Map(cards().map(element => [element.dataset.kbKey!, element.getBoundingClientRect()] as const));
  tints ??= new Map(cards().map(element => [element.dataset.kbKey!, tintOf(element)] as const));
  if (narrow.value && !stacked) leaving = [...leaving, ...moved.flatMap(each => {
    const was = previous.find(item => item.id === each.id), now = items.find(item => item.id === each.id);
    const card = was && now && placed(was) === column.value && placed(now) !== column.value ? cardOf(each.id) : undefined;
    return card ? [{ id: each.id, flyer: flyerOf(card, layer.value!) }] : [];
  })];
  void nextTick(play);
}, { flush: "pre" });
function play() {
  const was = before, colours = tints, board = root.value, gone = leaving;
  before = undefined; tints = undefined; leaving = [];
  if (!was || !board) return;
  const reduced = prefersReducedMotion(board), entering: HTMLElement[] = [];
  for (const element of cards()) {
    const id = element.dataset.kbKey!;
    if (held.value.has(id)) continue;
    element.getAnimations().forEach(animation => { if (animation.id === FLIP) animation.cancel(); });
    const old = was.get(id), rect = element.getBoundingClientRect();
    if (!old) { entering.push(element); continue; }
    const dx = old.left - rect.left, dy = old.top - rect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    const timing = travelTiming(element, Math.hypot(dx, dy));
    // Reduced motion: no travel, the card fades in at its new place.
    const animation = reduced ? animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }]) : animateAtlas(element, [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], timing);
    if (animation) animation.id = FLIP;
    recolour(element, colours?.get(id), reduced ? { duration: motionMs(element, "--atlas-motion-slow") } : timing);
  }
  riseIn(entering, { ms: RISE_IN_ROWS.ms, stagger: RISE_IN_ROWS.stagger, cap: RISE_IN_ROWS.cap });
  for (const { id, flyer } of gone) {
    const item = props.items.find(each => each.id === id), target = item && placed(item), tab = target ? tabOf(target)?.getBoundingClientRect() : undefined;
    const to = tab ? offsetToMiddle(flyer, layer.value!, tab) : { x: 0, y: -24 };
    void flyTo(flyer, to.x, to.y, travelTiming(flyer.element, Math.hypot(to.x, to.y), true), { scale: ".35", opacity: 0 }).then(() => flyer.element.remove());
    if (target) bump(target);
  }
  presence.draw();
}
/** A card whose state changed takes its new colours on the way; its background icon turns in after it (not under reduced motion). */
function recolour(element: HTMLElement, old: Tint | undefined, timing: { duration: number; easing?: string }) {
  const now = old && tintOf(element);
  if (!old || !now || (old.backgroundColor === now.backgroundColor && old.color === now.color)) return;
  const card = animateAtlas(element, [{ backgroundColor: old.backgroundColor, borderColor: old.borderColor, color: old.color }, { backgroundColor: now.backgroundColor, borderColor: now.borderColor, color: now.color }], timing);
  if (card) card.id = FLIP;
  const mark = element.querySelector<HTMLElement>(".kb-mark");
  if (mark && !prefersReducedMotion(element)) animateAtlas(mark, [{ rotate: "-70deg", scale: .4, opacity: 0 }, { rotate: "-14deg", scale: 1, opacity: getComputedStyle(mark).opacity }],
    { duration: motionMs(mark, "--atlas-motion-pop"), delay: timing.duration * .6, fill: "backwards" });
}
/** A column's tab that just got a card: its count pops and stays marked a moment. */
const bumps = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
function bump(id: string) {
  const tab = tabOf(id);
  if (!tab) return;
  tab.classList.add("is-bumped");
  animateAtlas(tab.querySelector(".option-pill-badge"), [{ scale: 1 }, { scale: 1.35, offset: 0.4 }, { scale: 1 }], { duration: motionMs(tab, "--atlas-motion-pop") });
  clearTimeout(bumps.get(tab));
  bumps.set(tab, setTimeout(() => tab.classList.remove("is-bumped"), literalMs(tab, FEEDBACK_HOLD_MS)));
}

/**
 * Someone else's bulk change (an agent's projector_update_requirements is one update): its cards gather into a cascade with their count,
 * the writer's pointer on it (an agent's in the AI look), the stack travels to where they went and deals them out: up to eight one by
 * one, from nine on a group per column (dealUnits). A card whose column is not shown is dealt into its tab. Reduced motion: the copies
 * fade, the cards fade in at their places, the count shows a moment. The change has landed already; only its picture travels.
 */
let run = 0, clearStack = () => {};
const later = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function stack(ids: readonly string[], client?: number) {
  clearStack();
  const board = root.value!, fly = layer.value!, token = ++run, reduced = prefersReducedMotion(board);
  const slow = motionMs(board, "--atlas-motion-slow"), stagger = literalMs(board, RISE_IN_ROWS.stagger), hold = literalMs(board, FEEDBACK_HOLD_MS);
  const flyers = ids.flatMap(id => { const card = cardOf(id); return card ? [{ id, flyer: flyerOf(card, fly) }] : []; });
  held.value = new Set(ids);
  const user = client === undefined ? undefined : host?.awareness?.getStates().get(client)?.user as { id?: string; name?: string; color?: string } | undefined;
  const ride = (spot: Spot) => presence.own(user?.name ? [{ userId: user.id ?? `client:${client}`, displayName: user.name, color: user.color ?? "", dragging: [], cursor: { x: spot.left + 22, y: spot.top + 22 } }] : []);
  const count = document.createElement("div");
  count.className = "kb-stack-count";
  if (user?.id && isAgentUser(user.id)) count.dataset.ai = "";
  fly.append(count);
  let left = ids.length;
  const say = () => { count.textContent = tk.cards(left); };
  say();
  const centre = (spots: Spot[]) => spots.length ? { left: spots.reduce((sum, spot) => sum + spot.left, 0) / spots.length, top: spots.reduce((sum, spot) => sum + spot.top, 0) / spots.length } : { left: 40, top: 40 };
  const width = flyers[0]?.flyer.from.width ?? 200, spread = 10;
  const clamp = (spot: Spot) => ({ left: Math.max(0, Math.min(spot.left, fly.clientWidth - width - spread * flyers.length)), top: Math.max(spot.top, 48) });
  const slot = (spot: Spot, index: number) => ({ left: spot.left + index * spread, top: spot.top + index * 8 });
  const placeCount = (spot: Spot) => Object.assign(count.style, { left: `${spot.left}px`, top: `${spot.top - 40}px` });
  const source = clamp(centre(flyers.map(({ flyer }) => flyer.from)));
  clearStack = () => { count.remove(); flyers.forEach(({ flyer }) => flyer.element.remove()); held.value = new Set(); presence.own([]); };
  const done = () => { if (token === run) clearStack(); };
  await nextTick();
  if (token !== run) return;
  if (reduced) {
    placeCount(source); ride(source);
    animateAtlas(count, [{ opacity: 0 }, { opacity: 1 }]);
    await Promise.all(flyers.map(({ flyer }) => flyTo(flyer, 0, 0, { duration: slow }, { opacity: 0 }).then(() => flyer.element.remove())));
    held.value = new Set();
    await nextTick();
    // Reduced motion: every card fades in at once (no stagger).
    ids.forEach(id => { const card = cardOf(id); if (card) animateAtlas(card, [{ opacity: 0 }, { opacity: 1 }]); else { const item = props.items.find(each => each.id === id); if (item) bump(placed(item)); } });
    await later(hold);
    await animateAtlas(count, [{ opacity: 1 }, { opacity: 0 }], { fill: "forwards" })?.finished.catch(() => undefined);
    done();
    return;
  }
  // Gather: a cascade (each a little lower and to the right, the last on top), the writer's pointer on it.
  flyers.forEach(({ flyer }, index) => { flyer.element.style.zIndex = String(index + 1); flyer.element.classList.add("is-stacked"); });
  placeCount(source); ride(slot(source, flyers.length - 1));
  animateAtlas(count, [{ opacity: 0, scale: .8 }, { opacity: 1, scale: 1 }], { duration: slow });
  await Promise.all(flyers.map(({ flyer }, index) => { const to = offsetTo(flyer, slot(source, index)); return flyTo(flyer, to.x, to.y, { ...travelTiming(flyer.element, Math.hypot(to.x, to.y)), delay: Math.min(index, RISE_IN_ROWS.cap - 1) * stagger }); }));
  await later(slow);
  if (token !== run) return;
  // Travel to where the cards are now (their places, or their columns' tabs).
  const targetOf = (id: string) => { const item = props.items.find(each => each.id === id), rect = cardOf(id)?.getBoundingClientRect() ?? (item ? tabOf(placed(item))?.getBoundingClientRect() : undefined); return rect && spotIn(fly, rect); };
  const destination = clamp(centre(ids.flatMap(id => { const spot = targetOf(id); return spot ? [{ left: spot.left, top: spot.top - 24 }] : []; })));
  const journey = slow * 2, easing = travelTiming(board, 0).easing;
  ride(slot(destination, flyers.length - 1));
  animateAtlas(count, [{ translate: "0 0" }, { translate: `${destination.left - source.left}px ${destination.top - source.top}px` }], { duration: journey, easing, fill: "forwards" });
  await Promise.all(flyers.map(({ flyer }, index) => { const to = offsetTo(flyer, slot(destination, index)); return flyTo(flyer, to.x, to.y, { duration: journey, easing }); }));
  if (token !== run) return;
  // Deal from the top of the stack, the count going down; each target measured when its card is dealt (a move meanwhile is followed).
  const dealt = [...flyers].reverse();
  const units = dealUnits(dealt, ({ id }) => cardOf(id)?.closest("[data-kb-cell]") ?? id);
  const land = ({ id, flyer }: (typeof dealt)[number]) => {
    const card = cardOf(id), rect = card?.getBoundingClientRect(), item = props.items.find(each => each.id === id);
    const tab = rect || !item ? undefined : tabOf(placed(item))?.getBoundingClientRect();
    const to = rect ? offsetTo(flyer, spotIn(fly, rect)) : tab ? offsetToMiddle(flyer, fly, tab) : offsetTo(flyer, flyer.from);
    const old = tintOf(flyer.element);
    if (rect) ride(spotIn(fly, rect));
    return flyTo(flyer, to.x, to.y, travelTiming(flyer.element, Math.hypot(to.x - flyer.x, to.y - flyer.y)), tab ? { scale: ".35", opacity: 0 } : {}).then(() => {
      if (token !== run) return;
      flyer.element.remove();
      held.value = new Set([...held.value].filter(key => key !== id));
      if (card) void nextTick(() => { const now = cardOf(id); if (now) recolour(now, old, { duration: motionMs(now, "--atlas-motion-slow") }); });
      if (tab && item) bump(placed(item));
      if (--left) say();
    });
  };
  await Promise.all(units.map((unit, index) => later(index * stagger).then(() => token === run ? Promise.all(unit.map(land)) : undefined)));
  if (token !== run) return;
  await animateAtlas(count, [{ opacity: 1 }, { opacity: 0 }], { fill: "forwards" })?.finished.catch(() => undefined);
  await later(hold / 2);
  done();
}
// Leaving the board ends a stack: its copies go, every step still awaited returns at its token check.
onBeforeUnmount(() => { run++; layer.value?.replaceChildren(); observer?.disconnect(); if (panel.content.value === KanbanDock) panel.hide(); });
</script>

<template>
    <div ref="root" class="kb atlas-requirement-summary-view" data-kanban :data-grouping="view.group || undefined" :data-dragging="dragging ? '' : undefined"
      :data-narrow="narrow || undefined" :style="{ '--kb-cols': columns.length }" @pointermove="pointed" @dragover="pointed" @pointerleave="presence.send(null)">
      <!-- One column at a time when the room is short (CSS shows it then): the columns with their counts, the shown one chosen. -->
      <OptionPills :model-value="column" class="kb-switch settings-ui" segmented hide-label :label="tk.switcher" :options="switcher" @update:model-value="setColumn" />
      <Transition name="kb-fade" mode="out-in">
        <p v-if="narrow && shownColumn" :key="shownColumn.id" class="kb-shown" aria-hidden="true">
          <AtlasIcon :name="shownColumn.word ? 'pencil' : stateIcons[shownColumn.state]" :size="14" />{{ columnLabel(shownColumn) }}
          <span v-if="shownColumn.word" class="kb-count">· {{ t.card.countsAs(requirementStateLabel(shownColumn.state)) }}</span>
        </p>
      </Transition>
      <section v-for="(lane, laneIndex) in lanes" :key="lane.key" class="kb-lane" :aria-label="view.group ? laneLabel(lane) : tk.board">
        <!-- Labels, not headings of the page: the page's outline lists the document's headings only. -->
        <div v-if="view.group" class="kb-lane-title">
          <span class="kb-lane-name" :title="laneLabel(lane)">{{ laneLabel(lane) }}</span>
          <span class="kb-count kb-tick"><Transition name="kb-tick"><span :key="lane.items.length">{{ lane.items.length }}</span></Transition></span>
        </div>
        <div class="kb-columns">
          <div v-for="col in columns" :key="col.id" class="kb-col" :data-kb-cell="cellId(lane.key, col.id)" :data-tone="col.state" :data-word="col.word || undefined"
            :data-shown="col.id === column || undefined" :data-target="dragging?.lane === lane.key || undefined" :data-over="over === cellId(lane.key, col.id) || undefined"
            @dragover="dragOver(lane.key, col.id, $event)" @dragleave="over === cellId(lane.key, col.id) && (over = '')" @drop.prevent="drop(col)">
            <div class="kb-col-title" :class="{ 'is-quiet': view.group && laneIndex > 0 }" :title="col.word ? tk.custom(requirementStateLabel(col.state)) : undefined">
              <AtlasIcon :name="col.word ? 'pencil' : stateIcons[col.state]" :size="13" /><span class="kb-col-name" :title="columnLabel(col)">{{ columnLabel(col) }}</span>
              <span class="kb-count kb-tick"><Transition name="kb-tick"><span :key="inColumn(lane.items, col).length">{{ inColumn(lane.items, col).length }}</span></Transition></span>
            </div>
            <KanbanCard v-for="item in inColumn(lane.items, col)" :key="item.id" :item="item" :editable="editable" :movable="editable && !narrow" :today="today"
              :section="sectionOf(item)" :word="wordOf(item)" :blocker="blockers.get(item.id) ?? noBlocker" :awaited="awaited.get(item.id) ?? none"
              :render="host?.title"
              :class="{ 'is-dragging': dimmed === item.id, 'is-held': held.has(item.id) }"
              @open="open(item)" @menu="chip => menu(item, chip)" @step="direction => walk(item.id, direction)" @move="by => step(item, by)"
              @dragstart="dragStart(item, lane.key, $event)" @dragend="dragEnd" />
            <Transition name="kb-fade"><p v-if="dragging && dragging.lane === lane.key && !inColumn(lane.items, col).length" class="kb-drop-hint">{{ tk.dropHere }}</p></Transition>
            <!-- Not into Blokováno (it asks why), a word's column or Hotovo (the state menu dates what is done). -->
            <template v-if="col.state !== 'blocked' && col.state !== 'done' && !col.word">
              <form v-if="adding === cellId(lane.key, col.id)" class="kb-add-form" @submit.prevent="add(lane, col)">
                <input v-model="title" class="md-input" data-kb-add-input :aria-label="tk.addLabel(columnLabel(col))" :placeholder="tk.addPlaceholder"
                  maxlength="200" @keydown.esc.prevent.stop="adding = ''" @blur="!title.trim() && (adding = '')" />
                <!-- The page stopped taking writes (offline) with a title typed: the field waits with it. -->
                <p v-if="!editable" class="kb-add-paused" role="status">{{ tk.addPaused }}</p>
              </form>
              <button v-else-if="editable" type="button" class="kb-add" data-kb-add @click="startAdd(lane.key, col.id)"><AtlasIcon name="plus" :size="14" />{{ tk.add }}</button>
            </template>
          </div>
        </div>
      </section>

      <!-- Folded under the board: „netýká se“ (a drop there takes a card out of the flow; Alt+→ past the last column too). -->
      <Transition name="kb-fade">
      <section v-if="folded.length || dragging" class="kb-fold" :data-kb-cell="cellId('fold', fold.id)" data-tone="not_applicable" :data-over="over === cellId('fold', fold.id) || undefined"
        @dragover="dragOver('fold', fold.id, $event)" @drop.prevent="drop(fold)">
        <button type="button" class="kb-fold-toggle" :aria-expanded="unfolded" @click="unfolded = !unfolded">
          <AtlasIcon name="chevron-down" :size="14" /><AtlasIcon :name="stateIcons.not_applicable" :size="13" />{{ label("not_applicable") }} <span class="kb-count">{{ folded.length }}</span>
        </button>
        <InlineReveal :open="unfolded">
          <div class="kb-fold-cards" :data-kb-cell="cellId('fold', 'cards')">
            <KanbanCard v-for="item in folded" :key="item.id" :item="item" :editable="editable" :movable="editable && !narrow" :today="today" :section="sections.get(item.id) ?? ''"
              :word="item.attrs.stateLabel.trim()" :blocker="noBlocker" :awaited="none" :render="host?.title"
              @open="open(item)" @menu="chip => menu(item, chip)" @step="direction => walk(item.id, direction)" @move="by => step(item, by)"
              @dragstart="dragStart(item, laneOf.get(item.id) ?? '', $event)" @dragend="dragEnd" />
          </div>
        </InlineReveal>
      </section>
      </Transition>
      <p class="kb-said" aria-live="polite" data-kb-said>{{ said }}</p>
      <!-- Copies of cards on their way (a stack, a card leaving for a column not shown), then the others' pointers. -->
      <div ref="layer" class="kb-fly" aria-hidden="true" />
      <BoardPresence class="kb-presence" :remote="presence.remote.value" :viewport="presenceView" />
    </div>
</template>

<style scoped>
.kb { container: kb / inline-size; position: relative; display: grid; gap: 14px; min-width: 0; }
.kb-fly { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
/* The live region: read out, never shown. */
.kb-said { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.kb-presence { z-index: 3; }
.kb-fly :deep(.is-stacked) { box-shadow: var(--refresh-card-shadow-hover, 0 6px 18px rgb(0 0 0 / .14)); }
/* The stack's count: large, riding on the stack; an agent's in the AI look of its pointer. */
.kb-fly :deep(.kb-stack-count) {
  position: absolute; z-index: 40; padding: 4px 14px; border-radius: 999px; font-size: 1.25rem; font-weight: 750; line-height: 1.4; white-space: nowrap;
  color: var(--on-accent); background: var(--accent); box-shadow: 0 6px 18px rgb(0 0 0 / .2); font-variant-numeric: tabular-nums;
}
.kb-fly :deep(.kb-stack-count[data-ai]) { color: var(--rq-solid-ink); background: var(--ai-gradient, var(--accent)); }
.kb-switch { display: none; }
/* What appears or goes on the board without travelling (the shown column's name, the drop hint, „netýká se“): a fade. */
.kb-fade-enter-active { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out) both; }
.kb-fade-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-in) both; }
.kb-lane { display: grid; gap: 6px; min-width: 0; }
/* A rolling number: the old one leaves upwards, the new one comes from below (the rise token, so reduced motion only fades). */
.kb-tick { display: inline-grid; overflow: hidden; vertical-align: bottom; }
.kb-tick > * { grid-area: 1 / 1; }
.kb-tick-enter-active, .kb-tick-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), translate var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-tick-enter-from { opacity: 0; translate: 0 calc(var(--atlas-rise) * 1.25); }
.kb-tick-leave-to { opacity: 0; translate: 0 calc(var(--atlas-rise) * -1.25); }
.kb-lane-title { display: flex; align-items: baseline; gap: 6px; min-width: 0; margin: 0; font-size: 1rem; font-weight: 650; color: var(--text); }
.kb-lane-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-count { color: var(--text-dim, var(--muted)); font-weight: 500; font-variant-numeric: tabular-nums; }
/* All columns side by side, equally tall in a lane (the grid row stretches), or one when the room is short: never a wrap, never a sideways scroll. */
.kb-columns { display: grid; grid-template-columns: repeat(var(--kb-cols, 5), minmax(0, 1fr)); gap: 12px 16px; align-items: stretch; }
.kb-col {
  position: relative; display: grid; gap: 6px; align-content: start; min-width: 0; min-height: 7rem; padding: 6px 6px 4px; border-radius: 12px;
  outline: 1.5px dashed transparent; outline-offset: -5px;
  border: 1px solid color-mix(in srgb, var(--tone) 32%, var(--line)); background: color-mix(in srgb, var(--tone) 4%, transparent);
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out),
    outline-color var(--atlas-motion-base) var(--atlas-ease-out);
}
.kb[data-grouping] .kb-col { min-height: 4rem; }
.kb-col[data-tone="planned"] { border-color: var(--line); background: color-mix(in srgb, var(--text) 2.5%, transparent); }
/* While a card is carried: every column of its lane says it takes it, the one under the pointer lights up. */
.kb-col[data-target] { outline-color: color-mix(in srgb, var(--tone) 40%, transparent); }
.kb-col[data-tone="planned"][data-target] { outline-color: color-mix(in srgb, var(--text) 22%, transparent); }
.kb-col[data-over] { border-color: color-mix(in srgb, var(--tone) 70%, var(--line)); background: color-mix(in srgb, var(--tone) 11%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tone) 18%, transparent); }
/* A word of „Vlastní…“: its state's tone, a dashed edge. */
.kb-col[data-word] { border-style: dashed; }
.kb-col-title { display: flex; align-items: center; gap: 6px; margin: 0; padding: 2px 4px; font-size: 13px; font-weight: 650; color: var(--text); }
.kb-col-title :deep(svg) { flex: none; color: var(--tone); }
.kb-col[data-tone="planned"] .kb-col-title :deep(svg) { color: var(--text-dim, var(--muted)); }
.kb-col-title.is-quiet { font-weight: 500; color: var(--text-dim, var(--muted)); }
.kb-col-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-drop-hint { display: grid; place-items: center; min-height: 3rem; margin: 0; border: 1px dashed color-mix(in srgb, var(--tone) 45%, var(--line)); border-radius: 10px;
  color: var(--text-dim, var(--muted)); font-size: 12.5px; }
.kb-add { display: inline-flex; align-items: center; gap: 6px; justify-self: start; min-height: 28px; padding: 0 8px; border: 0; border-radius: 7px; background: transparent;
  color: var(--text-dim, var(--muted)); font: inherit; font-size: 13px; cursor: pointer;
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) {
  .kb-add:hover, .kb-fold-toggle:hover { background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text); }
}
.kb-add:focus-visible, .kb-fold-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.kb-add:active, .kb-fold-toggle:active { scale: var(--atlas-press); }
.kb[data-dragging] .kb-add { visibility: hidden; }
.kb-add-form { animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-add-form .md-input { box-sizing: border-box; width: 100%; min-height: 34px; padding: 0 10px; font: inherit; font-size: 13.5px; border: 1px solid var(--input-line, var(--line));
  border-radius: 8px; background: var(--surface, var(--bg)); color: var(--text); }
.kb-add-paused { margin: 4px 0 0; color: var(--text-dim, var(--muted)); font-size: 12.5px; animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-add-form .md-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.kb-fold { display: grid; padding-top: 10px; border-top: 1px solid var(--line); }
.kb-fold[data-over] { background: color-mix(in srgb, var(--text) 4%, transparent); }
.kb-fold-toggle { display: inline-flex; align-items: center; justify-self: start; gap: 6px; min-height: 28px; padding: 0 8px 0 4px; border: 0; border-radius: 7px; background: transparent;
  color: var(--text-dim, var(--muted)); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-fold-toggle > :first-child { transition: rotate var(--atlas-motion-base) var(--atlas-ease-out); rotate: -90deg; }
.kb-fold-toggle[aria-expanded="true"] > :first-child { rotate: 0deg; }
.kb-fold-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: 8px; padding-top: 8px; }
/* Short of room for the five states (`narrow`): the switcher and the chosen column, in every lane. */
.kb[data-narrow] .kb-switch { display: grid; position: sticky; top: var(--atlas-workspace-bar-height, var(--atlas-topbar-height, 52px)); z-index: 2; padding-block: 2px; background: var(--paper, var(--surface)); }
.kb[data-narrow] .kb-switch :deep(.option-pills-group) { width: 100%; }
.kb[data-narrow] .kb-switch :deep(.option-pill) { flex: 1 1 0; justify-content: center; min-width: 0; }
.kb[data-narrow] .kb-switch :deep(.option-pill > span:not(.option-pill-badge)) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb[data-narrow] .kb-columns { grid-template-columns: minmax(0, 1fr); }
.kb[data-narrow] .kb-col:not([data-shown]) { display: none; }
.kb[data-narrow] .kb-col-title { display: none; }
.kb[data-narrow] .kb-col { min-height: 3rem; }
.kb-shown { display: flex; align-items: center; gap: 6px; margin: -8px 0 0; font-size: 13px; font-weight: 650; color: var(--text); }
/* Too narrow for all the names: icons and counts; the name stays for a screen reader and shows under the switcher. */
@container kb (max-width: 760px) {
  .kb-switch :deep(.option-pill > span:not(.option-pill-badge)) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .kb-switch :deep(.option-pill) { gap: 4px; padding-inline: 6px; }
}
.kb-switch :deep(.option-pill-badge) { transition: background-color var(--atlas-motion-base) var(--atlas-ease-out), color var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-switch :deep(.option-pill[data-state="checked"] .option-pill-badge) { background: var(--hover); color: var(--text); }
.kb-switch :deep(.option-pill.is-bumped .option-pill-badge) { background: var(--accent); color: var(--on-accent); }
@media (pointer: coarse) { .kb-add, .kb-fold-toggle { min-height: 40px; } }
</style>
