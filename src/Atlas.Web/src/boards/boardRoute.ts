import { getStraightPath, type Position } from "@vue-flow/core";
import { curveThrough, type Curve } from "./boardCurve";
import type { BoardRoute, BoardSide, Geometry } from "./boardApi";

/**
 * Where a connector runs (the elbow route): out of its start side and into its end side in right angles, around the cards in the
 * way (a shortest path with few bends over the grid of the cards' outlines, inflated by a margin), beside the routes laid before it,
 * corners rounded, jumps where it crosses a line. A curve goes the same way round a card in its way (curveRoute). The board lays all its
 * connectors together (boardRouting.ts). Pure functions, no Vue.
 */
export interface Point { x: number; y: number }
export interface Port extends Point { side: BoardSide }

const directions: Record<BoardSide, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
const steps = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const stepOf = (side: BoardSide) => steps.findIndex(step => step.x === directions[side].x && step.y === directions[side].y);
const out = (port: Port, length: number): Point => ({ x: port.x + directions[port.side].x * length, y: port.y + directions[port.side].y * length });
export const inflate = (box: Geometry, by: number): Geometry => ({ x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by });
/** Strictly inside: a line along a box's outline does not cross it. */
const inside = (p: Point, b: Geometry) => p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height;
const at = ({ x, y }: Point): Point => ({ x, y });
const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/** The points without the ones that lie on a straight run between their neighbours. */
export function simplify(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result.at(-1), before = result.at(-2);
    if (last && last.x === point.x && last.y === point.y) continue;
    if (last && before && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) result[result.length - 1] = point;
    else result.push(point);
  }
  return result;
}

/** A plain elbow: through the middle between the two stubs, turning on the axis the start leaves along. */
function elbow(from: Port, to: Port, s: Point, t: Point): Point[] {
  const across = from.side === "left" || from.side === "right";
  const middle = across ? [{ x: (s.x + t.x) / 2, y: s.y }, { x: (s.x + t.x) / 2, y: t.y }] : [{ x: s.x, y: (s.y + t.y) / 2 }, { x: t.x, y: (s.y + t.y) / 2 }];
  return simplify([at(from), s, ...middle, t, at(to)]);
}

/** How many of the rectangles (inclusive column and row ranges `[c0, c1, r0, r1]`; an empty one covers nothing) cover each point of
 * a columns × rows grid: a difference grid, summed once. */
function coverage(columns: number, rows: number, rectangles: readonly (readonly [number, number, number, number])[]): Int32Array {
  const w = columns + 1, d = new Int32Array(w * (rows + 1)), counts = new Int32Array(columns * rows);
  const add = (i: number, by: number) => { d[i] = d[i]! + by; };
  for (const [c0, c1, r0, r1] of rectangles) {
    if (c0 > c1 || r0 > r1) continue;
    add(r0 * w + c0, 1); add(r0 * w + c1 + 1, -1); add((r1 + 1) * w + c0, -1); add((r1 + 1) * w + c1 + 1, 1);
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const i = r * w + c;
    add(i, (c ? d[i - 1]! : 0) + (r ? d[i - w]! : 0) - (c && r ? d[i - w - 1]! : 0));
    counts[r * columns + c] = d[i]!;
  }
  return counts;
}

/** A small binary heap of [cost, state]. */
class Queue {
  private heap: [number, number][] = [];
  get size() { return this.heap.length; }
  push(entry: [number, number]) {
    const heap = this.heap;
    heap.push(entry);
    for (let at = heap.length - 1; at > 0;) {
      const up = (at - 1) >> 1;
      if (heap[up]![0] <= heap[at]![0]) break;
      [heap[up], heap[at]] = [heap[at]!, heap[up]!];
      at = up;
    }
  }
  pop(): [number, number] {
    const heap = this.heap, top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let at = 0; ;) {
        const left = 2 * at + 1, right = left + 1;
        let least = at;
        if (left < heap.length && heap[left]![0] < heap[least]![0]) least = left;
        if (right < heap.length && heap[right]![0] < heap[least]![0]) least = right;
        if (least === at) break;
        [heap[least], heap[at]] = [heap[at]!, heap[least]!];
        at = least;
      }
    }
    return top;
  }
}

