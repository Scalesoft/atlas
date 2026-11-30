<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import "@atlas/markdown/styles/base.css";
import "../../../../projector/requirements.css";
import "../../../../projector/requirementHeading.css";
import AtlasIcon from "../../../AtlasIcon.vue";
import FilterMenu from "../../../settings/FilterMenu.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import EmptyState from "../../../settings/EmptyState.vue";
import OverviewLevelSlider from "../../../../overview/OverviewLevelSlider.vue";
import { overviewLevel, registerOverviewKind, setOverviewLevel } from "../../../../overview/overviewKinds";
import { animateAtlas, FEEDBACK_HOLD_MS, literalMs, motionMs, prefersReducedMotion, RISE_IN_ROWS, riseIn, scrollBehavior, travelTiming } from "../../../../motion/aiMotion";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import BoardPresence from "../../../boards/canvas/BoardPresence.vue";
import ChannelBadge from "../../../ChannelBadge.vue";
import CollaboratorAvatars from "../../../CollaboratorAvatars.vue";
import AiGlyph from "../../../ai/AiGlyph.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import type { DraggedItem, RemoteDrag } from "../../../../boards/boardSession";
import type { CollaborationPeer } from "../../../../collaborationPresence";
import { userColor } from "../../../../live/collaboratorColors";
import ProtoRequirementRow from "../projector53/ProtoRequirementRow.vue";
import RequirementKanban from "./RequirementKanban.vue";
import {
  agentMoves, applyMoves, bigAgentMoves, capital, palettes, type Palette, cardsWord, columnStates, DEAL_ONE_BY_ONE, personMove, progressOf, sampleBoard, sceneAgent, scenePerson, sections, type Author, type Grouping, type KanbanRequirement, type Move,
} from "./data";
import { flyerOf, flyTo, offsetTo, offsetToMiddle, spotIn, type Spot } from "./fly";
import "../../../settings/settings.css";

/**
 * Prototype 5.3: Kanban as a fourth step of the requirements' Detail (NONE · S · M · K), the same slider in the same place, kept as the
 * level is (overviewKinds.ts, per page in this browser). The requirements stay headings of the document; the Kanban is a view of them.
 * Switching moves every requirement from its row to its card (FLIP over the motion tokens, a fade under reduced motion), a change of
 * state moves the card to its column the same way. A card opens in the page's dock (WorkspaceSidePanel) as the heading it is.
 * Development only: local sample data, nothing is saved.
 */
const kind = "proto-requirements-kanban", scope = "proto-kanban-page";
const levels = [
  { id: "none", label: "NONE · bez požadavků", short: "Bez" },
  { id: "s", label: "S · jen nadpisy" },
  { id: "m", label: "M · s poznámkami" },
  { id: "kanban", label: "K · kanban", short: "K" },
];
// The slider reads its levels from the kind; the prototype's kind is the product's requirements with one step more.
registerOverviewKind({ kind, label: "Požadavky (prototyp)", collect: () => [], card: {}, readCard: {}, levels, defaultLevel: "m" });
const level = overviewLevel(kind, scope);

const today = "2026-11-30";
const items = ref<KanbanRequirement[]>(sampleBoard());
const editable = ref(true);
// By the page's sections by default (owner's decision 2026-11-30): a lane per module of the deployment.
const grouping = ref<Grouping>("section");
const groupings = [
  { value: "section", label: "Podle sekcí", icon: "layers" },
  { value: "party", label: "Podle strany", icon: "users" },
  { value: "", label: "Bez seskupení", icon: "columns-3" },
];
// How strongly the cards wear their states, to compare (Barvy).
const palette = ref<Palette>("barevna");
const progress = computed(() => progressOf(items.value));
const docSections = computed(() => sections.map(name => ({ name, items: items.value.filter(item => item.section === name) })).filter(section => section.items.length));

// The page's dock: a card opens its requirement there; the switch opens and closes it to try the room it takes.
const dockOpen = ref(false);
const selected = ref("");
const selectedItem = computed(() => items.value.find(item => item.key === selected.value));
const dockTab = ref("requirement");
const dockTabs = [{ id: "requirement", label: "Požadavek", icon: "list-checks" }, { id: "activity", label: "Aktivita", icon: "activity" }];
function openCard(key: string) { selected.value = key; dockOpen.value = true; dockTab.value = "requirement"; }
function showInDocument(key: string) {
  setOverviewLevel(kind, scope, "m");
  void nextTick(() => setTimeout(() => document.getElementById(`proto-rq-${key}`)?.scrollIntoView({ block: "center", behavior: scrollBehavior(stage.value) }), 50));
}

// The gallery has no app shell to set the theme on <html> (App.vue does): the prototype sets it itself and gives it back on leaving.
const html = document.documentElement, modeBefore = html.dataset.mode;
const dark = ref(modeBefore === "dark");
watch(dark, value => { html.dataset.mode = value ? "dark" : "light"; });
onBeforeUnmount(() => { if (modeBefore === undefined) delete html.dataset.mode; else html.dataset.mode = modeBefore; });

/**
 * The rearrangement: every requirement (`data-kb-key`, a row or a card) is measured before the change and travels from there to its new
 * place (translate only: a row and a card differ too much in size to scale text between them; a big change of size fades a little). What
 * is new rises in with the list stagger, the columns and section titles fade in. A running travel is measured where it is, so a quick
 * second change goes on from there. Reduced motion: a fade.
 */
