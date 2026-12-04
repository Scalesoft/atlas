<script setup lang="ts">
import { computed, nextTick, reactive, ref, shallowReactive } from "vue";
import type { BoardSide, Geometry } from "../../boards/boardApi";
import { autoSides, sideMiddle } from "../../boards/boardFlow";
import { roundedPath, routeElbow, shiftPort, sideOffsets, simplify, type Point, type Port } from "../../boards/boardRoute";
import { fractionAlong, isAcross, manualRoute, moveSegment, pointAlong, settle, snapSegment, splitSegment } from "../../boards/boardRouteManual";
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
/**
 * Ends placed by hand, keyed `<id>>` (start) and `<id><` (end): a side and a place along it (0 and 1 are the corners, the side's
 * direction out of them). Absent: the end faces the other card. On the board these are `fromSide`/`toSide` with a place to add.
 */
type End = { side: BoardSide; at: number };
// Two ends on one connection point make a fork (a tree: one parent, its children on one level): the trunk is shared on purpose.
const forkPins: [string, End][] = [["b-d>", { side: "right", at: 0.5 }], ["b-e>", { side: "right", at: 0.5 }]];
const pinned = shallowReactive(new Map<string, End>(forkPins));
/** Connector labels and where along the route they sit (a fraction of its length, so they stay on the line as it changes). */
const texts = reactive(new Map<string, { text: string; at: number }>([["a-d", { text: "Schváleno", at: 0.5 }], ["c-d", { text: "Build", at: 0.5 }]]));
const mode = ref("smart");
const SIDES: BoardSide[] = ["top", "right", "bottom", "left"];
const PLACES = [0, 0.25, 0.5, 0.75, 1];
function pointOn(card: Geometry, { side, at }: End): Port {
  if (side === "top" || side === "bottom") return { x: card.x + card.width * at, y: side === "top" ? card.y : card.y + card.height, side };
  return { x: side === "left" ? card.x : card.x + card.width, y: card.y + card.height * at, side };
}
/** The connection point of a card nearest to `p`: the nearest side, a quarter step along it (corners included). */
function nearestEnd(card: Geometry, p: Point): End {
  return SIDES.map(side => {
    const horizontal = side === "top" || side === "bottom";
    const exact = Math.min(1, Math.max(0, horizontal ? (p.x - card.x) / card.width : (p.y - card.y) / card.height));
    const q = pointOn(card, { side, at: exact });
    return { side, at: Math.round(exact * 4) / 4, distance: Math.hypot(q.x - p.x, q.y - p.y) };
  }).reduce((best, next) => (next.distance < best.distance ? next : best));
}
const SIDE_NAMES: Record<BoardSide, string> = { top: "nahoře", right: "vpravo", bottom: "dole", left: "vlevo" };
const describeEnd = ({ side, at }: End) => `${SIDE_NAMES[side]}, ${at === 0 || at === 1 ? "v rohu" : at === 0.5 ? "uprostřed" : "mimo střed"}`;
/** Every connector's two ends: placed by hand, else at the middle of their facing sides, spread along a side they share in the smarter mode. */
const ports = computed(() => {
  const ends = new Map(links.map(link => {
    const source = cardOf(link.source), target = cardOf(link.target), [fromSide, toSide] = autoSides(source, target);
    const start = pinned.get(`${link.id}>`), end = pinned.get(`${link.id}<`);
    return [link.id, [start ? pointOn(source, start) : { ...sideMiddle(source, fromSide), side: fromSide },
      end ? pointOn(target, end) : { ...sideMiddle(target, toSide), side: toSide }] as [Port, Port]];
  }));
  if (mode.value !== "smart") return ends;
  const length = (card: Card, port: Port) => (port.side === "top" || port.side === "bottom" ? card.width : card.height);
  const offsets = sideOffsets(links.flatMap(link => {
    const [from, to] = ends.get(link.id)!, source = cardOf(link.source), target = cardOf(link.target);
    return [{ key: `${link.id}>`, card: link.source, side: from.side, length: length(source, from), toward: to },
      { key: `${link.id}<`, card: link.target, side: to.side, length: length(target, to), toward: from }];
  }).filter(end => !pinned.has(end.key)));
  return new Map([...ends].map(([id, [from, to]]) => [id, [shiftPort(from, offsets.get(`${id}>`) ?? 0), shiftPort(to, offsets.get(`${id}<`) ?? 0)] as [Port, Port]]));
});
const selected = ref<string>();