/** `avoid`: routes already drawn. Running along one costs `overlap` per unit of length, crossing one `cross`, and the grid gets a lane
 * `lane` beside each of their segments, so a route can run next to another instead of on it. Without it, cards only. `follow`: routes
 * of the same fork (an end on the same point), which this one shares on purpose: running along one costs only `1 - share` per unit. */
export interface RouteOptions {
  margin?: number; stub?: number; bend?: number; avoid?: readonly (readonly Point[])[]; lane?: number; overlap?: number; cross?: number;
  follow?: readonly (readonly Point[])[]; share?: number;
}

type Segment = { x1: number; y1: number; x2: number; y2: number };
const segmentsOf = (routes: readonly (readonly Point[])[]): Segment[] => routes.flatMap(route => route.slice(1).map((b, index) => {
  const a = route[index]!;
  return { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
})).filter(s => s.x1 !== s.x2 || s.y1 !== s.y2);
/** What a step from a to b (on one axis) costs beside the segments of other routes: the length it shares with them, the ones it crosses. */
type SegmentIndex = { flat: Map<number, Segment[]>; down: Map<number, Segment[]>; size: number };
function indexSegments(segments: readonly Segment[]): SegmentIndex {
  const flat = new Map<number, Segment[]>(), down = new Map<number, Segment[]>();
  for (const s of segments) { const map = s.y1 === s.y2 ? flat : down, key = s.y1 === s.y2 ? s.y1 : s.x1; const list = map.get(key); if (list) list.push(s); else map.set(key, [s]); }
  return { flat, down, size: segments.length };
}
// Steps join neighbouring grid lines and every segment lies on one: only the segments on the step's own lines can overlap or cross it.
function sharing(a: Point, b: Point, index: SegmentIndex, overlap: number, cross: number): number {
  const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y), across = y1 === y2;
  let cost = 0;
  if (across) {
    for (const s of index.flat.get(y1) ?? []) cost += Math.max(0, Math.min(x2, s.x2) - Math.max(x1, s.x1)) * overlap;
    for (const s of index.down.get(x1) ?? []) if (y1 > s.y1 && y1 < s.y2) cost += cross;
  } else {
    for (const s of index.down.get(x1) ?? []) cost += Math.max(0, Math.min(y2, s.y2) - Math.max(y1, s.y1)) * overlap;
    for (const s of index.flat.get(y1) ?? []) if (x1 > s.x1 && x1 < s.x2) cost += cross;
  }
  return cost;
}
/**
 * The elbow route from one port to the other around `obstacles` (the cards, the connector's own two included): a stub straight
 * out of each side, then the shortest way with the fewest bends along the cards' inflated outlines and the middle between the
 * stubs. When the cards leave no way, the plain elbow.
 */