const stage = ref<HTMLElement>();
let before: Map<string, DOMRect> | undefined;
/** The colours of each card before the change (its state's tint, border, title): a card that changes state recolours as it travels. */
let tints: Map<string, Tint> | undefined;
interface Tint { backgroundColor: string; borderColor: string; color: string }
const tintOf = (element: HTMLElement): Tint => {
  const card = getComputedStyle(element), title = element.querySelector<HTMLElement>(".kb-title");
  return { backgroundColor: card.backgroundColor, borderColor: card.borderTopColor, color: title ? getComputedStyle(title).color : card.color };
};
let framesChanged = false;
/** The travels of this view (other animations of a card, a glow, are not touched). */
const FLIP = "kb-flip";
/** Where each card travelled in the last change and how long (the scene's pointers follow them). */
const moves = new Map<string, { from: DOMRect; to: DOMRect; duration: number }>();
watch([level, items, grouping], ([next], [previous]) => {
  if (next !== "kanban" && previous !== "kanban") return;
  if (!stage.value) return;
  framesChanged ||= next !== previous;
  // A hidden copy (the column of a folded „hotovo“) has no box: only what is shown is measured.
  before ??= new Map([...stage.value.querySelectorAll<HTMLElement>("[data-kb-key]")].map(element => [element.dataset.kbKey!, element.getBoundingClientRect()] as const)
    .filter(([, rect]) => rect.width > 0));
  tints ??= new Map([...stage.value.querySelectorAll<HTMLElement>(".kb-card[data-kb-key]")].filter(element => element.offsetParent).map(element => [element.dataset.kbKey!, tintOf(element)] as const));
  void nextTick(play);
}, { flush: "pre" });
function play() {
  const was = before, colours = tints, root = stage.value, fades = framesChanged;
  before = undefined; tints = undefined; framesChanged = false;
  if (!was || !root) return;
  const reduced = prefersReducedMotion(root);
  moves.clear();
  const elements = [...root.querySelectorAll<HTMLElement>("[data-kb-key]")].filter(element => element.offsetParent);
  elements.forEach(element => element.getAnimations().forEach(animation => { if (animation.id === FLIP) animation.cancel(); }));
  const entering: HTMLElement[] = [];
  for (const element of elements) {
    // A card the AI's stack carries is not drawn; its copy flies.
    if (held.value.has(element.dataset.kbKey!)) continue;
    const old = was.get(element.dataset.kbKey!), rect = element.getBoundingClientRect();
    if (!old) { entering.push(element); continue; }
    const dx = old.left - rect.left, dy = old.top - rect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    const timing = travelTiming(element, Math.hypot(dx, dy));
    moves.set(element.dataset.kbKey!, { from: old, to: rect, duration: timing.duration });
    // Reduced motion: no travel; the card fades in at its new place.
    const resized = Math.abs(old.width / rect.width - 1) > 0.3;
    const animation = reduced ? animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }])
      : animateAtlas(element, [{ translate: `${dx}px ${dy}px`, opacity: resized ? 0.35 : 1 }, { translate: "0 0", opacity: 1 }], timing);
    if (animation) animation.id = FLIP;
    recolour(element, colours?.get(element.dataset.kbKey!), reduced ? { duration: motionMs(element, "--atlas-motion-slow") } : timing);
  }
  // What is new rises in as list rows do (--atlas-rise, 40 ms apart, the first eight).
  riseIn(entering, { ms: RISE_IN_ROWS.ms, stagger: RISE_IN_ROWS.stagger, cap: RISE_IN_ROWS.cap });
  if (fades) root.querySelectorAll<HTMLElement>("[data-kb-fade]").forEach(element => animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(element, "--atlas-motion-slow") }));
}
/**
 * A card whose state changed takes its new colours on the way (from the old tint to the new, the title's ink too: white on the red of
 * „blokováno“), and its background icon turns in from the old one's angle. Colours fade under reduced motion as well; the turn does not.
 */
function recolour(element: HTMLElement, old: Tint | undefined, timing: { duration: number; easing?: string }) {
  const now = old && tintOf(element);
  if (!old || !now || (old.backgroundColor === now.backgroundColor && old.color === now.color)) return;
  const card = animateAtlas(element, [{ backgroundColor: old.backgroundColor, borderColor: old.borderColor }, { backgroundColor: now.backgroundColor, borderColor: now.borderColor }], timing);
  if (card) card.id = FLIP;
  const title = element.querySelector<HTMLElement>(".kb-title");
  if (title) animateAtlas(title, [{ color: old.color }, { color: now.color }], timing);
  const mark = element.querySelector<HTMLElement>(".kb-mark");
  // It ends where its CSS has it (the palette's and the state's opacity), so nothing jumps when the animation lets go.
  if (mark && !prefersReducedMotion(element)) animateAtlas(mark, [{ rotate: "-70deg", scale: .4, opacity: 0 }, { rotate: "-14deg", scale: 1, opacity: getComputedStyle(mark).opacity }],
    { duration: motionMs(mark, "--atlas-motion-pop"), delay: timing.duration * .6, fill: "backwards" });
}
const reset = () => { stopScene(); items.value = sampleBoard(); selected.value = ""; };

