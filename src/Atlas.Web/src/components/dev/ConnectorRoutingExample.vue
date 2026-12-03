<script setup lang="ts">
import { computed, reactive, ref, shallowReactive } from "vue";
import type { Geometry } from "../../boards/boardApi";
import { autoSides, sideMiddle } from "../../boards/boardFlow";
import { roundedPath, routeElbow, shiftPort, sideOffsets, simplify, type Point, type Port } from "../../boards/boardRoute";
import { isAcross, manualRoute, moveSegment, settle, snapSegment, splitSegment } from "../../boards/boardRouteManual";
import OptionPills from "../settings/OptionPills.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";
import { Button } from "../ui/button";

// Prototype of manual and smarter connector routing (boards/boardRouteManual.ts, routeElbow's `avoid`): plain SVG over sample cards,
// not the board, so the approach can be tried before it goes into BoardEdge. Nothing is saved.
type Card = Geometry & { id: string; label: string };
const start: Card[] = [
  { id: "a", label: "Zadání", x: 32, y: 48, width: 136, height: 64 },
  { id: "b", label: "Návrh", x: 304, y: 32, width: 136, height: 64 },
  { id: "c", label: "Vývoj", x: 304, y: 200, width: 136, height: 64 },
  { id: "d", label: "Test", x: 600, y: 112, width: 136, height: 64 },
  { id: "e", label: "Nasazení", x: 600, y: 320, width: 136, height: 64 },
  { id: "f", label: "Dokumentace", x: 32, y: 312, width: 160, height: 64 },
];
const links = [["a", "d"], ["a", "e"], ["a", "c"], ["b", "e"], ["c", "d"], ["f", "d"], ["f", "e"], ["b", "d"]].map(([source, target]) => ({ id: `${source}-${target}`, source: source!, target: target! }));
const cards = reactive(start.map(card => ({ ...card })));
/** Connectors routed by hand: their corners. Absent: routed automatically. */
const manual = shallowReactive(new Map<string, Point[]>());
const mode = ref("smart");
/** Every connector's two ends at the middle of their facing sides, spread along a side they share in the smarter mode. */
const ports = computed(() => {
  const ends = new Map(links.map(link => {
    const source = cardOf(link.source), target = cardOf(link.target), [fromSide, toSide] = autoSides(source, target);
    return [link.id, [{ ...sideMiddle(source, fromSide), side: fromSide }, { ...sideMiddle(target, toSide), side: toSide }] as [Port, Port]];
  }));
  if (mode.value !== "smart") return ends;
  const length = (card: Card, port: Port) => (port.side === "top" || port.side === "bottom" ? card.width : card.height);
  const offsets = sideOffsets(links.flatMap(link => {
    const [from, to] = ends.get(link.id)!, source = cardOf(link.source), target = cardOf(link.target);
    return [{ key: `${link.id}>`, card: link.source, side: from.side, length: length(source, from), toward: to },
      { key: `${link.id}<`, card: link.target, side: to.side, length: length(target, to), toward: from }];
  }));
  return new Map([...ends].map(([id, [from, to]]) => [id, [shiftPort(from, offsets.get(`${id}>`) ?? 0), shiftPort(to, offsets.get(`${id}<`) ?? 0)] as [Port, Port]]));
});
const selected = ref<string>();