export function routeElbow(from: Port, to: Port, obstacles: readonly Geometry[], options: RouteOptions = {}): Point[] {
  const { margin = 16, stub = 24, bend = 48, avoid = [], lane = 12, overlap = 3, cross = 48, follow = [], share = 0.5 } = options;
  const others = segmentsOf(avoid), siblings = segmentsOf(follow), otherIndex = indexSegments(others), siblingIndex = indexSegments(siblings);
  const lanes = (values: number[]) => values.flatMap(value => [value - lane, value, value + lane]);
  const s = out(from, stub), t = out(to, stub);
  const boxes = obstacles.map(box => inflate(box, margin));
  if (boxes.some(box => inside(s, box) || inside(t, box))) return elbow(from, to, s, t);
  const xs = unique([s.x, t.x, (s.x + t.x) / 2, ...boxes.flatMap(box => [box.x, box.x + box.width]), ...lanes(others.filter(o => o.x1 === o.x2).map(o => o.x1)),
    ...siblings.filter(o => o.x1 === o.x2).map(o => o.x1)]);
  const ys = unique([s.y, t.y, (s.y + t.y) / 2, ...boxes.flatMap(box => [box.y, box.y + box.height]), ...lanes(others.filter(o => o.y1 === o.y2).map(o => o.y1)),
    ...siblings.filter(o => o.y1 === o.y2).map(o => o.y1)]);
  const columns = xs.length, rows = ys.length, cells = columns * rows;
  const pointOf = (cell: number): Point => ({ x: xs[cell % columns]!, y: ys[Math.floor(cell / columns)]! });
  const column = new Map(xs.map((x, index) => [x, index])), row = new Map(ys.map((y, index) => [y, index]));
  // Every box's outline lies on grid lines, so between two neighbouring lines a box is all across or not there: a point is blocked
  // when a box holds it strictly inside, a step to the next point when a box holds its middle. Marked once per box, not tested against
  // every box at every step of the search (that was most of a drag frame, connectors × steps × boxes).
  const spans = boxes.map(box => [column.get(box.x)!, column.get(box.x + box.width)!, row.get(box.y)!, row.get(box.y + box.height)!] as const);
  const blockedAt = coverage(columns, rows, spans.map(([left, right, top, bottom]) => [left + 1, right - 1, top + 1, bottom - 1] as const));
  const blockedAcross = coverage(columns, rows, spans.map(([left, right, top, bottom]) => [left, right - 1, top + 1, bottom - 1] as const));
  const blockedDown = coverage(columns, rows, spans.map(([left, right, top, bottom]) => [left + 1, right - 1, top, bottom - 1] as const));
  const start = column.get(s.x)! + row.get(s.y)! * columns, goal = column.get(t.x)! + row.get(t.y)! * columns;
  // Moving into the end port runs against its side's direction.
  const entering = (stepOf(to.side) + 2) % 4;
  const near = (cell: number) => cell === start || cell === goal;
  // A shared trunk costs less than its length, so the estimate shrinks with it to stay a lower bound.
  const scale = siblings.length ? 1 - share : 1;
  const estimate = (cell: number) => { const p = pointOf(cell); return (Math.abs(p.x - t.x) + Math.abs(p.y - t.y)) * scale; };
  // A state is a cell and the direction it was reached in.
  const best = new Float64Array(cells * 4).fill(Infinity), previous = new Int32Array(cells * 4).fill(-1);
  const queue = new Queue();
  const first = start * 4 + stepOf(from.side);
  best[first] = 0;
  queue.push([estimate(start), first]);
  let found = -1;
  while (queue.size) {
    const [, state] = queue.pop();
    const cell = state >> 2, heading = state & 3, cost = best[state]!;
    if (cell === goal) { found = state; break; }
    const atColumn = cell % columns, atRow = Math.floor(cell / columns);
    for (let next = 0; next < 4; next++) {
      if (next === (heading + 2) % 4) continue;
      const step = steps[next]!, c = atColumn + step.x, r = atRow + step.y;
      if (c < 0 || c >= columns || r < 0 || r >= rows) continue;
      const target = c + r * columns;
      if (blockedAt[target] || (step.x ? blockedAcross : blockedDown)[Math.min(cell, target)]) continue;
      const a = pointOf(cell), b = pointOf(target);
      // A bend right at a stub hugs the card: it costs more than one in the open.
      let added = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + (next !== heading ? bend * (near(cell) ? 1.5 : 1) : 0);
      if (target === goal && next !== entering) added += bend;
      if (others.length) added += sharing(a, b, otherIndex, overlap, cross);
      // Counted once however many siblings run there, so a step never costs less than nothing.
      if (siblings.length) added -= Math.min(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), sharing(a, b, siblingIndex, 1, 0)) * share;
      const key = target * 4 + next;
      if (cost + added < best[key]!) {
        best[key] = cost + added;
        previous[key] = state;
        queue.push([cost + added + estimate(target), key]);
      }
    }
  }
  if (found < 0) return elbow(from, to, s, t);
  const path: Point[] = [];
  for (let state = found; state >= 0; state = previous[state]!) path.unshift(pointOf(state >> 2));
  return simplify([at(from), ...path, at(to)]);
}