/**
 * The scene „AI přesouvá požadavky“, played by the collaboration layer's own marks, as others show on a board: the agent and a colleague
 * among the page's collaborators (CollaboratorAvatars), their pointers with their names (BoardPresence: an agent's arrow in the AI
 * gradient), a card someone drags carried as the board carries an item (its box in their colour with their pointer), and the dock's
 * Aktivita with the work going on now. Once a change is done nothing of its author stays on a card (owner's decision 2026-11-30): who
 * changed what is the page history's, as for any heading or text of the page.
 * The agent's one bulk call (projector_update_requirements) is one change of many cards: they gather into a stack with their count, the
 * stack travels with the agent's pointer on it and deals the cards out into their columns (it flies apart when they go to several): up
 * to eight one by one, from nine on a group per column at once. A card whose column is not shown (one column at a time) is dealt into
 * its column's tab. Reduced motion: the cards fade out and in at their new places, the count shows for a moment.
 */
const remote = ref<RemoteDrag[]>([]);
const peers = ref<CollaborationPeer[]>([]);
/** The cards the stack carries: their places in the columns are kept, the copies fly. */
const held = ref<ReadonlySet<string>>(new Set());
/** Work going on now (Aktivita in the dock): an entry while someone moves cards, gone when they are done. */
const activity = ref<{ id: number; author: Author; text: string }[]>([]);
const scene = ref(false);
const board = ref<InstanceType<typeof RequirementKanban>>();
const flyLayer = ref<HTMLElement>();
const timers = new Set<ReturnType<typeof setTimeout>>();
let run = 0;
const later = (ms: number, then: () => void) => { const timer = setTimeout(() => { timers.delete(timer); then(); }, ms); timers.add(timer); };
const sleep = (ms: number) => new Promise<void>(resolve => later(ms, resolve));
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function stopScene() {
  run++; timers.forEach(clearTimeout); timers.clear();
  remote.value = []; peers.value = []; activity.value = []; held.value = new Set(); flyLayer.value?.replaceChildren(); scene.value = false;
}
// Leaving the page ends the scene: its timers, and every step still awaited returns at its token check.
onBeforeUnmount(stopScene);
const person = (author: Author) => author.id.replace(/^ai:/, "");
const colorOf = (author: Author) => userColor(person(author));
const peerOf = (author: Author, clientId: number): CollaborationPeer => ({ clientId, id: author.id, name: author.name, color: colorOf(author), cursorAvailable: false, writing: author.agent });
type Point = { x: number; y: number };
function pointer(author: Author, place?: Point, dragging: DraggedItem[] = []) {
  remote.value = [...remote.value.filter(user => user.userId !== author.id), ...(place ? [{ userId: author.id, displayName: author.name, color: colorOf(author), dragging, cursor: place }] : [])];
}
const where = (author: Author) => remote.value.find(user => user.userId === author.id)?.cursor;
/**
 * A pointer moving as presence reports it, 20 times a second (BoardPresence glides between the reports); with `box`, the card it drags
 * is carried along as a board carries an item (its box under the pointer).
 */
function ride(author: Author, to: Point, ms: number, box?: { width: number; height: number }) {
  const from = where(author) ?? to, steps = Math.max(1, Math.round(ms / 50));
  return new Promise<void>(resolve => {
    for (let index = 1; index <= steps; index++) later(index * 50, () => {
      const t = index / steps, eased = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      const place = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
      pointer(author, place, box ? [{ itemId: "card", x: place.x - 22, y: place.y - 22, ...box }] : []);
      if (index === steps) resolve();
    });
  });
}
let entries = 0;
/** An entry of Aktivita while a piece of work runs; the returned function ends it. */
function working(author: Author, text: string) {
  const id = ++entries;
  activity.value = [...activity.value, { id, author, text }];
  return () => { activity.value = activity.value.filter(entry => entry.id !== id); };
}
/** A place of the page in the page's coordinates (the presence layer lies over the page), the pointer on a card's state icon. */
function at(rect: DOMRect | { left: number; top: number }) { const page = stage.value!.getBoundingClientRect(); return { x: rect.left - page.left + 22, y: rect.top - page.top + 22 }; }
const shownCard = (key: string) => [...stage.value?.querySelectorAll<HTMLElement>(`[data-kb-key="${key}"]`) ?? []].find(element => element.offsetParent);

