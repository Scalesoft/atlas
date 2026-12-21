<script lang="ts">
import { computed as sharedComputed, type ComputedRef } from "vue";
import type { VueFlowStore } from "@vue-flow/core";
/** The first connector a board draws, worked out once per board for all of them (Vue Flow lists the drawn ones anew on a pan). */
const firstEdges = new WeakMap<VueFlowStore, ComputedRef<string | undefined>>();
function firstEdgeOf(flow: VueFlowStore): ComputedRef<string | undefined> {
  let first = firstEdges.get(flow);
  if (!first) firstEdges.set(flow, first = sharedComputed(() => flow.getEdges.value[0]?.id));
  return first;
}
</script>

<script setup lang="ts">
import t from "../../../i18n/boards";
import { useVueFlow, type GraphNode, type Position } from "@vue-flow/core";
import { computed, inject, nextTick, onMounted, ref, watch } from "vue";
import type { BoardEdgeState, BoardPropsPatch, BoardSide } from "../../../boards/boardApi";
import type { BoardEdgeData } from "../../../boards/boardFlow";
import { connectorPath, type Point, type Port } from "../../../boards/boardRoute";
import { isAcross, moveSegment, settle, snapSegment, splitSegment } from "../../../boards/boardRouteManual";
import { alongCurve, fractionOnCurve, insertWaypoint, pieceMiddles } from "../../../boards/boardCurve";
import { BoardMarkdown } from "../text/textEditorChunk";
import BoardText from "../text/BoardText.vue";
import type { TextBinding } from "../text/textBinding";
import { boardCanvasKey } from "./boardCanvasContext";
import { colorAttributes } from "./boardPalette";
import { playEdgeMotion, type PlayedMotion } from "./boardAnimations";

/**
 * A connector as a Vue Flow edge, laid with the others (boardRouting.ts): elbow (around the cards and beside the other lines), curved
 * (round a card in its way) or straight, its ends spread along a shared side, jumping the lines it still crosses; arrowheads
 * at either end, solid or dashed, in a board colour, with its label (off the cards and other labels, or where it was slid to) edited on a double-click.
 * The one selected elbow connector shows a handle on each segment: dragged (or moved by the arrows) across itself it routes the
 * connector by hand, a double-click splits it; its label slides along the line. The one selected curved connector bends through
 * points: a press on its line (or on the ghost handle in the middle of a piece) that moves adds one there and drags it, a point's
 * handle moves it, a double-click or Delete takes it out; its label slides along the curve. Each such gesture is one change. One arrowhead marker
 * for all connectors, filled with the line's own stroke, so it takes the connector's colour in both themes. Vue Flow draws the end
 * handles of a selected, hovered or focused connector (boardFlow.ts makes only those updatable).
 *
 * Live edges (objects spec §5.3): a state colours the line and its arrowheads (waiting amber, done green, blocked red); a highlighted
 * or still open one carries a subtle flow along its direction, which moves only while the connector is hovered, focused, selected,
 * highlighted or animated on purpose (static under reduced motion); the neighbour highlighting colours it up or down or dims it;
 * hovering shows a popover with its type, state and label. A merged edge (collapsed groups) shows its count.
 */
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  id: string; data: BoardEdgeData & { motion?: PlayedMotion }; selected?: boolean;
  sourceX: number; sourceY: number; targetX: number; targetY: number; sourcePosition: Position; targetPosition: Position;
  sourceNode?: GraphNode; targetNode?: GraphNode; updatable?: boolean | "source" | "target";
}>();
const ctx = inject(boardCanvasKey)!;
const group = ref<SVGGElement>();
const line = ref<SVGPathElement>();
const handleGroup = ref<SVGGElement>();

/** Its route, laid with the board's other connectors (boardRouting.ts); while a gesture moves its corners, points or label, the draft's. */
const routed = computed(() => ctx.per.route(props.id));
/** Its two ends: spread along their sides, or on a connection point. */
const ports = computed(() => (routed.value ? [routed.value.from, routed.value.to] as const
  : [{ x: props.sourceX, y: props.sourceY, side: props.sourcePosition as BoardSide }, { x: props.targetX, y: props.targetY, side: props.targetPosition as BoardSide }] as const));
const curved = computed(() => props.data.route === "curved" && !props.data.merged);
/** A curved connector's points placed by hand. */
const waypoints = computed<readonly Point[]>(() => (!curved.value ? [] : routed.value ? (routed.value.manual ? routed.value.points.slice(1, -1) : []) : props.data.item.props?.points ?? []));
/** The path and the label's point. One the router has not laid yet (never on a fed board) goes plain between its ends. */
const geometry = computed<[string, number, number]>(() => {
  const route = routed.value;
  if (route) return [route.path, route.label.x, route.label.y];
  const [source, target] = ports.value;
  return connectorPath(props.data.route, source, target, [], []);
});
/** The middles of the grab circles of the ends (each its radius out of the card, as Vue Flow places them): a dot shows each. An
 * elbow's dot sits at its own end, which may be spread along the side or on a connection point; Vue Flow's circle stays at the
 * side's middle, and the dot hands a press on to it (grabEnd). */