/** The radius of a line jump: the small arc where a connector crosses one laid before it (boardRouting.ts). */
export const HOP = 5;
/**
 * An SVG path through the points, each corner rounded by `radius` at most half of the shorter segment beside it. `hops[i]`: where
 * segment i jumps a line it crosses (distances from its start, in order); a jump that does not fit the straight part between the
 * rounded corners, or overlaps the one before it, is left out.
 */
export function roundedPath(points: readonly Point[], radius = 12, hops: readonly (readonly number[] | undefined)[] = []): string {
  const n = (value: number) => Math.round(value * 100) / 100;
  if (!points.length) return "";
  const radii = cornerRadii(points, radius);
  let d = `M${n(points[0]!.x)} ${n(points[0]!.y)}`;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]!, b = points[index]!, total = length(a, b);
    let free = radii[index - 1]! + 1;
    for (const at of total ? hops[index - 1] ?? [] : []) {
      if (at - HOP < free || at + HOP > total - radii[index]! - 1) continue;
      // Across: the arc bulges up; down: to the right, whichever way the line runs.
      const ux = (b.x - a.x) / total, uy = (b.y - a.y) / total, sweep = (Math.abs(ux) >= Math.abs(uy) ? ux : uy) > 0 ? 1 : 0;
      d += `L${n(a.x + ux * (at - HOP))} ${n(a.y + uy * (at - HOP))}A${HOP} ${HOP} 0 0 ${sweep} ${n(a.x + ux * (at + HOP))} ${n(a.y + uy * (at + HOP))}`;
      free = at + HOP;
    }
    const r = radii[index]!, after = points[index + 1];
    if (!after || !r) { d += `L${n(b.x)} ${n(b.y)}`; continue; }
    const away = length(b, after);
    d += `L${n(b.x - ((b.x - a.x) / total) * r)} ${n(b.y - ((b.y - a.y) / total) * r)}Q${n(b.x)} ${n(b.y)} ${n(b.x + ((after.x - b.x) / away) * r)} ${n(b.y + ((after.y - b.y) / away) * r)}`;
  }
  return d;
}

const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
/** Each corner's radius: `radius`, at most half of the shorter segment beside it. A doubled point (cards not measured yet, a split not
 * dragged yet) has no corner to round. */
function cornerRadii(points: readonly Point[], radius: number): number[] {
  return points.map((at, index) => {
    const before = points[index - 1], after = points[index + 1];
    const into = before ? length(before, at) : 0, away = after ? length(at, after) : 0;
    return into && away ? Math.min(radius, into / 2, away / 2) : 0;
  });
}
/** The line roundedPath draws (without jumps) as a polyline, each rounded corner by five points of its curve: where a later line crosses
 * it and its label sits. */
export function roundedLine(points: readonly Point[], radius: number): Point[] {
  const radii = cornerRadii(points, radius);
  // Two corners that meet (a segment twice the radius long) share a point: once, so no segment has no length.
  return simplifyPoints(points.flatMap((b, index) => {
    const r = radii[index]!;
    if (!r) return [{ x: b.x, y: b.y }];
    const a = points[index - 1]!, c = points[index + 1]!, into = length(a, b), away = length(b, c);
    const p = { x: b.x - ((b.x - a.x) / into) * r, y: b.y - ((b.y - a.y) / into) * r }, q = { x: b.x + ((c.x - b.x) / away) * r, y: b.y + ((c.y - b.y) / away) * r };
    return [0, 0.25, 0.5, 0.75, 1].map(t => ({ x: (1 - t) ** 2 * p.x + 2 * (1 - t) * t * b.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * (1 - t) * t * b.y + t * t * q.y }));
  }));
}
const simplifyPoints = (points: Point[]) => points.filter((p, index) => !index || p.x !== points[index - 1]!.x || p.y !== points[index - 1]!.y);