/** The list stagger (AGENTS.md: lists stagger 40 ms), the stack's dealing one by one; it slows down with the preview. */
const stagger = () => literalMs(stage.value ?? document.documentElement, RISE_IN_ROWS.stagger);
/** The agent's bulk change: the stack (see above). */
async function stackMove(author: Author, moves: readonly Move[], token: number) {
  const root = stage.value!, layer = flyLayer.value!, reduced = prefersReducedMotion(root);
  const hold = literalMs(root, FEEDBACK_HOLD_MS * 2), slow = motionMs(root, "--atlas-motion-slow");
  const flyers = moves.flatMap(move => { const card = shownCard(move.key); return card ? [{ move, flyer: flyerOf(card, layer) }] : []; });
  held.value = new Set(moves.map(move => move.key));
  // The count, large, on the stack: what one call changes at once.
  const count = document.createElement("div");
  count.className = "kbp-stack-count";
  layer.append(count);
  let left = moves.length;
  const say = () => { count.textContent = cardsWord(left); };
  say();
  // Places in the layer's own coordinates: they hold while the page scrolls under the scene.
  const placeCount = (spot: Spot) => Object.assign(count.style, { left: `${spot.left}px`, top: `${spot.top - 40}px` });
  const centre = (spots: Spot[]) => spots.length
    ? { left: spots.reduce((sum, spot) => sum + spot.left, 0) / spots.length, top: spots.reduce((sum, spot) => sum + spot.top, 0) / spots.length }
    : { left: 40, top: 40 };
  const spread = 10, width = flyers[0]?.flyer.from.width ?? 200;
  const clamp = (spot: Spot) => ({ left: Math.max(0, Math.min(spot.left, layer.clientWidth - width - spread * flyers.length)), top: Math.max(spot.top, 48) });
  const slotOf = (spot: Spot, index: number) => ({ left: spot.left + index * spread, top: spot.top + index * 8 });
  /** The pointer's place over a spot of the layer (the presence layer and this one both lie over the page). */
  const pointAt = (spot: Spot) => ({ x: spot.left + 22, y: spot.top + 22 });

  if (reduced) {
    const source = clamp(centre(flyers.map(({ flyer }) => flyer.from)));
    placeCount(source);
    animateAtlas(count, [{ opacity: 0 }, { opacity: 1 }]);
    pointer(author, pointAt(source));
    await Promise.all(flyers.map(({ flyer }) => flyTo(flyer, 0, 0, { duration: slow }, { opacity: 0 })));
    if (token !== run) return;
    flyers.forEach(({ flyer }) => flyer.element.remove());
    items.value = applyMoves(items.value, moves);
    await frame();
    if (token !== run) return;
    held.value = new Set();
    moves.forEach((move, index) => later(Math.min(index, DEAL_ONE_BY_ONE) * stagger(), () => {
      const card = shownCard(move.key);
      if (card) animateAtlas(card, [{ opacity: 0 }, { opacity: 1 }]); else board.value?.bump(move.state);
    }));
    const last = shownCard(moves.at(-1)!.key);
    if (last) pointer(author, at(last.getBoundingClientRect()));
    // The count stays as it was for a moment, then fades.
    await sleep(hold);
    await animateAtlas(count, [{ opacity: 1 }, { opacity: 0 }], { fill: "forwards" })?.finished.catch(() => undefined);
    count.remove();
    return;
  }

  // Gather: the cards fly together into a cascade (each a little lower and to the right, the last on top), the agent's pointer on it.
  const source = clamp(centre(flyers.map(({ flyer }) => flyer.from)));
  flyers.forEach(({ flyer }, index) => { flyer.element.style.zIndex = String(index + 1); flyer.element.classList.add("kbp-stacked"); });
  placeCount(source);
  animateAtlas(count, [{ opacity: 0, scale: .8 }, { opacity: 1, scale: 1 }], { duration: slow });
  void ride(author, pointAt(slotOf(source, flyers.length - 1)), slow * 1.5);
  await Promise.all(flyers.map(({ flyer }, index) => {
    const slot = slotOf(source, index), to = offsetTo(flyer, slot);
    return flyTo(flyer, to.x, to.y, { ...travelTiming(flyer.element, Math.hypot(to.x, to.y)), delay: index * stagger() });
  }));
  await sleep(slow);
  if (token !== run) return;

  // The change lands: the cards' places in their columns open (held, not drawn), the others make room.
  items.value = applyMoves(items.value, moves);
  await frame();
  if (token !== run) return;
  const targetOf = (move: Move) => { const rect = shownCard(move.key)?.getBoundingClientRect() ?? board.value?.tabOf(move.state)?.getBoundingClientRect(); return rect && spotIn(layer, rect); };
  const targets = moves.flatMap(move => { const spot = targetOf(move); return spot ? [spot] : []; });
  // Travel: the stack, its count and the pointer on it go to where the cards are going.
  const destination = clamp(centre(targets.map(rect => ({ left: rect.left, top: rect.top - 24 }))));
  const travel = slow * 2, easing = travelTiming(root, 0).easing;
  void ride(author, pointAt(slotOf(destination, flyers.length - 1)), travel);
  const shift = { x: destination.left - source.left, y: destination.top - source.top };
  animateAtlas(count, [{ translate: "0 0" }, { translate: `${shift.x}px ${shift.y}px` }], { duration: travel, easing, fill: "forwards" });
  await Promise.all(flyers.map(({ flyer }, index) => {
    const slot = slotOf(destination, index), to = offsetTo(flyer, slot);
    return flyTo(flyer, to.x, to.y, { duration: travel, easing });
  }));
  if (token !== run) return;

  // Deal: from the top of the stack into their places (or their column's tab), the count going down with them. Up to eight cards one by
  // one with the list's stagger; from nine on, every column gets its group at once (owner's decision 2026-11-30).
  const dealt = [...flyers].reverse();
  const cellOf = (move: Move) => shownCard(move.key)?.closest("[data-kb-cell]") ?? board.value?.tabOf(move.state);
  const groups = new Map<Element | undefined, typeof dealt>();
  for (const entry of dealt) { const cell = cellOf(entry.move); groups.set(cell, [...groups.get(cell) ?? [], entry]); }
  const units = dealt.length <= DEAL_ONE_BY_ONE ? dealt.map(entry => [entry]) : [...groups.values()];
  const last = dealt.length ? shownCard(dealt.at(-1)!.move.key) : undefined;
  if (last) void ride(author, at(last.getBoundingClientRect()), slow);
  const land = ({ move, flyer }: (typeof dealt)[number]) => {
    const card = shownCard(move.key), rect = card?.getBoundingClientRect(), tab = rect ? undefined : board.value?.tabOf(move.state)?.getBoundingClientRect();
    const to = rect ? offsetTo(flyer, spotIn(layer, rect)) : tab ? offsetToMiddle(flyer, layer, tab) : offsetTo(flyer, flyer.from);
    // The copy carries the old state's colours; the card it lands on takes the new ones from there.
    const old = tintOf(flyer.element);
    return flyTo(flyer, to.x, to.y, travelTiming(flyer.element, Math.hypot(to.x - flyer.x, to.y - flyer.y)), tab ? { scale: ".35", opacity: 0 } : {}).then(() => {
      if (token !== run) return;
      flyer.element.remove();
      if (card) recolour(card, old, { duration: motionMs(card, "--atlas-motion-slow") });
      held.value = new Set([...held.value].filter(key => key !== move.key));
      if (tab) board.value?.bump(move.state);
      // The last card keeps „1 karta“ on the count while it fades.
      if (--left) say();
    });
  };
  // Cards the board does not show (one column at a time) change with the others; their tabs count them.
  moves.filter(move => !flyers.some(entry => entry.move === move)).forEach(move => board.value?.bump(move.state));
  await Promise.all(units.map((unit, index) => sleep(index * stagger()).then(() => token === run ? Promise.all(unit.map(land)) : undefined)));
  if (token !== run) return;
  await animateAtlas(count, [{ opacity: 1 }, { opacity: 0 }], { fill: "forwards" })?.finished.catch(() => undefined);
  count.remove();
  held.value = new Set();
}

