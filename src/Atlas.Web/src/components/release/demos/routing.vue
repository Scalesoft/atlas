<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from "vue";
import { createPointerGlide } from "../../../live/pointerGlide";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/components-release";
import { useDemoLoop, type At } from "./demoClock";

// Vedení čar na tabuli (5.4): elbow connectors between four cards. A hand drags the last card down and up again: its connectors are
// routed again as it moves, the ends on one side of a card spread out, and where two lines still cross the later one hops over.
const d = t.demos.routing;
const uid = useId();
const root = ref<HTMLElement>();
const svg = ref<SVGSVGElement>();
const hand = ref<{ $el: HTMLElement }>();
const resting = ref(false), fading = ref(false), pressed = ref(false), lifted = ref(false);
type Point = [number, number];
/** The board's units (viewBox 0 0 240 100): cards by their centre; the last one moves. */
const HOME: Point = [205, 50], LOW: Point = [214, 88], HIGH: Point = [205, 13];
const W = 25, H = 10;
const moving = ref<Point>([...HOME]);
const cards = computed<Point[]>(() => [[35, 50], [120, 22], [120, 78], moving.value]);
/** Connectors [from, to, the offset of their vertical run], drawn in this order: a later one hops over an earlier one. */
const EDGES: [number, number, number][] = [[0, 1, 0], [0, 2, 0], [1, 3, -5], [2, 3, 5]];

/** Where an edge leaves its card's right side and enters the other's left side: the ends on one side spread out. */
function ends(): [Point, Point][] {
  const side = (card: number, out: boolean) => EDGES.map((edge, index) => [edge, index] as const).filter(([edge]) => edge[out ? 0 : 1] === card);
  return EDGES.map((edge, index) => {
    const spread = (card: number, out: boolean) => {
      const list = side(card, out), at = list.findIndex(([, other]) => other === index), [x, y] = cards.value[card]!;
      return [x + (out ? W : -W), y + (at - (list.length - 1) / 2) * 7] as Point;
    };
    return [spread(edge[0], true), spread(edge[1], false)];
  });
}
/** An elbow route: across, down or up, across; around the cards' gap when the target is not to the right. */
function route([a, b]: [Point, Point], offset: number): Point[] {
  if (b[0] - a[0] >= 14) {
    const mx = (a[0] + b[0]) / 2 + offset;
    return [a, [mx, a[1]], [mx, b[1]], b];
  }
  const x1 = a[0] + 8, x2 = b[0] - 8, ym = (a[1] + b[1]) / 2;
  return [a, [x1, a[1]], [x1, ym], [x2, ym], [x2, b[1]], b];
}
const R = 3.2;
/** The paths, a later connector's horizontal run hopping over an earlier one's vertical run where they cross. */
const paths = computed(() => {
  const routes = ends().map((pair, index) => route(pair, EDGES[index]![2]));
  return routes.map((points, index) => {
    let d = `M${points[0]![0]} ${points[0]![1]}`;
    for (let s = 1; s < points.length; s++) {
      const [x0, y0] = points[s - 1]!, [x1, y1] = points[s]!;
      if (y0 === y1 && x0 !== x1) {
        const dir = Math.sign(x1 - x0);
        const hops = routes.slice(0, index).flatMap((other) => other.slice(1).flatMap((q, k) => {
          const p = other[k]!;
          return p[0] === q[0] && Math.min(p[1], q[1]) < y0 - 2 && Math.max(p[1], q[1]) > y0 + 2 && (p[0] - x0) * dir > R + 1 && (x1 - p[0]) * dir > R + 1 ? [p[0]] : [];
        })).sort((m, n) => (m - n) * dir);
        for (const x of hops) d += `L${x - R * dir} ${y0}A${R} ${R} 0 0 ${dir > 0 ? 1 : 0} ${x + R * dir} ${y0}`;
      }
      d += `L${x1} ${y1}`;
    }
    return d;
  });
});