/** Whether the line runs on through its point `index` (a curve's sample, a point of a wide corner: up to 60°), not turning there (an
 * elbow's right angle). */
const smooth = (line: readonly Point[], index: number) => {
  const a = line[index - 1], b = line[index], c = line[index + 1];
  if (!a || !b || !c) return false;
  const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
  return ux * vx + uy * vy > 0.5 * Math.hypot(ux, uy) * Math.hypot(vx, vy);
};
/**
 * Where `route` crosses `others`, strictly inside both segments: per segment of `route`, the distances from its start, in order.
 * Touching at a corner or an end, or running along another line, is no crossing. Any angle: a curve is crossed along its samples, and
 * on a sample (where one of its segments ends and the next one goes on the same way) once.
 */
export function crossings(route: readonly Point[], others: readonly (readonly Point[])[]): number[][] {
  const theirs = others.flatMap(other => other.slice(1).map((d, index) => [other[index]!, d, smooth(other, index)] as const));
  const near = 1e-9;
  return route.slice(1).map((b, index) => {
    const own = smooth(route, index);
    const a = route[index]!, found: number[] = [], rx = b.x - a.x, ry = b.y - a.y, length = Math.hypot(rx, ry);
    const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
    for (const [c, d, through] of theirs) {
      if (Math.max(c.x, d.x) < x1 || Math.min(c.x, d.x) > x2 || Math.max(c.y, d.y) < y1 || Math.min(c.y, d.y) > y2) continue;
      const sx = d.x - c.x, sy = d.y - c.y, denominator = rx * sy - ry * sx;
      if (!denominator) continue;
      const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denominator, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denominator;
      if ((t > near || (own && t > -near)) && t < 1 - near && (u > near || (through && u > -near)) && u < 1 - near) found.push(Math.max(0, t) * length);
    }
    return found.sort((p, q) => p - q);
  });
}

/** Whether a line (a polyline) runs through the inside of any of the boxes: along an outline or from one is not through. */
export function runsThrough(line: readonly Point[], boxes: readonly Geometry[]): boolean {
  // The line's own box first: of the cards near a line, few are anywhere near it, and each polyline test walks every segment.
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of line) { if (p.x < x1) x1 = p.x; if (p.x > x2) x2 = p.x; if (p.y < y1) y1 = p.y; if (p.y > y2) y2 = p.y; }
  boxes = boxes.filter(box => box.x < x2 && box.x + box.width > x1 && box.y < y2 && box.y + box.height > y1);
  if (!boxes.length) return false;
  for (let index = 1; index < line.length; index++) {
    const a = line[index - 1]!, b = line[index]!, dx = b.x - a.x, dy = b.y - a.y;
    for (const box of boxes) {
      // Liang–Barsky: the part of the segment inside the box, then whether its middle lies strictly inside.
      let t0 = 0, t1 = 1;
      for (const [p, q] of [[-dx, a.x - box.x], [dx, box.x + box.width - a.x], [-dy, a.y - box.y], [dy, box.y + box.height - a.y]] as const) {
        if (!p) { if (q < 0) t0 = 2; continue; }
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
      }
      if (t0 < t1 && inside({ x: a.x + dx * (t0 + t1) / 2, y: a.y + dy * (t0 + t1) / 2 }, box)) return true;
    }
  }
  return false;
}

/** A connection point of a box: a side and the place along it, 0 and 1 its corners (from the left or the top), ½ its middle. */
export function pointOn(box: Geometry, side: BoardSide, at = 0.5): Port {
  if (side === "top" || side === "bottom") return { x: box.x + box.width * at, y: side === "top" ? box.y : box.y + box.height, side };
  return { x: side === "left" ? box.x : box.x + box.width, y: box.y + box.height * at, side };
}
/** The connection point of a box nearest to `p`: its nearest side and a quarter step along it (corners included). */
export function nearestConnection(box: Geometry, p: Point): { side: BoardSide; at: number } {
  return (["top", "right", "bottom", "left"] as const).map(side => {
    const exact = Math.min(1, Math.max(0, side === "top" || side === "bottom" ? (p.x - box.x) / box.width : (p.y - box.y) / box.height));
    const q = pointOn(box, side, exact);
    return { side, at: Math.round(exact * 4) / 4, distance: Math.hypot(q.x - p.x, q.y - p.y) };
  }).reduce((best, next) => (next.distance < best.distance ? next : best));
}