/** The colleague's own move, at the same time: her pointer takes the card and drops it into Hotovo, as a board shows a drag. */
async function dragMove(author: Author, move: Move, token: number) {
  const hold = literalMs(stage.value!, FEEDBACK_HOLD_MS * 2), slow = motionMs(stage.value!, "--atlas-motion-slow");
  const card = shownCard(move.key);
  const cell = card?.closest(".kb-lane")?.querySelector<HTMLElement>(`[data-kb-cell][data-tone="${move.state}"]`);
  const done = working(author, `táhne „${items.value.find(item => item.key === move.key)?.title}“ do ${capital(requirementStateLabel(move.state))}`);
  if (card && cell?.offsetParent) {
    const rect = card.getBoundingClientRect(), box = { width: rect.width, height: rect.height };
    await ride(author, at(rect), slow * 2);
    const target = cell.getBoundingClientRect();
    await ride(author, at({ left: target.left + 8, top: target.bottom - rect.height - 8 }), slow * 4, box);
    if (token !== run) return;
  }
  if (token !== run) return;
  items.value = applyMoves(items.value, [move]);
  done();
  await frame();
  if (token !== run) return;
  const moved = shownCard(move.key);
  pointer(author, moved ? at(moved.getBoundingClientRect()) : where(author));
  await sleep(hold);
  if (token === run) pointer(author);
}

/** „2 do Hotovo, 3 do Rozpracováno“. */
const whereTo = (moves: readonly Move[]) => columnStates.flatMap(state => {
  const count = moves.filter(move => move.state === state).length;
  return count ? [`${count} do ${capital(requirementStateLabel(state))}`] : [];
}).join(", ");

/** The scene; `big` moves ten cards in the agent's call (a group per column) instead of five (one by one). */
async function playScene(big = false) {
  stopScene();
  const token = run, moves = big ? bigAgentMoves : agentMoves;
  scene.value = true;
  items.value = sampleBoard(); grouping.value = "section"; selected.value = "";
  setOverviewLevel(kind, scope, "kanban");
  dockOpen.value = true; dockTab.value = "activity";
  const root = stage.value!, step = motionMs(root, "--atlas-motion-slow") * 3, hold = literalMs(root, FEEDBACK_HOLD_MS * 2);
  await sleep(step * 1.5);
  // Both arrive among the page's collaborators; the agent shows only while it writes (LivePageWrites).
  peers.value = [peerOf(scenePerson, 2), peerOf(sceneAgent, 4)];
  const own = shownCard(personMove.key);
  if (own) { const place = at(own.getBoundingClientRect()); pointer(scenePerson, { x: place.x + 160, y: place.y + 60 }); }
  pointer(sceneAgent, { x: root.clientWidth - 260, y: 70 });
  await sleep(step);
  if (token !== run) return;
  // The agent's bulk call, one change of the page (its history has one version for it); the colleague's own move meanwhile.
  const done = working(sceneAgent, `přesouvá ${cardsWord(moves.length)}: ${whereTo(moves)}`);
  later(step / 2, () => void dragMove(scenePerson, personMove, token));
  await stackMove(sceneAgent, moves, token);
  if (token !== run) return;
  done();
  pointer(sceneAgent); peers.value = peers.value.filter(peer => peer.id !== sceneAgent.id);
  await sleep(hold);
  if (token !== run) return;
  peers.value = []; scene.value = false;
}
</script>