const out = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const;
const endDots = computed(() => {
  if (!props.updatable) return [];
  const r = ctx.endRadius.value, route = routed.value;
  const ends: [number, number, string][] = route ? [[route.from.x, route.from.y, route.from.side], [route.to.x, route.to.y, route.to.side]]
    : [[props.sourceX, props.sourceY, props.sourcePosition], [props.targetX, props.targetY, props.targetPosition]];
  return ends.map(([x, y, side], index) => ({ type: index ? "target" : "source", x: x + out[side as BoardSide][0] * r, y: y + out[side as BoardSide][1] * r }));
});
/** A press on an elbow's end dot starts Vue Flow's own reconnecting from its circle of that end. */
function grabEnd(event: MouseEvent, type: string) {
  const updater = group.value?.parentElement?.querySelector(`.vue-flow__edgeupdater-${type}`);
  if (!updater || event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  updater.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, clientX: event.clientX, clientY: event.clientY, view: window }));
}

// Routing by hand (the one selected elbow connector of a writer): a handle per segment, the label slid along the line.
const editable = computed(() => props.data.route === "elbow" && !!routed.value && !props.data.merged && ctx.canEdit.value && ctx.per.single(props.id));
/** The segments with their handles' places; none for a doubled corner (a split not dragged yet). */
const handles = computed(() => {
  const points = editable.value ? routed.value!.points : [];
  return points.slice(1).map((b, index) => {
    const a = points[index]!, across = isAcross(points, index);
    return { index, a, b, across, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: Math.abs(b.x - a.x) + Math.abs(b.y - a.y) };
  // A segment shorter than two handles has none: its middle would sit on the end dot or on the card's port (a stub at a port).
  }).filter(handle => handle.length >= 32);
});
const GRID = 8;
/** Saves the connector's routing props as one change, then drops the draft once the board shows the change (no frame of the old route). */
function commit(patch: BoardPropsPatch, coalesce?: string) {
  // The server keeps at most 64 corners (BoardProps.MaxCorners): a route with more stays as it was.
  if (!patch.points || patch.points.length <= MAX_CORNERS) ctx.restyle(props.id, { props: patch }, coalesce);
  void nextTick(() => ctx.draftRoute(props.id, undefined));
}
const MAX_CORNERS = 64;
const canSplit = computed(() => (routed.value?.points.length ?? 0) + 2 <= MAX_CORNERS);
const settled = (from: Port, to: Port, corners: readonly Point[]) => { const kept = settle(from, to, corners); return kept.length ? kept : null; };
/**
 * Follows one pointer over the window until it is let go: handles renumber while a segment moves, so none of them holds it. Let go it
 * saves (`end`); a cancelled pointer or Esc drops the draft and saves nothing.
 */
function follow(event: PointerEvent, move: (at: Point, next: PointerEvent) => void, end: () => void) {
  const onMove = (next: PointerEvent) => { if (next.pointerId === event.pointerId) move(ctx.toBoard(next.clientX, next.clientY), next); };
  const stop = (save: boolean) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    if (save) end(); else ctx.draftRoute(props.id, undefined);
  };
  const onUp = (next: PointerEvent) => { if (next.pointerId === event.pointerId) stop(true); };
  const onCancel = (next: PointerEvent) => { if (next.pointerId === event.pointerId) stop(false); };
  const onKey = (key: KeyboardEvent) => { if (key.key === "Escape") { key.preventDefault(); key.stopPropagation(); stop(false); } };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
}
/** Drags segment `index` across itself (snapping onto the grid, or onto a parallel segment it then merges with). */
function dragSegment(event: PointerEvent, index: number) {
  const route = routed.value;
  if (event.button !== 0 || !route) return;
  event.stopPropagation();
  const { from, to, points } = route, key = isAcross(points, index) ? "y" : "x", start = ctx.toBoard(event.clientX, event.clientY)[key];
  let corners: Point[] | undefined;
  follow(event, at => { corners = moveSegment(points, index, snapSegment(points, index, points[index]![key] + at[key] - start, GRID)); ctx.draftRoute(props.id, { corners }); },
    () => { const now = routed.value; if (corners) commit({ points: settled(now?.from ?? from, now?.to ?? to, corners) }); else ctx.draftRoute(props.id, undefined); });
}
/** A double-click (where it was clicked) or Enter (in its middle) splits a segment: two corners on one spot, so either half moves on its own. */
function split(index: number, at: Point) {
  // A split adds two corners: at the server's limit the segment no longer splits (its description stops offering it).
  // On the grid, as a dragged segment lands: the halves then line up with the rest.
  const snap = (value: number) => Math.round(value / GRID) * GRID;
  if (routed.value && canSplit.value) commit({ points: splitSegment(routed.value.points, index, { x: snap(at.x), y: snap(at.y) }) });
}
// Arrow presses in a quick series (600 ms apart at most, as an item's nudges) are one undo step.
let nudged = 0, series = 0;
/** The arrows move a focused handle one grid step across its segment. */
function nudge(event: KeyboardEvent, index: number) {
  const route = routed.value, across = route && isAcross(route.points, index);
  const by = route && { ArrowUp: across ? -GRID : 0, ArrowDown: across ? GRID : 0, ArrowLeft: across ? 0 : -GRID, ArrowRight: across ? 0 : GRID }[event.key];
  if (!route || !by) return;
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (now - nudged > 600) series++;
  nudged = now;
  const value = route.points[index]![across ? "y" : "x"] + by;
  commit({ points: settled(route.from, route.to, moveSegment(route.points, index, value)) }, `route-nudge:${props.id}:${series}`);
  // Moving an end segment adds a stub before it, so its handle has another number now: the focus follows the segment, not the number.
  void nextTick(() => nextTick(() => {
    const at = handles.value.findIndex(handle => handle.across === across && (across ? handle.a.y === value && handle.b.y === value : handle.a.x === value && handle.b.x === value));
    if (at >= 0) { roving.value = at; handleGroup.value?.querySelectorAll<SVGRectElement>("[data-board-edge-handle]")[at]?.focus(); }
  }));
}
/**
 * The handles of the one selected connector are one Tab stop (roving): Tab from the connector reaches the current one, Page Down and
 * Page Up move to the next or previous one (the arrows move a handle), Tab goes on to the next item. Walking the board, a connector
 * costs one more Tab, not one per segment. Segments come first, then a curve's ghosts and points.
 */