/** The connection points of a box clockwise from its top left corner, a quarter of a side apart: a corner belongs to the side it starts. */
const around = (["top", "right", "bottom", "left"] as const).flatMap(side => [0, 1, 2, 3].map(step => ({ side, at: side === "top" || side === "right" ? step / 4 : 1 - step / 4 })));
/**
 * The connection point next to `current` along the box's outline in `direction` (a unit step: the arrow pressed): of its two neighbours
 * the one that moves most that way, none when neither does (Up on a top side). The keyboard's way to place an end (BoardCanvas, L).
 */
export function stepConnection(box: Geometry, current: { side: BoardSide; at: number }, direction: Point): { side: BoardSide; at: number } {
  const index = around.findIndex(point => { const p = pointOn(box, point.side, point.at), q = pointOn(box, current.side, current.at); return p.x === q.x && p.y === q.y; });
  const here = pointOn(box, current.side, current.at);
  const [best] = [around[(index + 1) % 16]!, around[(index + 15) % 16]!]
    .map(point => { const p = pointOn(box, point.side, point.at); return { point, gain: (p.x - here.x) * direction.x + (p.y - here.y) * direction.y }; })
    .filter(({ gain }) => gain > 0).sort((a, b) => b.gain - a.gain);
  return index < 0 ? current : best?.point ?? current;
}

/** The point halfway along the line: where its label goes. */
export function pointAtHalf(points: readonly Point[]): Point {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y));
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (let index = 0; index < lengths.length; index++) {
    const length = lengths[index]!, a = points[index]!, b = points[index + 1]!;
    if (left <= length) return length ? { x: a.x + ((b.x - a.x) * left) / length, y: a.y + ((b.y - a.y) * left) / length } : a;
    left -= length;
  }
  return points.at(-1) ?? { x: 0, y: 0 };
}

/**
 * How far each connector end moves along its card's side so the ends that share a side spread apart, in the order of where their other
 * ends lie (so they do not cross on the way out), at most `gap` apart and inside the side; none for a side with one end. Keyed by `key`.
 */
export function sideOffsets(ends: readonly { key: string; card: string; side: BoardSide; length: number; toward: Point }[], gap = 16): Map<string, number> {
  const sides = new Map<string, (typeof ends)[number][]>();
  for (const end of ends) { const key = `${end.card}|${end.side}`; const list = sides.get(key); if (list) list.push(end); else sides.set(key, [end]); }
  const offsets = new Map<string, number>();
  for (const shared of sides.values()) {
    if (shared.length < 2) continue;
    const along = (end: (typeof ends)[number]) => (end.side === "top" || end.side === "bottom" ? end.toward.x : end.toward.y);
    const step = Math.min(gap, shared[0]!.length / (shared.length + 1));
    [...shared].sort((a, b) => along(a) - along(b)).forEach((end, index) => offsets.set(end.key, (index - (shared.length - 1) / 2) * step));
  }
  return offsets;
}

/** The corners of a curve that goes round a card: wide, and still inside routeElbow's margin round the card it bends at. */
export const CURVE_RADIUS = 48;
/** How far a curve keeps from a card before it goes round it. */
const CURVE_MARGIN = 6;
/**
 * A curve without points placed by hand: the plain curve (boardCurve.ts) while it runs through none of the cards, else `around` (the
 * elbow's route round them, drawn with CURVE_RADIUS corners). Its own cards as they are (it leaves them at their outline), the others
 * with a margin.
 */