<template>
  <div class="kbp">
    <header class="kbp-intro">
      <p class="kbp-eyebrow">Prototyp Atlas 5.3 · jen ve vývoji, nic se neukládá</p>
      <h2>Požadavky jako Kanban</h2>
      <p class="st-muted">Kanban je další krok přepínače Detail v přehledu požadavků: NONE · S · M · K. Požadavky zůstávají nadpisy stránky; Kanban je jen jiný pohled na ně. Sloupce jsou stavy, přesun karty mění stav.</p>
      <div class="kbp-controls">
        <label class="kbp-switch"><Switch v-model="editable" />Úpravy</label>
        <label class="kbp-switch"><Switch v-model="dockOpen" />Boční panel stránky</label>
        <label class="kbp-switch"><Switch v-model="dark" />Tmavý vzhled</label>
        <label class="kbp-switch kbp-palette">Barvy <OptionPills v-model="palette" class="settings-ui" segmented hide-label label="Barvy karet" :options="palettes" /></label>
        <Button variant="outline" size="sm" :disabled="scene" @click="playScene()"><AiGlyph :size="14" />Scéna: AI přesouvá požadavky</Button>
        <Button variant="outline" size="sm" :disabled="scene" @click="playScene(true)"><AiGlyph :size="14" />Velký balíček (10 karet)</Button>
        <Button variant="outline" size="sm" @click="reset"><AtlasIcon name="refresh-cw" :size="14" />Obnovit ukázku</Button>
      </div>
    </header>

    <div class="kbp-stage">
      <article ref="stage" class="kbp-paper atlas-requirement-summary-view" aria-label="Ukázková stránka nasazení" :data-level="level">
        <div class="kbp-page">
        <div class="kbp-title-row">
          <h1 class="kbp-title">Nemocnice Horní Lhota — zakázka 2026</h1>
          <CollaboratorAvatars v-if="peers.length" class="kbp-peers" :peers="peers" />
          <!-- The progress next to the title: done of all that apply, the bar split by state as the summary's. -->
          <span class="kbp-progress atlas-requirement-summary-view" role="progressbar" aria-label="Hotovo" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progress.percent">
            <span>{{ progress.done }} z {{ progress.all }} hotovo · {{ progress.percent }} %</span>
            <span class="kbp-progress-bar" aria-hidden="true">
              <i v-for="state in [...columnStates].reverse()" :key="state" :data-tone="state" :style="{ flexGrow: progress.counts[state] }" />
            </span>
          </span>
        </div>

        <!-- The overview card's head as on a deployment page: its name, the Detail slider (one step more), and in Kanban its grouping. -->
        <div class="kbp-card-head">
          <span class="kbp-card-name"><AtlasIcon name="list-checks" :size="16" />Požadavky</span>
          <FilterMenu v-if="level === 'kanban'" v-model="grouping" :options="groupings" label="Seskupit" icon="rows-3" class="settings-ui" />
          <span class="kbp-level settings-ui"><OverviewLevelSlider :kind="kind" :scope="scope" /></span>
        </div>

        <p v-if="level === 'none'" class="st-muted kbp-none">Požadavky jsou skryté (Detail NONE); stránka ukazuje jen přehled.</p>
        <RequirementKanban v-else-if="level === 'kanban'" ref="board" :held="held" :palette="palette" :items="items" :editable="editable" :today="today" :grouping="grouping" :selected="dockOpen ? selected : ''"
          @change="items = $event" @open="openCard" />
        <template v-else>
          <section v-for="section in docSections" :key="section.name" class="kbp-section">
            <h3 data-kb-fade>{{ section.name }}</h3>
            <div class="kbp-rows">
              <div v-for="item in section.items" :key="item.key" :data-kb-key="item.key">
                <ProtoRequirementRow :item="item" :items="items" :editable="editable" :today="today" interaction="blocker" variant="line" :detail="level as 's' | 'm'"
                  @change="items = $event as KanbanRequirement[]" @jump="showInDocument" />
              </div>
            </div>
          </section>
        </template>
        </div>
        <!-- Others on the page: the board's presence layer (pointers with names, an agent's in the AI look), over the page. -->
        <!-- The AI's stack: copies of the cards it carries, with their count. -->
        <div ref="flyLayer" class="kbp-fly" aria-hidden="true" />
        <BoardPresence class="kbp-presence" :remote="remote" :viewport="{ x: 0, y: 0, zoom: 1 }" />
      </article>

      <WorkspaceSidePanel v-model:open="dockOpen" label="Boční panel stránky" :tabs="dockTabs" :active-tab="dockTab" :min-width="360" :default-width="400" :auto-focus="false"
        @update:active-tab="dockTab = $event">
        <!-- Aktivita: only the work going on now (who moves cards right now); once done it leaves. Who changed what is the page history's. -->
        <div v-if="dockTab === 'activity'" class="kbp-dock">
          <!-- Always there, so a screen reader hears what enters it (a live region that appears with its content is not read). -->
          <TransitionGroup tag="ul" name="kbp-activity" class="kbp-activity" aria-live="polite">
            <li v-for="entry in activity" :key="entry.id" class="kbp-activity-row" :data-ai="entry.author.agent || undefined">
              <SubjectAvatar kind="user" :name="entry.author.name.split(' · ')[0]" :user-id="person(entry.author)" size="sm" />
              <span class="kbp-activity-copy">
                <span><strong>{{ entry.author.name.split(' · ')[0] }}</strong> {{ entry.text }}</span>
                <span class="kbp-activity-meta">
                  <AiGlyph v-if="entry.author.agent" :size="12" state="writing" working />
                  <span v-if="entry.author.agent" class="kbp-activity-ai" title="Změna s AI">AI</span>
                  <ChannelBadge v-if="entry.author.channel" :channel="entry.author.channel" :token="entry.author.client ? { id: entry.author.client, name: entry.author.client, revoked: false } : null" client />
                  <span>právě teď</span>
                </span>
              </span>
            </li>
          </TransitionGroup>
          <EmptyState v-if="!activity.length" compact icon="activity" title="Na požadavcích teď nikdo nepracuje" text="Kdo co kdy změnil, ukazuje historie stránky." />
        </div>
        <div v-else class="kbp-dock">
          <template v-if="selectedItem">
            <p class="kbp-dock-where"><AtlasIcon name="file-text" :size="14" />{{ selectedItem.section }}</p>
            <ProtoRequirementRow :key="selectedItem.key" :item="selectedItem" :items="items" :editable="editable" :today="today" interaction="blocker" variant="line" detail="m"
              @change="items = $event as KanbanRequirement[]" @jump="openCard" />
            <p class="st-muted kbp-dock-note">Totéž, co nadpis požadavku ve stránce: stav, strana, závislosti, blokace a poznámky se upravují tady i tam.</p>
            <Button variant="outline" size="sm" class="kbp-dock-action" @click="showInDocument(selectedItem.key)"><AtlasIcon name="eye" :size="14" />Ukázat ve stránce (M)</Button>
          </template>
          <EmptyState v-else compact icon="list-checks" title="Není vybraný žádný požadavek" text="Klikněte na kartu v Kanbanu: otevře se tady jako nadpis požadavku." />
        </div>
      </WorkspaceSidePanel>
    </div>

    <div class="kbp-notes">
      <section>
        <h3>Vyzkoušejte</h3>
        <ol>
          <li>Posuňte Detail na K (nebo klávesa K na posuvníku): řádky se přesunou do sloupců. Zpět na M se vrátí.</li>
          <li>Přetáhněte „Instalaci portálu“ do sloupce Blokováno: karta se zeptá, kdo a proč blokuje. Esc přesun vrátí.</li>
          <li>Přetáhněte kartu do Čeká na vstup: zeptá se, na koho čekáme (adresář nebo text).</li>
          <li>Klávesnice: Tab na kartu, šipky mezi kartami, Alt+←/→ přesune kartu do sousedního sloupce; ikona stavu otevře nabídku stavů.</li>
          <li>„+ Požadavek“ dole ve sloupci: napište název a Enter, pole zůstane pro další.</li>
          <li>Klikněte na název karty: požadavek se otevře v bočním panelu stránky. Zkuste šířku s panelem i bez něj.</li>
          <li>Seskupeno je podle sekcí stránky (každý modul je pruh se stejnými sloupci); Seskupit nabízí i podle strany a bez seskupení.</li>
          <li>Vlastní stav („Vlastní…“ v nabídce stavu, např. „k ověření“): tři nejčastější slova mají sloupec hned za stavem, ke kterému se počítají (dokud se vejdou: s bočním panelem stránky na 1440 px jsou čipy), ostatní jsou čip na kartě („u dodavatele“). Přetažením do sloupce slova se slovo zapíše, do sloupce stavu se smaže.</li>
          <li>Zapněte Boční panel stránky nebo zužte okno: Kanban ukáže jeden sloupec a přepínač sloupců s počty. Kartu přesuňte ikonou stavu: odletí do záložky svého sloupce, počet blikne a toast nabídne Zpět.</li>
          <li>„Scéna: AI přesouvá požadavky“: agent jedním voláním označí dva požadavky jako hotové a tři přesune do Rozpracováno. Karty se seberou do balíčku s počtem, balíček s ukazatelem agenta doletí a rozdá je do sloupců. Kolegyně mezitím táhne kartu jako na tabuli (obrys karty pod jejím ukazatelem). Aktivita v panelu ukazuje jen probíhající práci; na kartách po dokončení nic nezůstane, kdo co změnil ukazuje historie stránky. „Velký balíček (10 karet)“ rozdává každému sloupci jeho skupinu naráz. S omezeným pohybem (přepínač nahoře v galerii) karty zmizí a objeví se na nových místech a počet se na chvíli ukáže.</li>
        </ol>
      </section>
      <section>
        <h3>Jak to funguje</h3>
        <p>Sloupce jsou stavy: Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo, za stavem nejvýš tři vlastní stavy (nejčastější, dokud se vejdou). Netýká se je sbalené pod tabulí. Sloupce v jednom pruhu jsou stejně vysoké. Pořadí karet ve sloupci je pořadí ve stránce (a „Řadit“ přehledu). Karta nese čipy nadpisu: strana, termín, na co čeká, kdo blokuje, sekce. Když se vedle sebe nevejde ani pět sloupců stavů (menší okno s bočním panelem stránky, telefon), Kanban se nezalamuje ani nic nesbaluje: ukáže jeden sloupec a přepínač sloupců s počty.</p>
      </section>
      <section>
        <h3>Data a migrace</h3>
        <ul>
          <li>Datový model beze změny: Kanban čte nadpisy požadavků, přesun zapíše stav nadpisu (jako čip stavu), do sloupce vlastního stavu i jeho slovo (stateLabel).</li>
          <li>Úroveň „kanban“ přibude do úrovní přehledu požadavků (requirementLevels), ukládá se jako dnešní úroveň.</li>
          <li>Seskupení je volba pohledu v prohlížeči (jako Řadit a Stav).</li>
          <li>Migrace: žádná.</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.kbp { display: grid; gap: 20px; min-width: 0; }