const cardOf = (id: string) => cards.find(card => card.id === id)!;
const labelOf = (link: { source: string; target: string }) => `${cardOf(link.source).label} → ${cardOf(link.target).label}`;
/** Every connector's ports and route. The smarter mode routes them one after another, each avoiding the ones before (hand-routed first). */
const routes = computed(() => {
  const ordered = [...links].sort((p, q) => Number(manual.has(q.id)) - Number(manual.has(p.id)));
  const drawn: Point[][] = [], result = new Map<string, { from: Port; to: Port; points: Point[] }>();
  for (const link of ordered) {
    const [from, to] = ports.value.get(link.id)!;
    const corners = manual.get(link.id);
    const points = corners ? manualRoute(from, to, corners) : routeElbow(from, to, cards, mode.value === "smart" ? { avoid: drawn } : {});
    drawn.push(simplify(points));
    result.set(link.id, { from, to, points });
  }
  return result;
});
/** The segments of the selected connector with their handles' places; none for a doubled corner (a split not dragged yet). */
const handles = computed(() => {
  const route = selected.value && routes.value.get(selected.value);
  if (!route) return [];
  return route.points.slice(1).map((b, index) => {
    const a = route.points[index]!;
    return { index, a, b, across: isAcross(route.points, index), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: Math.abs(b.x - a.x) + Math.abs(b.y - a.y) };
  }).filter(handle => handle.length > 0);
});
/** How much the connectors run on top of each other and how often they cross: what the smarter mode lowers. */
const tangles = computed(() => {
  const all = [...routes.value.values()].map(route => { const points = simplify(route.points); return points.slice(1).map((b, i) => [points[i]!, b] as const); });
  let overlap = 0, crossings = 0;
  all.forEach((one, i) => all.slice(i + 1).forEach(other => one.forEach(([p, q]) => other.forEach(([r, s]) => {
    const [x1, x2, y1, y2] = [Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.y, q.y), Math.max(p.y, q.y)];
    const [u1, u2, v1, v2] = [Math.min(r.x, s.x), Math.max(r.x, s.x), Math.min(r.y, s.y), Math.max(r.y, s.y)];
    if (y1 === y2 && v1 === v2 && y1 === v1) overlap += Math.max(0, Math.min(x2, u2) - Math.max(x1, u1));
    else if (x1 === x2 && u1 === u2 && x1 === u1) overlap += Math.max(0, Math.min(y2, v2) - Math.max(y1, v1));
    else if (u1 > x1 && u1 < x2 && y1 > v1 && y1 < v2 && u1 === u2 && y1 === y2) crossings++;
    else if (x1 > u1 && x1 < u2 && v1 > y1 && v1 < y2 && x1 === x2 && v1 === v2) crossings++;
  }))));
  return { overlap: Math.round(overlap), crossings };
});

const svg = ref<SVGSVGElement>();
const toBoard = (event: PointerEvent | MouseEvent): Point => {
  const matrix = svg.value!.getScreenCTM()!.inverse(), p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
  return { x: p.x, y: p.y };
};
/**
 * One pointer drag: a card or a segment, followed until the pointer is released. The board holds the capture, not the pressed
 * handle: a route's segments renumber while one is dragged (a stub appears at the port), so the handle under the pointer can be
 * removed mid-drag and would take the capture and the drag with it.
 */
function drag(event: PointerEvent, move: (by: Point) => void, end?: () => void) {
  if (event.button !== 0) return;
  const from = toBoard(event), board = svg.value!;
  board.setPointerCapture(event.pointerId);
  const onMove = (next: PointerEvent) => { if (next.pointerId !== event.pointerId) return; const at = toBoard(next); move({ x: at.x - from.x, y: at.y - from.y }); };
  const onEnd = (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    board.removeEventListener("pointermove", onMove);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) board.removeEventListener(type, onEnd);
    end?.();
  };
  board.addEventListener("pointermove", onMove);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) board.addEventListener(type, onEnd);
}
const snap = (value: number) => Math.round(value / 8) * 8;
function dragCard(event: PointerEvent, card: Card) {
  const { x, y } = card;
  drag(event, by => { card.x = snap(x + by.x); card.y = snap(y + by.y); });
}
/** Drags segment `index` of the selected connector across itself: an automatic route becomes a hand-routed one at the first move. */
function dragSegment(event: PointerEvent, index: number) {
  const id = selected.value!, { from, to, points } = routes.value.get(id)!;
  const key = isAcross(points, index) ? "y" : "x", value = points[index]![key];
  drag(event, by => manual.set(id, moveSegment(points, index, snapSegment(points, index, value + by[key]))),
    () => { const corners = manual.get(id); if (corners) manual.set(id, settle(from, to, corners)); });
}
function split(event: MouseEvent, index: number) {
  const id = selected.value!, { points } = routes.value.get(id)!;
  manual.set(id, splitSegment(points, index, toBoard(event)));
}
/** Arrow keys move a focused handle by one grid step across its segment. */
function nudge(event: KeyboardEvent, index: number) {
  const id = selected.value!, { from, to, points } = routes.value.get(id)!, across = isAcross(points, index);
  const by = { ArrowUp: across ? -8 : 0, ArrowDown: across ? 8 : 0, ArrowLeft: across ? 0 : -8, ArrowRight: across ? 0 : 8 }[event.key];
  if (!by) return;
  event.preventDefault();
  manual.set(id, settle(from, to, moveSegment(points, index, points[index]![across ? "y" : "x"] + by)));
}
const resetSelected = () => { if (selected.value) manual.delete(selected.value); };
function resetAll() {
  manual.clear();
  cards.forEach((card, index) => Object.assign(card, start[index]));
  selected.value = undefined;
}
</script>