const cardOf = (id: string) => cards.find(card => card.id === id)!;
const labelOf = (link: { source: string; target: string }) => `${cardOf(link.source).label} → ${cardOf(link.target).label}`;
/**
 * Every connector's ports and route. The smarter mode routes them one after another, each avoiding the ones before (hand-routed
 * first), except those leaving or reaching the same point: those are a fork and share their trunk.
 */
const routes = computed(() => {
  const ordered = [...links].sort((p, q) => Number(manual.has(q.id)) - Number(manual.has(p.id)));
  const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
  const drawn: { from: Port; to: Port; points: Point[] }[] = [], result = new Map<string, { from: Port; to: Port; points: Point[] }>();
  for (const link of ordered) {
    const [from, to] = ports.value.get(link.id)!;
    const corners = manual.get(link.id);
    const fork = (other: (typeof drawn)[number]) => same(other.from, from) || same(other.to, to);
    const avoid = drawn.filter(other => !fork(other)).map(other => other.points), follow = drawn.filter(fork).map(other => other.points);
    const points = corners ? manualRoute(from, to, corners) : routeElbow(from, to, cards, mode.value === "smart" ? { avoid, follow } : {});
    drawn.push({ from, to, points: simplify(points) });
    result.set(link.id, { from, to, points });
  }
  return result;
});
/** The selected connector's two ends, to drag to another connection point of their card. */
const ends = computed(() => {
  const id = selected.value, route = id && routes.value.get(id), link = id && links.find(one => one.id === id);
  if (!route || !link) return [];
  return [{ key: `${id}>`, card: link.source, port: route.from, name: "Začátek" }, { key: `${id}<`, card: link.target, port: route.to, name: "Konec" }];
});
/** The connection points shown while an end is dragged: every quarter of every side of its card, corners once. */
const endDrag = ref<{ key: string; card: string }>();
const sites = computed(() => {
  if (!endDrag.value) return [];
  const card = cardOf(endDrag.value.card), current = pinned.get(endDrag.value.key);
  const seen = new Set<string>();
  return SIDES.flatMap(side => PLACES.map(at => ({ at, ...pointOn(card, { side, at }) })))
    .filter(site => !seen.has(`${site.x},${site.y}`) && !!seen.add(`${site.x},${site.y}`))
    .map(site => ({ ...site, current: !!current && pointOn(card, current).x === site.x && pointOn(card, current).y === site.y }));
});
const editing = ref<string>(), draft = ref(""), field = ref<HTMLInputElement[]>();
/** The labels with their place on the route; one being written shows its field there instead. */
const labels = computed(() => links.flatMap(link => {
  const entry = texts.get(link.id), route = routes.value.get(link.id)!;
  if (!entry || (!entry.text && editing.value !== link.id)) return [];
  const at = pointAlong(simplify(route.points), entry.at);
  return [{ id: link.id, text: entry.text, x: at.x, y: at.y, width: Math.max(48, entry.text.length * 7 + 20) }];
}));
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
  const all = [...routes.value.values()].map(route => {
    const points = simplify(route.points);
    return { from: route.from, to: route.to, segments: points.slice(1).map((b, i) => [points[i]!, b] as const) };
  });
  const fork = (a: (typeof all)[number], b: (typeof all)[number]) => (a.from.x === b.from.x && a.from.y === b.from.y) || (a.to.x === b.to.x && a.to.y === b.to.y);
  let overlap = 0, crossings = 0;
  // A fork's shared trunk is meant, not a tangle.
  all.forEach((one, i) => all.slice(i + 1).filter(other => !fork(one, other)).forEach(other => one.segments.forEach(([p, q]) => other.segments.forEach(([r, s]) => {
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
 * removed mid-drag and would take the capture and the drag with it. It captures at the first move, so a double-click still reaches
 * what was pressed (a captured pointer's click goes to the board).
 */
function drag(event: PointerEvent, move: (by: Point) => void, end?: () => void) {
  if (event.button !== 0) return;
  const from = toBoard(event), board = svg.value!;
  const onMove = (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    if (!board.hasPointerCapture(next.pointerId)) board.setPointerCapture(next.pointerId);
    const at = toBoard(next);
    move({ x: at.x - from.x, y: at.y - from.y });
  };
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
/** Drags an end around its card: it snaps to the nearest connection point, the card's points showing meanwhile. */
function dragEnd(event: PointerEvent, end: { key: string; card: string }) {
  const start = toBoard(event);
  endDrag.value = end;
  drag(event, by => pinned.set(end.key, nearestEnd(cardOf(end.card), { x: start.x + by.x, y: start.y + by.y })), () => (endDrag.value = undefined));
}
/** Arrow keys put a focused end on that side of its card, in the middle. */
function nudgeEnd(event: KeyboardEvent, key: string) {
  const side = ({ ArrowUp: "top", ArrowRight: "right", ArrowDown: "bottom", ArrowLeft: "left" } as const)[event.key as "ArrowUp"];
  if (!side) return;
  event.preventDefault();
  pinned.set(key, { side, at: 0.5 });
}
/** Writes the label of connector `id`; a new one goes where the line was double-clicked. */
async function edit(id: string, event?: MouseEvent) {
  selected.value = id;
  const entry = texts.get(id), route = routes.value.get(id)!;
  if (!entry) texts.set(id, { text: "", at: event ? fractionAlong(simplify(route.points), toBoard(event)) : 0.5 });
  draft.value = entry?.text ?? "";
  editing.value = id;
  await nextTick();
  field.value?.[0]?.focus();
  field.value?.[0]?.select();
}
function finishEdit(keep: boolean) {
  const id = editing.value;
  if (!id) return;
  editing.value = undefined;
  const text = keep ? draft.value.trim() : texts.get(id)!.text;
  if (text) texts.get(id)!.text = text;
  else texts.delete(id);
}
/** Drags a label along its route: it stays where it is put as the route changes. */
function dragLabel(event: PointerEvent, id: string) {
  selected.value = id;
  const start = toBoard(event), entry = texts.get(id)!;
  drag(event, by => { entry.at = Math.min(0.95, Math.max(0.05, fractionAlong(simplify(routes.value.get(id)!.points), { x: start.x + by.x, y: start.y + by.y }))); });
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
const custom = (id: string) => manual.has(id) || pinned.has(`${id}>`) || pinned.has(`${id}<`);
function resetSelected() {
  const id = selected.value;
  if (!id) return;
  manual.delete(id);
  pinned.delete(`${id}>`);
  pinned.delete(`${id}<`);
}
function resetAll() {
  manual.clear();
  pinned.clear();
  forkPins.forEach(([key, end]) => pinned.set(key, end));
  texts.clear();
  texts.set("a-d", { text: "Schváleno", at: 0.5 }).set("c-d", { text: "Build", at: 0.5 });
  cards.forEach((card, index) => Object.assign(card, start[index]));
  selected.value = undefined;
}
</script>

<template>
  <SettingsPage title="Prototyp: Vedení spojnic" description="Ruční úprava lomené spojnice jako v PowerPointu a chytřejší výchozí vedení, které se vyhýbá ostatním spojnicím. Ukázka nad vzorovými kartami, ne skutečná tabule; nic se neukládá.">
    <SettingsSection title="Vyzkoušejte" description="Klikněte na spojnici: na každém úseku se objeví úchyt a na koncích kolečka. Úsek táhněte kolmo (myší nebo šipkami), trasa zůstane v pravých úhlech; dvojklik na úchyt úsek rozdělí. Kolečko konce přetáhněte na jiný bod napojení karty (strany, čtvrtiny, rohy; šipky zvolí stranu, dvojklik vrátí automatický). Dva konce na jednom bodě tvoří vidličku se společným kmenem. Dvojklik na čáru napíše popisek; popisek jde posunout po čáře.">
      <div class="routing-toolbar">
        <OptionPills v-model="mode" label="Výchozí vedení" segmented :options="[{ value: 'plain', label: 'Jako dnes' }, { value: 'smart', label: 'Vyhýbá se spojnicím' }]" />
        <div class="routing-actions">
          <Button type="button" variant="outline" :disabled="!selected || !custom(selected)" data-routing-reset @click="resetSelected">Automatické vedení</Button>
          <Button type="button" variant="ghost" @click="resetAll">Obnovit ukázku</Button>
        </div>
      </div>
      <p class="routing-status" aria-live="polite">
        <span>Souběh spojnic {{ tangles.overlap }} px · křížení {{ tangles.crossings }}</span>
        <span v-if="selected">Vybraná: {{ labelOf(links.find(link => link.id === selected)!) }} · {{ custom(selected) ? "upravená ručně" : "automaticky" }}</span>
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
          <g v-for="link in links" :key="link.id" class="routing-edge" :class="{ 'is-selected': selected === link.id, 'is-manual': custom(link.id) }"
            tabindex="0" role="button" :aria-pressed="selected === link.id" :aria-label="`Spojnice ${labelOf(link)}`" :data-routing-edge="link.id"
            @pointerdown="selected = link.id" @keydown.enter.prevent="selected = link.id" @keydown.f2.prevent="edit(link.id)" @dblclick="edit(link.id, $event)">
            <path :d="roundedPath(simplify(routes.get(link.id)!.points), 12)" class="routing-edge-hit" />
            <path :d="roundedPath(simplify(routes.get(link.id)!.points), 12)" class="routing-edge-line" marker-end="url(#routing-arrow)" />
          </g>
          <!-- The selected connector's segments to grab, under the labels (a label on a segment is dragged, not the segment), its handles over them. -->
          <g v-if="selected" :key="selected">
            <line v-for="handle in handles" :key="handle.index" :x1="handle.a.x" :y1="handle.a.y" :x2="handle.b.x" :y2="handle.b.y" class="routing-segment" :class="handle.across ? 'is-across' : 'is-down'"
              @pointerdown.stop="dragSegment($event, handle.index)" @dblclick.stop="edit(selected!, $event)" />
          </g>
          <g v-for="label in labels" :key="label.id" class="routing-label" :class="{ 'is-selected': selected === label.id }" :transform="`translate(${label.x} ${label.y})`" :data-routing-label="label.id">
            <foreignObject v-if="editing === label.id" x="-80" y="-14" width="160" height="28">
              <input ref="field" v-model="draft" class="routing-label-field" aria-label="Popisek spojnice" placeholder="Popisek" @keydown.enter.prevent="finishEdit(true)" @keydown.esc.prevent="finishEdit(false)" @blur="finishEdit(true)" />
            </foreignObject>
            <g v-else @pointerdown.stop="dragLabel($event, label.id)" @dblclick.stop="edit(label.id)">
              <rect :x="-label.width / 2" y="-11" :width="label.width" height="22" rx="6" />
              <text dominant-baseline="central" text-anchor="middle">{{ label.text }}</text>
            </g>
          </g>
          <g v-if="selected" :key="selected" class="routing-handles">
            <rect v-for="handle in handles" :key="handle.index" :x="handle.x - (handle.across ? 10 : 4)" :y="handle.y - (handle.across ? 4 : 10)" :width="handle.across ? 20 : 8" :height="handle.across ? 8 : 20" rx="4"
              class="routing-handle" :class="handle.across ? 'is-across' : 'is-down'" tabindex="0" role="slider" :aria-orientation="handle.across ? 'vertical' : 'horizontal'"
              :aria-valuenow="handle.across ? handle.y : handle.x" :aria-label="`Úsek ${handle.index + 1}, ${handle.across ? 'vodorovný' : 'svislý'}`" data-routing-handle
              @pointerdown.stop="dragSegment($event, handle.index)" @dblclick.stop="split($event, handle.index)" @keydown="nudge($event, handle.index)" />
            <circle v-for="site in sites" :key="`${site.x},${site.y}`" :cx="site.x" :cy="site.y" r="4" class="routing-site" :class="{ 'is-current': site.current }" />
            <circle v-for="end in ends" :key="end.key" :cx="end.port.x" :cy="end.port.y" r="6" class="routing-end" tabindex="0" role="button" data-routing-end
              :aria-label="`${end.name} spojnice: ${pinned.has(end.key) ? describeEnd(pinned.get(end.key)!) : 'automaticky'}. Táhněte na jiný bod napojení, šipky zvolí stranu, dvojklik vrátí automatický.`"
              @pointerdown.stop="dragEnd($event, end)" @dblclick.stop="pinned.delete(end.key)" @keydown="nudgeEnd($event, end.key)" />
          </g>
        </svg>
      </div>
    </SettingsSection>
    <SettingsSection title="Co ukázka ověřuje" description="Vybraný model a jeho dopad na tabuli.">
      <ul class="routing-notes">
        <li>Ručně vedená spojnice ukládá jen vnitřní rohy jako body tabule (<code>points</code>). Bez nich se vede automaticky; „Automatické vedení“ je smaže.</li>
        <li>Úsek u karty se táhne od svého výběžku: spojnice z karty vždy vychází kolmo a vznikne u ní schodek.</li>
        <li>Konec spojnice jde na kterýkoli bod napojení karty: strana a místo na ní (čtvrtiny, rohy). Na tabuli to jsou dnešní <code>fromSide</code>/<code>toSide</code> a k nim místo na straně.</li>
        <li>Dva konce na stejném bodě tvoří vidličku (strom: rodič a potomci na jedné úrovni): tyto spojnice se sobě nevyhýbají a sdílejí kmen. Návrh → Test a Návrh → Nasazení to ukazují.</li>
        <li>Popisek sedí na čáře v poměru délky trasy (<code>labelAt</code>), takže na ní zůstane i při změně trasy. Dvojklik na čáru ho napíše tam, kam se kliklo.</li>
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
.routing-label { animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-label rect { fill: var(--surface); stroke: var(--line); stroke-width: 1; cursor: grab; transition: stroke var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-label text { fill: var(--text); font-size: 12px; pointer-events: none; }
.routing-label.is-selected rect { stroke: var(--accent); }
.routing-label-field { box-sizing: border-box; width: 100%; height: 100%; padding: 2px 8px; border: 1px solid var(--accent); border-radius: 6px;
  background: var(--surface); color: var(--text); font: inherit; font-size: 12px; text-align: center; }
.routing-label-field:focus { outline: none; }
.routing-label-field:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.routing-end { fill: var(--accent); stroke: var(--surface); stroke-width: 2; cursor: move; }
.routing-end:focus { outline: none; }
.routing-end:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.routing-site { fill: var(--surface); stroke: var(--accent); stroke-width: 1.5; pointer-events: none; animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out);
  transition: fill var(--atlas-motion-fast) var(--atlas-ease-out); }
.routing-site.is-current { fill: var(--accent); }
.routing-notes { display: grid; gap: 6px; margin: 0; padding-left: 20px; color: var(--muted); font-size: 14px; }
@media (hover: hover) and (pointer: fine) {
  .routing-card:hover rect { stroke: var(--accent); filter: drop-shadow(0 4px 10px rgb(0 0 0 / .08)); }
  .routing-edge:hover .routing-edge-line { stroke: var(--accent); }
  .routing-handle:hover { fill: var(--accent-soft); }
  .routing-label:hover rect { stroke: var(--accent); }
}
</style>