export function curveRoute(from: Port, to: Port, own: readonly Geometry[], near: readonly Geometry[], around: () => Point[]): { curve: Curve } | { points: Point[] } {
  const curve = curveThrough(from, to, []);
  return runsThrough(curve.samples, [...own, ...near.map(box => inflate(box, CURVE_MARGIN))]) ? { points: around() } : { curve };
}
/**
 * A connector's path and its label's point, as an edge and the preview of one being drawn route it (BoardEdge, BoardConnectorPreview):
 * the elbow and the curve around `near` (the cards near it besides its `own` ends), the straight line as Vue Flow draws it.
 */
export function connectorPath(route: BoardRoute, source: Port, target: Port, own: readonly Geometry[], near: readonly Geometry[]): [string, number, number] {
  const ends = { sourceX: source.x, sourceY: source.y, targetX: target.x, targetY: target.y, sourcePosition: source.side as Position, targetPosition: target.side as Position };
  if (route === "straight") { const [path, x, y] = getStraightPath(ends); return [path, x, y]; }
  const elbow = () => routeElbow(source, target, [...own, ...near]);
  const curved = route === "curved" ? curveRoute(source, target, own, near, elbow) : undefined;
  if (curved && "curve" in curved) return [curved.curve.path, curved.curve.label.x, curved.curve.label.y];
  const points = curved?.points ?? elbow(), middle = pointAtHalf(points);
  return [roundedPath(points, curved ? CURVE_RADIUS : 12), middle.x, middle.y];
}
/** The cards an elbow between two ports goes around: in a box around both, a card's width wider, without its own ends, at most 60. */
export function cardsNear<T extends Geometry & { id: string }>(cards: readonly T[], source: Point, target: Point, ends: readonly (string | undefined)[]): T[] {
  const near = { x: Math.min(source.x, target.x) - 320, y: Math.min(source.y, target.y) - 320, right: Math.max(source.x, target.x) + 320, bottom: Math.max(source.y, target.y) + 320 };
  return boxesIn(cards, near).filter(box => !ends.includes(box.id)).slice(0, 60);
}

/** A port moved along its side (across the direction it leaves in). */
export const shiftPort = (port: Port, by: number): Port =>
  port.side === "top" || port.side === "bottom" ? { ...port, x: port.x + by } : { ...port, y: port.y + by };

/**
 * The boxes that overlap `area`, in their order: what filtering all of them gives, through a coarse grid built once per array (a
 * change of the board makes a new one). Every connector asks for the cards near it, and filtering all of them for each connector
 * cost connectors × cards on every change of the items.
 */
export function boxesIn<T extends Geometry>(boxes: readonly T[], area: Point & { right: number; bottom: number }): T[] {
  const grid = gridOf(boxes), found = new Set<number>();
  for (let column = cellOf(area.x); column <= cellOf(area.right); column++)
    for (let row = cellOf(area.y); row <= cellOf(area.bottom); row++)
      for (const index of grid.get(`${column} ${row}`) ?? []) found.add(index);
  return [...found].sort((a, b) => a - b).map(index => boxes[index]!)
    .filter(box => box.x < area.right && box.x + box.width > area.x && box.y < area.bottom && box.y + box.height > area.y);
}
const CELL = 512;
const cellOf = (value: number) => Math.floor(value / CELL);
const grids = new WeakMap<readonly Geometry[], Map<string, number[]>>();
function gridOf(boxes: readonly Geometry[]): Map<string, number[]> {
  const known = grids.get(boxes);
  if (known) return known;
  const grid = new Map<string, number[]>();
  boxes.forEach((box, index) => {
    for (let column = cellOf(box.x); column <= cellOf(box.x + box.width); column++)
      for (let row = cellOf(box.y); row <= cellOf(box.y + box.height); row++) {
        const key = `${column} ${row}`, cell = grid.get(key);
        if (cell) cell.push(index); else grid.set(key, [index]);
      }
  });
  grids.set(boxes, grid);
  return grid;
}