const roving = ref(0);
// Selected again, a connector starts at its first handle.
watch(() => props.selected, () => { roving.value = 0; });
const stops = computed(() => handles.value.length + ghosts.value.length + points.value.length);
const stop = computed(() => Math.min(roving.value, Math.max(0, stops.value - 1)));
function rove(by: number) {
  if (!stops.value) return;
  roving.value = (stop.value + by + stops.value) % stops.value;
  void nextTick(() => group.value?.querySelector<SVGElement>(".board-edge-handle[tabindex='0']")?.focus());
}
// Bending a curve (the one selected curved connector of a writer): a handle per point, a ghost one in the middle of each piece.
const bendable = computed(() => curved.value && ctx.canEdit.value && ctx.per.single(props.id));
const points = computed(() => (bendable.value ? waypoints.value.map((point, index) => ({ index, x: point.x, y: point.y })) : []));
const ghosts = computed(() => {
  if (!bendable.value || waypoints.value.length >= MAX_CORNERS) return [];
  const [source, target] = ports.value;
  // Without points of its own, the middle of the line as drawn (round a card, it is not the plain curve's).
  const middles = waypoints.value.length || !routed.value ? pieceMiddles(source, target, waypoints.value) : [alongCurve(routed.value.line, 0.5)];
  return middles.map((point, index) => ({ index, ...offLabel(point) }));
});
/** A ghost handle under the label (both sit in a piece's middle) moves along the line beside it: the label takes the press there. */
function offLabel(point: Point): Point {
  const route = routed.value, text = label.value;
  if (!route || !text) return point;
  // The label's half width as the router reckons it (7 px a letter, at most 240 px wide) and room for the handle.
  const half = Math.min(120, 9 + 3.5 * text.length) + 12;
  if (Math.abs(point.x - route.label.x) > half || Math.abs(point.y - route.label.y) > 18) return point;
  const line = route.line, total = line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - line[i]!.x, p.y - line[i]!.y), 0);
  if (!total) return point;
  const at = fractionOnCurve(line, route.label).at, away = fractionOnCurve(line, point).at >= at ? 1 : -1;
  // Never under an end's dot (24 px from either end), which takes the press: on a short line it stops there, as far off the label as it gets.
  const edge = Math.min(0.5, 24 / total);
  return alongCurve(line, Math.min(1 - edge, Math.max(edge, at + (away * (half + 6)) / total)));
}
const snap = (point: Point): Point => ({ x: Math.round(point.x / GRID) * GRID, y: Math.round(point.y / GRID) * GRID });
/** Drags point `index` of the curve (on the grid), saved as one change when let go. */
function dragPoint(event: PointerEvent, index: number) {
  if (event.button !== 0 || !bendable.value) return;
  event.stopPropagation();
  const start = waypoints.value;
  let moved: Point[] | undefined;
  follow(event, at => { moved = start.map((point, i) => (i === index ? snap(at) : point)); ctx.draftRoute(props.id, { corners: moved }); },
    () => { if (moved) commit({ points: moved }); else ctx.draftRoute(props.id, undefined); });
}
/** A press on the selected curve's line (or on a ghost handle) that moves adds a point there and drags it; one without a move is a click. */
function bendAt(event: PointerEvent, at?: Point) {
  if (event.button !== 0 || !bendable.value || waypoints.value.length >= MAX_CORNERS) return;
  const [source, target] = ports.value, x = event.clientX, y = event.clientY, pressed = at ?? ctx.toBoard(x, y);
  if (at) event.stopPropagation();
  let added: { points: Point[]; index: number } | undefined;
  follow(event, (point, next) => {
    if (!added && Math.hypot(next.clientX - x, next.clientY - y) < 4) return;
    added ??= insertWaypoint(source, target, waypoints.value, pressed);
    added.points[added.index] = snap(point);
    ctx.draftRoute(props.id, { corners: [...added.points] });
  }, () => { if (added) commit({ points: added.points }); else ctx.draftRoute(props.id, undefined); });
}
/** Enter on a ghost handle adds a point where it is. */
function addPoint(at: Point) {
  const [source, target] = ports.value;
  if (bendable.value && waypoints.value.length < MAX_CORNERS) commit({ points: insertWaypoint(source, target, waypoints.value, snap(at)).points });
}
/** A double-click or Delete takes a point out; without its last one the curve is plain again. */
function removePoint(index: number) {
  const kept = waypoints.value.filter((_, i) => i !== index);
  commit({ points: kept.length ? kept : null });
}
/** The arrows move a focused point one grid step (a series of presses is one undo step, as a segment's); Delete takes it out. */
function nudgePoint(event: KeyboardEvent, index: number) {
  if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); removePoint(index); return; }
  const by = ({ ArrowUp: [0, -GRID], ArrowDown: [0, GRID], ArrowLeft: [-GRID, 0], ArrowRight: [GRID, 0] } as Record<string, [number, number]>)[event.key];
  if (!by) return;
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (now - nudged > 600) series++;
  nudged = now;
  commit({ points: waypoints.value.map((point, i) => (i === index ? { x: point.x + by[0], y: point.y + by[1] } : point)) }, `point-nudge:${props.id}:${series}`);
}
/** The label of a writer's elbow or curve slides along its line. */
const slidable = computed(() => props.data.route !== "straight" && !!routed.value && !props.data.merged && ctx.canEdit.value);
/** Slides the label along the line: it stays at that fraction of the line as the route changes. A press without a move is a click. */
function slideLabel(event: PointerEvent) {
  const line = routed.value?.line;
  if (event.button !== 0 || !slidable.value || editing.value || !line) return;
  const along = (p: Point) => fractionOnCurve(line, p).at;
  const x = event.clientX, y = event.clientY;
  let at: number | undefined;
  follow(event, (point, next) => {
    if (at === undefined && Math.hypot(next.clientX - x, next.clientY - y) < 4) return;
    at = Math.min(0.95, Math.max(0.05, along(point)));
    ctx.draftRoute(props.id, { labelAt: at });
  }, () => { if (at !== undefined) commit({ labelAt: Math.round(at * 1000) / 1000 }); });
}
/** A click on the label selects the connector, as one on its line does (a slide ends selected too); not while it is written. */
function pick(event: MouseEvent) {
  if (!editing.value && !merged.value) ctx.selectItem(props.id, event.shiftKey);
}
/** Where the label sits along the line: slid there, or (never slid) where it is drawn, perhaps off the middle out of the cards' and other labels' way. */
const labelPlace = computed(() => props.data.item.props?.labelAt ?? (routed.value ? fractionOnCurve(routed.value.line, routed.value.label).at : 0.5));
/** The arrows slide a focused label along the line in steps of 5 % (a series of presses is one undo step, as a segment's). */
function nudgeLabel(event: KeyboardEvent) {
  const by = ({ ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 } as Record<string, number>)[event.key];
  if (!by || !placeable.value) return;
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (now - nudged > 600) series++;
  nudged = now;
  const at = Math.min(0.95, Math.max(0.05, labelPlace.value + by));
  commit({ labelAt: Math.round(at * 1000) / 1000 }, `label-nudge:${props.id}:${series}`);
}
// One arrowhead marker for all connectors (its fill is the line's own stroke): the first connector drawn carries it.
const marker = `${ctx.flowId}-arrow`;
const firstEdge = firstEdgeOf(useVueFlow());
const merged = computed(() => props.data.merged);
const label = computed(() => (merged.value ? "" : props.data.item.text ?? ""));
// Not in a graph that only reads: its nodes are page cards, so the text renderer (and the editor plugins) stay out of it.
// The shared lazy component: a loader made in setup would be held by the chunk preload and keep the closed board alive.
const editing = computed(() => ctx.per.editing(props.id));
const state = computed(() => (merged.value ? undefined : props.data.item.props?.state));
// What the highlighting leaves out dims by the canvas's mark (BoardNode).
const mark = computed(() => ctx.per.linkMark(props.id));
// The direction flows from the start to the end, or back when only the start has an arrow.
const flowing = computed(() => !!props.data.animated || !!mark.value || state.value === "waiting" || state.value === "blocked");
const backward = computed(() => props.data.arrowStart === "arrow" && props.data.arrowEnd === "none");
const stateLabels: Record<BoardEdgeState, string> = { waiting: t.edge.waiting, done: t.edge.done, blocked: t.edge.blocked };
const popover = computed(() => ctx.per.hoveredEdge(props.id) && !editing.value);
// The popover's layer stays while it fades out, then goes: an idle connector holds no anchor (a label layer per connector cost).
const popoverShown = ref(false);
watch(popover, on => { if (on) popoverShown.value = true; });
// The label's layer as well: a label taken away (emptied) fades out before its layer goes.
const labelShown = ref(!!label.value);
// A live editing's text (F3) until the board's label follows it (the server writes it a moment later): a new label does not blink out.
const recorded = ref("");
watch(label, () => { recorded.value = ""; });
watch(() => !!label.value || editing.value || !!recorded.value, on => { if (on) labelShown.value = true; });
// The label is inline Markdown, edited by the page editor in its one-line mode (Enter, Esc or a click outside end it); in its live document
// where the board offers one (F3).
const live = ctx.blockHost?.liveBlock;
const binding: TextBinding = { read: () => label.value, commit: markdown => ctx.commitText(props.id, markdown), save: markdown => ctx.saveText(props.id, markdown), over: markdown => ctx.overText(props.id, markdown),
  ...(live && { live: (signal: AbortSignal) => live(props.id, signal), record: (before: string, after: string) => { recorded.value = after; ctx.recordText(props.id, before, after); } }) };