<template>
  <SettingsPage title="Prototyp: Vedení spojnic" description="Ruční úprava lomené spojnice jako v PowerPointu a chytřejší výchozí vedení, které se vyhýbá ostatním spojnicím. Ukázka nad vzorovými kartami, ne skutečná tabule; nic se neukládá.">
    <SettingsSection title="Vyzkoušejte" description="Klikněte na spojnici: na každém úseku se objeví úchyt. Úsek táhněte kolmo (myší nebo šipkami na úchytu), trasa zůstane v pravých úhlech. Dvojklik úsek rozdělí, takže se dá posunout jen jeho část. Úsek přitažený do řady se sousedním s ním splyne. Karty jdou přetáhnout; ručně vedená spojnice si nechá své úseky a ke kartě se jen dopojí.">
      <div class="routing-toolbar">
        <OptionPills v-model="mode" label="Výchozí vedení" segmented :options="[{ value: 'plain', label: 'Jako dnes' }, { value: 'smart', label: 'Vyhýbá se spojnicím' }]" />
        <div class="routing-actions">
          <Button type="button" variant="outline" :disabled="!selected || !manual.has(selected)" data-routing-reset @click="resetSelected">Automatické vedení</Button>
          <Button type="button" variant="ghost" @click="resetAll">Obnovit ukázku</Button>
        </div>
      </div>
      <p class="routing-status" aria-live="polite">
        <span>Souběh spojnic {{ tangles.overlap }} px · křížení {{ tangles.crossings }}</span>
        <span v-if="selected">Vybraná: {{ labelOf(links.find(link => link.id === selected)!) }} · {{ manual.has(selected) ? "vedená ručně" : "automaticky" }}</span>
      </p>
      <div class="routing-stage">
        <svg ref="svg" class="routing-board" viewBox="0 0 768 416" role="group" aria-label="Ukázková tabule se spojnicemi" @pointerdown.self="selected = undefined" @keydown.esc="selected = undefined">
          <defs>
            <pattern id="routing-dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="routing-dot" /></pattern>
            <marker id="routing-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" markerUnits="strokeWidth" orient="auto-start-reverse">
              <path d="M0 0 10 5 0 10z" class="routing-arrow" />
            </marker>
          </defs>
          <rect width="768" height="416" fill="url(#routing-dots)" pointer-events="none" />
          <g v-for="card in cards" :key="card.id" class="routing-card" :data-routing-card="card.id" @pointerdown="dragCard($event, card)">
            <rect :x="card.x" :y="card.y" :width="card.width" :height="card.height" rx="10" />
            <text :x="card.x + card.width / 2" :y="card.y + card.height / 2" dominant-baseline="central" text-anchor="middle">{{ card.label }}</text>
          </g>
          <g v-for="link in links" :key="link.id" class="routing-edge" :class="{ 'is-selected': selected === link.id, 'is-manual': manual.has(link.id) }"
            tabindex="0" role="button" :aria-pressed="selected === link.id" :aria-label="`Spojnice ${labelOf(link)}`" :data-routing-edge="link.id"
            @pointerdown="selected = link.id" @keydown.enter.prevent="selected = link.id">
            <path :d="roundedPath(simplify(routes.get(link.id)!.points), 12)" class="routing-edge-hit" />
            <path :d="roundedPath(simplify(routes.get(link.id)!.points), 12)" class="routing-edge-line" marker-end="url(#routing-arrow)" />
          </g>
          <g v-if="selected" :key="selected" class="routing-handles">
            <g v-for="handle in handles" :key="handle.index">
              <line :x1="handle.a.x" :y1="handle.a.y" :x2="handle.b.x" :y2="handle.b.y" class="routing-segment" :class="handle.across ? 'is-across' : 'is-down'"
                @pointerdown.stop="dragSegment($event, handle.index)" @dblclick="split($event, handle.index)" />
              <rect :x="handle.x - (handle.across ? 10 : 4)" :y="handle.y - (handle.across ? 4 : 10)" :width="handle.across ? 20 : 8" :height="handle.across ? 8 : 20" rx="4"
                class="routing-handle" :class="handle.across ? 'is-across' : 'is-down'" tabindex="0" role="slider" :aria-orientation="handle.across ? 'vertical' : 'horizontal'"
                :aria-valuenow="handle.across ? handle.y : handle.x" :aria-label="`Úsek ${handle.index + 1}, ${handle.across ? 'vodorovný' : 'svislý'}`" data-routing-handle
                @pointerdown.stop="dragSegment($event, handle.index)" @dblclick="split($event, handle.index)" @keydown="nudge($event, handle.index)" />
            </g>
          </g>
        </svg>
      </div>
    </SettingsSection>
    <SettingsSection title="Co ukázka ověřuje" description="Vybraný model a jeho dopad na tabuli.">
      <ul class="routing-notes">
        <li>Ručně vedená spojnice ukládá jen vnitřní rohy jako body tabule (<code>points</code>). Bez nich se vede automaticky; „Automatické vedení“ je smaže.</li>
        <li>Úsek u karty se táhne od svého výběžku: spojnice z karty vždy vychází kolmo a vznikne u ní schodek.</li>
        <li>„Vyhýbá se spojnicím“ rozestoupí konce, které sdílejí stranu karty (v pořadí, kam vedou, aby se nekřížily), a vede spojnice postupně, každou další mimo předchozí: souběh stojí víc než ohyb a vedle každého úseku je o 12 px dál volný pruh.</li>
      </ul>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.routing-toolbar { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 12px; }