/** The drawing's units of a point in the demo's box, and back. */
function px([x, y]: Point): Point {
  const matrix = svg.value!.getScreenCTM()!, box = root.value!.getBoundingClientRect(), point = new DOMPoint(x, y).matrixTransform(matrix);
  return [point.x - box.left, point.y - box.top];
}
function board(x: number, y: number): Point {
  const matrix = svg.value!.getScreenCTM()!.inverse(), box = root.value!.getBoundingClientRect(), point = new DOMPoint(x + box.left, y + box.top).matrixTransform(matrix);
  return [point.x, point.y];
}
// The dragged card follows the pointer frame by frame, on the same spring the pointer glides on.
const glide = createPointerGlide(() => root.value!, (element, x, y) => {
  element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  if (lifted.value) moving.value = board(x, y);
});
onBeforeUnmount(() => glide.stop());
function move(at: At, from: number, a: Point, b: Point, ms: number) {
  for (let s = 0; s <= ms; s += 40) {
    const k = s / ms, e = k * k * (3 - 2 * k), bow = Math.sin(Math.PI * k) * 6;
    at(from + s, () => glide.to(hand.value!.$el, a[0] + (b[0] - a[0]) * e - bow, a[1] + (b[1] - a[1]) * e));
  }
}
/** A hand takes the card at `a` and carries it to `b`. */
function drag(at: At, from: number, a: Point, b: Point, ms: number): number {
  at(from, () => { pressed.value = true; lifted.value = true; });
  at(from + 120, () => move(at, 0, px(a), px(b), ms));
  at(from + ms + 260, () => { pressed.value = false; lifted.value = false; moving.value = [...b]; });
  return from + ms + 260;
}

useDemoLoop(root, (at) => {
  const width = root.value!.clientWidth, height = root.value!.clientHeight;
  const out: Point = [width + 30, height * .7];
  at(0, () => { fading.value = true; lifted.value = false; moving.value = [...HOME]; glide.to(hand.value!.$el, ...out, true); });
  at(80, () => { fading.value = false; });
  at(400, () => move(at, 0, out, px(HOME), 800));
  const down = drag(at, 1300, HOME, LOW, 1300);
  const up = drag(at, down + 1300, LOW, HIGH, 1500);
  at(up + 300, () => move(at, 0, px(HIGH), out, 700));
  at(up + 2300, () => { fading.value = true; });
  return up + 2700;
}, () => { resting.value = true; moving.value = [...LOW]; });
</script>

<template>
  <div ref="root" class="release-demo demo-routing" aria-hidden="true">
    <div class="demo-routing-stage" :class="{ 'is-fading': fading }">
      <svg ref="svg" viewBox="0 0 240 100">
        <defs>
          <marker :id="`${uid}-head`" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0L8 4L0 8Z" class="demo-routing-head" />
          </marker>
        </defs>
        <path v-for="(path, index) in paths" :key="index" class="demo-routing-line" :d="path" :marker-end="`url(#${uid}-head)`" />
        <g v-for="([x, y], index) in cards" :key="index" class="demo-routing-card" :class="{ 'is-lifted': lifted && index === 3 }">
          <rect :x="x - W" :y="y - H" :width="W * 2" :height="H * 2" rx="4" />
          <text :x="x" :y="y + 3.5">{{ d.cards[index] }}</text>
        </g>
      </svg>
    </div>
    <CollaborationPointer v-if="!resting" ref="hand" :class="{ 'is-pressed': pressed }" />
  </div>
</template>

<style scoped>
.demo-routing { position: relative; height: 100%; overflow: hidden; }
/* The board: a dotted canvas, cards as on a board, thin connectors. */
.demo-routing-stage {
  height: 100%; padding: 10px 14px; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out);
  background-image: radial-gradient(color-mix(in srgb, var(--text) 12%, transparent) 1px, transparent 1px); background-size: 14px 14px;
}
.demo-routing-stage.is-fading { opacity: 0; }
.demo-routing-stage svg { display: block; width: 100%; height: 100%; overflow: visible; }
.demo-routing-line { fill: none; stroke: color-mix(in srgb, var(--accent) 70%, var(--text)); stroke-width: 1.2; stroke-linejoin: round; }
.demo-routing-head { fill: color-mix(in srgb, var(--accent) 70%, var(--text)); }
.demo-routing-card rect { fill: var(--surface); stroke: var(--line); stroke-width: 1; transition: stroke var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-routing-card text { fill: var(--text); font: 600 8.5px "DM Sans Variable", system-ui, sans-serif; text-anchor: middle; }
.demo-routing-card.is-lifted rect { stroke: var(--accent); stroke-width: 1.4; filter: drop-shadow(0 3px 5px rgb(0 0 0 / .16)); }
</style>