const labelBox = ref<HTMLElement>();
/** The label of the one selected elbow or curve takes the arrows: its place along the line. */
const placeable = computed(() => (handles.value.length > 0 || bendable.value) && !!label.value && !editing.value);
function play() {
  const motion = props.data.motion;
  if (motion && line.value && group.value) playEdgeMotion(line.value, group.value, motion, props.data.dash === "dashed", labelBox.value);
}
onMounted(play);
watch(() => props.data.motion?.key, play, { flush: "post" });
</script>

<template>
  <defs v-if="firstEdge === id">
    <marker :id="marker" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" markerUnits="strokeWidth" orient="auto-start-reverse">
      <path d="M0 0 10 5 0 10z" class="board-edge-arrow" />
    </marker>
  </defs>
  <g ref="group" class="board-edge" :class="{ 'is-selected': selected, 'is-flowing': flowing, 'is-backward': backward }" :data-dash="data.dash" :data-state="state" :data-thickness="data.thickness" :data-animated="data.animated || undefined"
    :data-highlight="mark" :data-merged="merged" v-bind="colorAttributes(merged ? undefined : data.item.color)">
    <path :d="geometry[0]" class="vue-flow__edge-interaction board-edge-hit" :class="{ 'is-bendable nodrag nopan': bendable }" @pointerdown="bendAt($event)" />
    <path v-if="selected" :d="geometry[0]" class="board-edge-halo" aria-hidden="true" />
    <!-- The focus from the keyboard (which selects): an outline around the line, shown only on :focus-visible. -->
    <g v-if="selected" class="board-edge-focus" aria-hidden="true">
      <path :d="geometry[0]" class="board-edge-focus-ring" />
      <path :d="geometry[0]" class="board-edge-focus-gap" />
    </g>
    <path ref="line" :d="geometry[0]" class="vue-flow__edge-path board-edge-line" :class="{ 'is-bendable nodrag nopan': bendable }" @pointerdown="bendAt($event)"
      :marker-start="data.arrowStart === 'arrow' ? `url(#${marker})` : undefined" :marker-end="data.arrowEnd === 'arrow' ? `url(#${marker})` : undefined" />
    <path v-if="flowing" :d="geometry[0]" class="board-edge-flow" aria-hidden="true" />
    <!-- Routing by hand: each segment of the one selected elbow connector moves across itself (its line or its handle), a double-click
         on the handle splits it; a double-click on the line still writes the label. -->
    <Transition name="board-edge-handles">
    <g v-if="handles.length" ref="handleGroup" class="board-edge-handles nodrag nopan" data-board-edge-handles>
      <line v-for="handle in handles" :key="`s${handle.index}`" :x1="handle.a.x" :y1="handle.a.y" :x2="handle.b.x" :y2="handle.b.y" class="board-edge-segment"
        :class="handle.across ? 'is-across' : 'is-down'" @pointerdown="dragSegment($event, handle.index)" />
      <rect v-for="(handle, order) in handles" :key="handle.index" :x="handle.x - (handle.across ? 10 : 4)" :y="handle.y - (handle.across ? 4 : 10)" :width="handle.across ? 20 : 8" :height="handle.across ? 8 : 20" rx="4"
        class="board-edge-handle" :class="handle.across ? 'is-across' : 'is-down'" :tabindex="stop === order ? 0 : -1" role="slider" :aria-orientation="handle.across ? 'vertical' : 'horizontal'"
        :aria-valuenow="Math.round(handle.across ? handle.y : handle.x)" :aria-valuetext="`${Math.round(handle.across ? handle.y : handle.x)} px`" aria-valuemin="-1000000" aria-valuemax="1000000" :aria-label="t.edge.segment(order + 1, handle.across)"
        :aria-description="t.edge.segmentHelp(canSplit)" data-board-edge-handle
        @pointerdown="dragSegment($event, handle.index)" @dblclick.stop="split(handle.index, ctx.toBoard($event.clientX, $event.clientY))"
        @keydown.enter.prevent.stop="split(handle.index, { x: handle.x, y: handle.y })" @keydown.page-down.prevent.stop="rove(1)" @keydown.page-up.prevent.stop="rove(-1)"
        @keydown="nudge($event, handle.index)" />
    </g>
    </Transition>
    <!-- Bending a curve: a handle on each point, a ghost one in the middle of each piece (where a new point goes). -->
    <Transition name="board-edge-handles">
    <g v-if="bendable" class="board-edge-handles nodrag nopan" data-board-edge-points>
      <circle v-for="ghost in ghosts" :key="`g${ghost.index}`" :cx="ghost.x" :cy="ghost.y" r="4" class="board-edge-handle is-ghost" :tabindex="stop === ghost.index ? 0 : -1" role="button"
        :aria-label="t.edge.addPoint(ghost.index + 1)" data-board-edge-ghost
        @pointerdown="bendAt($event, { x: ghost.x, y: ghost.y })" @keydown.enter.prevent.stop="addPoint(ghost)" @keydown.space.prevent.stop="addPoint(ghost)"
        @keydown.page-down.prevent.stop="rove(1)" @keydown.page-up.prevent.stop="rove(-1)" />
      <circle v-for="(point, order) in points" :key="point.index" :cx="point.x" :cy="point.y" r="6" class="board-edge-handle is-point" :tabindex="stop === ghosts.length + order ? 0 : -1" role="button"
        :aria-label="t.edge.point(order + 1, Math.round(point.x), Math.round(point.y))" :aria-description="t.edge.pointHelp" data-board-edge-point
        @pointerdown="dragPoint($event, point.index)" @dblclick.stop="removePoint(point.index)" @keydown.page-down.prevent.stop="rove(1)" @keydown.page-up.prevent.stop="rove(-1)"
        @keydown="nudgePoint($event, point.index)" />
    </g>
    </Transition>
    <!-- Over the handles: a press on an end always takes the end (reconnecting), never the segment beside it. -->
    <circle v-for="dot in endDots" :key="dot.type" :cx="dot.x" :cy="dot.y" r="5" class="board-edge-end" :class="{ 'is-grabbed': !!routed }" aria-hidden="true" :data-board-edge-end="dot.type"
      @mousedown="grabEnd($event, dot.type)" />
  </g>
  <!-- One layer for what sits over the line, only while there is any: an SVG of its own whose HTML goes to the board's label layer, as
       Vue Flow's EdgeLabelRenderer does (which looked that layer up in the page on each of its renders: 200 ms of a select all). -->
  <svg v-if="merged || labelShown || editing || popoverShown"><foreignObject width="0" height="0"><Teleport :to="ctx.labelLayer.value" :disabled="!ctx.labelLayer.value">
    <div v-if="merged" class="board-edge-count nodrag nopan" :style="{ transform: `translate(-50%, -50%) translate(${geometry[1]}px, ${geometry[2]}px)` }" data-board-edge-count>{{ merged }}</div>
    <!-- The anchor holds the place; the popover inside it animates. -->
    <div v-if="popoverShown" class="board-edge-popover-anchor" :style="{ transform: `translate(${geometry[1]}px, ${geometry[2]}px)` }">
      <Transition name="board-edge-popover" appear @after-leave="popoverShown = popover">
        <div v-if="popover" class="board-edge-popover" role="tooltip" data-board-edge-popover>
          <strong>{{ merged ? t.edge.merged(merged) : t.edge.connector }}</strong>
          <span v-if="state" class="board-edge-state" :data-state="state">{{ stateLabels[state] }}</span>
          <BoardMarkdown v-if="label" class="board-edge-popover-label" :text="label" inline :aria-label="t.edge.label" />
        </div>
      </Transition>
    </div>
    <Transition name="board-edge-label" @after-leave="labelShown = !!label || editing">
    <div v-if="label || editing || recorded" ref="labelBox" class="board-edge-label nodrag nopan" :class="{ 'is-selected': selected, 'is-slidable': slidable && !editing }" v-bind="colorAttributes(data.item.color)"
      :style="{ transform: `translate(-50%, -50%) translate(${geometry[1]}px, ${geometry[2]}px)` }"
      :data-board-edge-label="id" :data-highlight="mark" :tabindex="placeable ? 0 : undefined" :role="placeable ? 'slider' : undefined"
      :aria-label="placeable ? t.edge.labelPlace : undefined" :aria-valuenow="placeable ? Math.round(labelPlace * 100) : undefined"
      aria-valuemin="5" aria-valuemax="95" @pointerdown="slideLabel" @click.stop="pick" @dblclick.stop="ctx.startEdit(id)" @keydown="nudgeLabel">
      <BoardText :id="id" :editing="editing" :binding="binding" :text="label" editor-class="board-edge-field" inline :placeholder="t.edge.placeholder" :aria-label="t.edge.label" />
    </div>
    </Transition>
  </Teleport></foreignObject></svg>