.routing-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.routing-status { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 12px 0 8px; color: var(--muted); font-size: 13px; }
.routing-stage { border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--canvas); overflow: hidden; }
.routing-board { display: block; width: 100%; height: auto; touch-action: none; user-select: none; }
.routing-dot { fill: var(--line); }
.routing-card rect { fill: var(--surface); stroke: var(--line); stroke-width: 1.5; cursor: grab;
  transition: stroke var(--atlas-motion-fast) var(--atlas-ease-out), filter var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-card text { fill: var(--text); font-size: 14px; font-weight: 600; pointer-events: none; }
.routing-card:active rect { cursor: grabbing; }
.routing-edge { cursor: pointer; }
.routing-edge-hit { fill: none; stroke: transparent; stroke-width: 16; }
.routing-edge-line { fill: none; stroke: var(--muted); stroke-width: 2; pointer-events: none; transition: stroke var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-edge.is-manual .routing-edge-line { stroke: var(--text); }
.routing-edge.is-selected .routing-edge-line { stroke: var(--accent); stroke-width: 2.5; }
.routing-edge:focus, .routing-handle:focus { outline: none; }
.routing-edge:focus-visible, .routing-handle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.routing-arrow { fill: var(--muted); fill: context-stroke; }
.routing-handles { animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-segment { stroke: transparent; stroke-width: 14; }
.routing-segment.is-across, .routing-handle.is-across { cursor: ns-resize; }
.routing-segment.is-down, .routing-handle.is-down { cursor: ew-resize; }
.routing-handle { fill: var(--surface); stroke: var(--accent); stroke-width: 2; transition: fill var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-notes { display: grid; gap: 6px; margin: 0; padding-left: 20px; color: var(--muted); font-size: 14px; }
@media (hover: hover) and (pointer: fine) {
  .routing-card:hover rect { stroke: var(--accent); filter: drop-shadow(0 4px 10px rgb(0 0 0 / .08)); }
  .routing-edge:hover .routing-edge-line { stroke: var(--accent); }
  .routing-handle:hover { fill: var(--accent-soft); }
}
</style>