.kbp-intro h2 { margin: 2px 0 4px; }
.kbp-intro p { margin: 0; }
.kbp-eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--accent-ink, var(--accent)); }
.kbp-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 14px; }
.kbp-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; }
.kbp-dock-action { justify-self: start; }
.kbp-stage { display: flex; min-width: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--paper, var(--bg)); }
/* Kanban takes the workspace's width, not the reading measure: the stage leaves the gallery's 1168 px column on a wide screen. */
@media (min-width: 1240px) { .kbp-stage { width: min(100vw - 64px, 1856px); margin-left: calc(50% - min(50vw - 32px, 928px)); } }
/* The demo dock sits in the box instead of the viewport (in the app it is sticky at 100dvh). */
.kbp-stage :deep(.workspace-panel:not(.is-overlay)) { position: relative; height: auto; align-self: stretch; }
.kbp-paper { container: workspace-content / inline-size; position: relative; flex: 1; min-width: 0; }
.kbp-page { padding: 22px 28px 28px; }
.kbp-presence { z-index: 3; }
.kbp-fly { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
.kbp-fly :deep(.kbp-stacked) { box-shadow: var(--refresh-card-shadow-hover, 0 6px 18px rgb(0 0 0 / .14)); }
/* The stack's count: large, in the AI look of the agent's pointer (its gradient), riding on the stack. */
.kbp-fly :deep(.kbp-stack-count) {
  position: absolute; z-index: 40; padding: 4px 14px; border-radius: 999px; font-size: 1.25rem; font-weight: 750; line-height: 1.4; white-space: nowrap;
  color: #fff; background: var(--ai-gradient); box-shadow: 0 6px 18px rgb(0 0 0 / .2); font-variant-numeric: tabular-nums;
}
.kbp-peers { margin-left: auto; }
.kbp-activity { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.kbp-activity-row { display: flex; gap: 10px; align-items: flex-start; padding: 8px 6px; border-radius: 8px; font-size: 13px; line-height: 1.4; }
.kbp-activity-row[data-ai] { background: var(--ai-wash, color-mix(in srgb, var(--accent) 5%, transparent)); }
.kbp-activity-copy { display: grid; gap: 3px; min-width: 0; }
.kbp-activity-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 12px; color: var(--muted); }
/* The word „AI“ of the page history and Co se změnilo (ChangeRow), never the glyph: a fact about the row. */
.kbp-activity-ai { padding: 0 5px; border-radius: 4px; font-size: 10px; font-weight: 700; line-height: 16px; color: var(--ai-ink, var(--accent)); background: var(--ai-wash-strong, var(--hover)); border: 1px solid var(--ai-line, var(--line)); }
.kbp-activity-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out); }
.kbp-activity-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out); }
.kbp-activity-enter-from { opacity: 0; translate: 0 calc(var(--atlas-rise) * -1); }
.kbp-activity-leave-to { opacity: 0; }
.kbp-activity-move { transition: translate var(--atlas-motion-base) var(--atlas-ease-out); }
.kbp-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-bottom: 14px; }
.kbp-title { margin: 0; min-width: 0; font-size: 1.625rem; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
.kbp-progress { display: inline-flex; align-items: center; gap: 10px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; font-weight: 600;
  color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.kbp-progress-bar { display: flex; gap: 2px; width: 6rem; height: 6px; overflow: hidden; border-radius: 999px; background: color-mix(in srgb, var(--text) 7%, transparent); }
.kbp-progress-bar i { flex-basis: 0; background: var(--tone); transition: flex-grow var(--atlas-motion-slow) var(--atlas-ease-out); }
/* The tones are requirements.css's (by data-tone); what is not started yet is the bar's own empty track. */
.kbp-progress-bar i[data-tone="planned"] { --tone: transparent; }
.kbp-card-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-bottom: 16px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; }
.kbp-card-name { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; font-weight: 650; }
/* Four steps need a little more track than three (the product's slider is 9.5rem for NONE · S · M). */
.kbp-level :deep(.overview-level-scale) { width: 12rem; }
.kbp-none { margin: 8px 0 0; }
.kbp-section h3 { margin: 18px 0 6px; font-size: 1.125rem; }
.kbp-rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.kbp-dock { display: grid; gap: 12px; padding: 4px 16px 16px; }
.kbp-dock :deep(.proto-rq) { margin: 0; }
.kbp-dock-where { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; color: var(--text-dim, var(--muted)); }
.kbp-dock-note { margin: 0; font-size: 12.5px; }
.kbp-notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 14px 24px; font-size: 13.5px; }
.kbp-notes h3 { margin: 0 0 4px; font-size: 13px; }
.kbp-notes p { margin: 0; }
.kbp-notes ul, .kbp-notes ol { display: grid; gap: 4px; margin: 0; padding-left: 18px; }
@container workspace-content (max-width: 760px) { .kbp-page { padding: 14px 14px 20px; } }
</style>