</template>

<style>
.board-edge { --board-edge: var(--appearance-ink, var(--muted)); }
/* White and black mirror in a dark theme, as their swatches and cards do: white from the surface (a pale grey on a light board, where
   white would vanish; a dim one on a dark board), black the text colour. A white drawn from the text there was the black one. */
.board-edge[data-board-color="white"] { --board-edge: color-mix(in oklab, var(--muted) 45%, var(--surface)); }
.board-edge[data-board-color="black"] { --board-edge: var(--text); }
.board-edge-hit { fill: none; stroke: transparent; stroke-width: 20; }
.board-edge-line { fill: none; stroke: var(--board-edge); stroke-width: 2; transition: stroke var(--atlas-motion-fast) var(--atlas-ease-out); }
.board-edge[data-dash="dashed"] .board-edge-line { stroke-dasharray: 8 6; }
/* Thickness (quick styles): the arrowheads follow, their size is in stroke widths. */
.board-edge[data-thickness="s"] .board-edge-line { stroke-width: 1.25; }
.board-edge[data-thickness="l"] .board-edge-line { stroke-width: 3.5; }
.board-edge[data-thickness="l"].is-selected .board-edge-line { stroke-width: 4; }
/* A connector animated on purpose flows in its own colour, more visibly than the hint of a live state. */
/* Its dashes repeat every 11 px as the hint's do: the loop (atlas-dash-flow) moves whole periods, so it never jumps back. */
.board-edge[data-animated] .board-edge-flow { stroke: var(--board-edge); stroke-width: 2.5; stroke-dasharray: 3 8; opacity: 1; }
.board-edge[data-animated] .board-edge-line { stroke-opacity: .45; }
.board-edge[data-animated][data-thickness="l"] .board-edge-flow { stroke-width: 4; }
/* Selected or focused, the line keeps its own colour (the one just picked; Vue Flow paints it grey, style.css). */
.vue-flow__edge:is(.selected, :focus, :focus-visible) .board-edge .board-edge-line { stroke: var(--board-edge); }
.board-edge.is-selected .board-edge-line { stroke-width: 2.5; }
/* Selected: a pale accent band under the line, which reads beside a dark line as well as a light one. */
.board-edge-halo { fill: none; stroke: var(--accent); stroke-opacity: .28; stroke-width: 9; stroke-linecap: round; stroke-linejoin: round; pointer-events: none;
  animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
.board-edge[data-thickness="l"] .board-edge-halo { stroke-width: 12; }
/* Focused from the keyboard: the outline of AGENTS.md around the line (2 px accent, 2 px off it), never animated, over the band. */
.board-edge-focus { display: none; }
.vue-flow__edge:focus-visible .board-edge-focus { display: inline; }
.board-edge-focus path { fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.board-edge-focus-ring { stroke: var(--accent); }
.board-edge-focus-gap { stroke: var(--board-surface); }
.board-edge .board-edge-focus-ring { stroke-width: 11; }
.board-edge .board-edge-focus-gap { stroke-width: 7; }
.board-edge[data-thickness="l"] .board-edge-focus-ring { stroke-width: 12; }
.board-edge[data-thickness="l"] .board-edge-focus-gap { stroke-width: 8; }
/* State colours (objects spec §5.3), then the neighbour highlighting over them; the arrowheads follow --board-edge. */
.board-edge[data-state="waiting"] { --board-edge: var(--warning); }
.board-edge[data-state="done"] { --board-edge: var(--success); }
.board-edge[data-state="blocked"] { --board-edge: var(--error); }
.board-edge:is([data-highlight="up"], [data-highlight="path"]) { --board-edge: var(--accent); }
.board-edge[data-highlight="down"] { --board-edge: var(--warning); }
.board-edge { transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
.board-canvas[data-highlighting] :is(.board-edge, .board-edge-label):not([data-highlight]) { opacity: var(--board-dim-edge, .18); }
.board-edge:is([data-highlight="up"], [data-highlight="down"], [data-highlight="path"]) .board-edge-line { stroke-width: 2.5; }
.board-edge[data-merged] .board-edge-line { stroke-width: 2.5; }
/* A merged edge appears as its group collapses: it fades in while the members tuck into the card. */
.board-edge[data-merged] { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
/* The flow: short dashes along the line in its direction, over the line in its own colour. They travel only while the connector is
   looked at (hovered, focused, selected, highlighted) or animated on purpose: dozens of waiting or blocked ones moving at once repainted
   the whole board on every frame. */
.board-edge-flow { fill: none; stroke: var(--surface); stroke-width: 1.5; stroke-linecap: round; stroke-dasharray: 2 9; opacity: .9; pointer-events: none;
  animation: atlas-dash-flow var(--atlas-motion-loop) var(--atlas-ease-linear) infinite paused; }
.board-edge:is(.is-selected, [data-highlight], [data-animated]) .board-edge-flow, .vue-flow__edge:is(:hover, :focus-visible) .board-edge-flow { animation-play-state: running; }
.board-edge.is-backward .board-edge-flow { animation-direction: reverse; }
@media (prefers-reduced-motion: reduce) { .board-edge-flow { animation: none; } }
[data-atlas-reduced-motion] .board-edge-flow { animation: none; }
.board-edge-count { position: absolute; min-width: 22px; padding: 1px 7px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--text);
  font-size: 12px; font-weight: 600; text-align: center; pointer-events: none; animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.board-edge-popover-anchor { position: absolute; z-index: 10; width: 0; height: 0; pointer-events: none; }
.board-edge-popover { position: absolute; bottom: 14px; left: 0; translate: -50% 0; display: flex; flex-direction: column; gap: 4px; max-width: 260px; padding: 8px 10px; border: 1px solid var(--line);
  border-radius: var(--atlas-radius-md); background: var(--surface); box-shadow: var(--refresh-card-shadow-hover); color: var(--text); font-size: 12px; pointer-events: none; }
.board-edge-popover strong { font-weight: 600; }
.board-edge-state { align-self: flex-start; padding: 0 6px; border-radius: 6px; font-weight: 600; }
.board-edge-state[data-state="waiting"] { background: var(--warning-bg); color: var(--warning); }
.board-edge-state[data-state="done"] { background: var(--success-bg); color: var(--success); }
.board-edge-state[data-state="blocked"] { background: var(--error-bg); color: var(--error); }
.board-edge-popover-label { overflow: hidden; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
.board-edge-popover-enter-active { animation: atlas-menu-in-top var(--atlas-motion-menu) var(--atlas-ease-out) both; }
.board-edge-label-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-out) both; pointer-events: none; }
.board-edge-popover-leave-active { animation: st-fade-out var(--atlas-motion-surface) var(--atlas-ease-out) both; }
/* The shared arrowhead takes the stroke of the line it ends (its colour, state, highlight or selection). */
.board-edge-arrow { fill: var(--muted); fill: context-stroke; }
/* As wide as its text (the label layer has no width of its own), wrapped between words at its widest; the surface masks the line. */
.board-edge-label { position: absolute; width: max-content; max-width: 240px; padding: 2px 8px; border: 1px solid var(--board-edge-label-line, var(--line)); border-radius: 6px;
  background: var(--surface); color: var(--text); font-size: 12px; line-height: 1.4; text-align: center; pointer-events: all; cursor: default;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
/* A label takes its text's width, which the page's editor gives none: its body is a size container (tables.css, the tables' container
   queries) and its blocks are skipped off screen (content.css, content-visibility), both 0 wide to a box sized by its content, so the
   label was its padding and its text a letter a line. Its text breaks between words (a card's breaks anywhere, in its narrow column). */
.board-edge-label .board-text.board-text.md-editor.paper .editor-body { container-type: normal; overflow-wrap: break-word; }
.board-edge-label .board-text.board-text.md-editor.paper .editor-body .ProseMirror > * { content-visibility: visible; }
.board-edge-label[data-board-color] { --board-edge-label-line: color-mix(in oklab, var(--appearance-ink, var(--muted)) 55%, var(--line)); }
.board-edge-label[data-board-color="black"] { --board-edge-label-line: color-mix(in oklab, var(--text) 55%, var(--line)); }
.board-edge-label.is-selected { border-color: var(--accent); }
/* An empty label being written has room for its placeholder; one with text keeps its width as editing starts. */
/* Over the editor's own min-width: 0 (BoardTextEditor), which is as specific. */
.board-edge-label .board-edge-field:has(.is-editor-empty) { min-width: 120px; }
/* Vue Flow's grab circle of an end takes the pointer in its whole radius (the canvas's edge-updater-radius); the dot in its middle shows it. */
.vue-flow__edge .vue-flow__edgeupdater { fill: transparent; stroke: transparent; cursor: grab; }
.board-edge-end { fill: var(--surface); stroke: var(--accent); stroke-width: 2; pointer-events: none; transform-box: fill-box; transform-origin: center;
  animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); transition: scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.vue-flow__edge.updating .board-edge-end { scale: 1.3; }
.board-canvas.is-readonly .board-edge-end { display: none; }
/* An elbow's dot sits at its own end (spread along the side or on a connection point) and hands a press on to Vue Flow's circle. */
.board-edge-end.is-grabbed { pointer-events: all; cursor: grab; }
/* While a connector's segment handles show, the wide grab circles of its ends would take the press of a handle near an end (its first
   or last segment) and reconnect the line: the end dots alone take an end then, as an elbow's dot does anyway. */
.vue-flow__edge:has(.board-edge-handles) .vue-flow__edgeupdater { pointer-events: none; }
/* Routing by hand: the segments take the pointer along the line, the handles sit over its middles (nothing moves on hover). */
.board-edge-handles { animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
/* Deselected, the handles fade out as they faded in. */
.board-edge-handles-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-out) both; pointer-events: none; }
.board-edge-segment { stroke: transparent; stroke-width: 14; pointer-events: stroke; }
.board-edge-segment.is-across, .board-edge-handle.is-across { cursor: ns-resize; }
.board-edge-segment.is-down, .board-edge-handle.is-down { cursor: ew-resize; }
/* The whole pill takes the pointer (Vue Flow's edges take only their stroke): a double-click on it splits, not the line below. */
.board-edge-handle { pointer-events: all; fill: var(--surface); stroke: var(--accent); stroke-width: 2; transition: fill var(--atlas-motion-fast) var(--atlas-ease-out); }
/* A finger needs more than the pill: on touch it grows from its middle (as the end grips do). */
@media (pointer: coarse) { .board-edge-handle { transform-box: fill-box; transform-origin: center; scale: 2; } }
.board-edge-handle:focus { outline: none; }
.board-edge-handle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.board-edge-label.is-slidable { cursor: grab; }
/* A selected curve is bent from anywhere on its line; a point is a round handle, the ghost of a new one a smaller, paler one. */
.board-edge-hit.is-bendable, .board-edge-line.is-bendable { cursor: grab; pointer-events: stroke; }
.board-edge-handle.is-point { cursor: grab; }
.board-edge-handle.is-ghost { cursor: copy; fill-opacity: .85; stroke-opacity: .55; }
@media (hover: hover) and (pointer: fine) {
  .board-edge-handle:hover { fill: var(--accent-soft); }
}
</style>
