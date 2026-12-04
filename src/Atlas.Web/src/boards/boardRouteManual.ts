import { simplify, type Point, type Port } from "./boardRoute";

/**
 * A connector routed by hand (prototype, gallery „Vedení spojnic“): the elbow's inner corners as absolute board points, edited like
 * the elbow connector of PowerPoint or Visio. Every segment between the ends has a handle and moves only across itself, so the route
 * stays in right angles by construction; a double-click splits a segment so one half can move on its own. When an end moves, the
 * route reaches the first and last corner from the port in right angles (`lead`) and keeps the segments the reader placed.
 */
const STUB = 24;
const across = (port: Port) => port.side === "left" || port.side === "right";
const forward = (port: Port, p: Point) => ({ top: port.y - p.y, right: p.x - port.x, bottom: p.y - port.y, left: port.x - p.x })[port.side];
const outOf = (port: Port, length: number): Point =>
  ({ top: { x: port.x, y: port.y - length }, right: { x: port.x + length, y: port.y }, bottom: { x: port.x, y: port.y + length }, left: { x: port.x - length, y: port.y } })[port.side];

/** The corners from a port to a point, out of the port's side first, the last one in line with the point. */
function lead(port: Port, toward: Point): Point[] {
  const ahead = forward(port, toward);
  if (across(port) ? toward.y === port.y && ahead >= 0 : toward.x === port.x && ahead >= 0) return [];
  if (ahead >= STUB) return [across(port) ? { x: toward.x, y: port.y } : { x: port.x, y: toward.y }];
  const stub = outOf(port, STUB);
  return [stub, across(port) ? { x: stub.x, y: toward.y } : { x: toward.x, y: stub.y }];
}

/** Two points not in line joined by one corner, so no stored route can leave right angles. */
function orthogonal(points: readonly Point[]): Point[] {
  return points.flatMap((point, index) => {
    const before = points[index - 1];
    return before && before.x !== point.x && before.y !== point.y ? [{ x: point.x, y: before.y }, point] : [point];
  });
}

/** The route through the stored corners, ports included. Not simplified: a split segment keeps its two halves (and their handles). */
export function manualRoute(from: Port, to: Port, corners: readonly Point[]): Point[] {
  if (!corners.length) return orthogonal([from, ...lead(from, to), to]).map(({ x, y }) => ({ x, y }));
  const head = lead(from, corners[0]!), tail = lead(to, corners.at(-1)!).reverse();
  return orthogonal([{ x: from.x, y: from.y }, ...head, ...corners, ...tail, { x: to.x, y: to.y }]);
}

/** Whether segment `index` of a route lies across (horizontal). */
export const isAcross = (route: readonly Point[], index: number) => route[index]!.y === route[index + 1]!.y;

/** A point `length` from `a` toward `b`, at most halfway. */
function toward(a: Point, b: Point, length: number): Point {
  const total = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), step = total ? Math.min(length, total / 2) / total : 0;
  return { x: a.x + (b.x - a.x) * step, y: a.y + (b.y - a.y) * step };
}

/**
 * The corners after segment `index` of `route` moved across itself to `to`. A segment at a port moves from its stub on: the stub
 * stays at the port and a jog appears there, as in draw.io.
 */
export function moveSegment(route: readonly Point[], index: number, to: number): Point[] {
  const corners = route.slice(1, -1).map(p => ({ ...p }));
  let a = index - 1, b = index;
  if (index === 0) { const stub = toward(route[0]!, route[1]!, STUB); corners.unshift(stub, { ...stub }); a = 1; b = 2; }
  if (index === route.length - 2) { const stub = toward(route.at(-1)!, route.at(-2)!, STUB); corners.push({ ...stub }, stub); b = corners.length - 2; }
  const key = isAcross(route, index) ? "y" : "x";
  corners[a]![key] = to;
  corners[b]![key] = to;
  return corners;
}

/** The corners with segment `index` split at the point nearest to `at`: two corners on the same spot, so either half can move. */
export function splitSegment(route: readonly Point[], index: number, at: Point): Point[] {
  const a = route[index]!, b = route[index + 1]!, corners = route.slice(1, -1).map(p => ({ ...p }));
  const clamp = (value: number, p: number, q: number) => Math.min(Math.max(value, Math.min(p, q)), Math.max(p, q));
  const split = isAcross(route, index) ? { x: clamp(at.x, a.x, b.x), y: a.y } : { x: a.x, y: clamp(at.y, a.y, b.y) };
  corners.splice(index, 0, split, { ...split });
  return corners;
}

/**
 * The corners to keep after an edit: no doubled corners and none on a straight run (a segment dragged in line with its neighbour
 * merges with it), and not the first and last corner when they lie on their port's line, which `lead` finds again after the end moves.
 */
export function settle(from: Port, to: Port, corners: readonly Point[]): Point[] {
  const inner = simplify(manualRoute(from, to, corners)).slice(1, -1);
  const onLine = (port: Port, p: Point) => (across(port) ? p.y === port.y : p.x === port.x) && forward(port, p) >= STUB;
  if (inner.length > 1 && onLine(from, inner[0]!)) inner.shift();
  if (inner.length > 1 && onLine(to, inner.at(-1)!)) inner.pop();
  return inner;
}

const lengths = (route: readonly Point[]) => route.slice(1).map((p, i) => Math.abs(p.x - route[i]!.x) + Math.abs(p.y - route[i]!.y));

/** The point a fraction `at` of a route's length along it: where a label placed at `at` sits however the route changes. */
export function pointAlong(route: readonly Point[], at: number): Point {
  const parts = lengths(route);
  let left = Math.min(1, Math.max(0, at)) * parts.reduce((sum, length) => sum + length, 0);
  for (const [index, length] of parts.entries()) {
    if (length > 0 && left <= length) {
      const a = route[index]!, b = route[index + 1]!, f = left / length;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    left -= length;
  }
  return { x: route.at(-1)!.x, y: route.at(-1)!.y };
}

/** The fraction of a route's length at its point nearest to `p` (the inverse of {@link pointAlong} for a point on the route). */
export function fractionAlong(route: readonly Point[], p: Point): number {
  const parts = lengths(route), total = parts.reduce((sum, length) => sum + length, 0);
  let walked = 0, best = { distance: Infinity, at: 0 };
  for (const [index, length] of parts.entries()) {
    const a = route[index]!, b = route[index + 1]!;
    const q = { x: Math.min(Math.max(p.x, Math.min(a.x, b.x)), Math.max(a.x, b.x)), y: Math.min(Math.max(p.y, Math.min(a.y, b.y)), Math.max(a.y, b.y)) };
    const distance = Math.hypot(q.x - p.x, q.y - p.y);
    if (distance < best.distance) best = { distance, at: walked + Math.abs(q.x - a.x) + Math.abs(q.y - a.y) };
    walked += length;
  }
  return total ? best.at / total : 0;
}

/** A dragged coordinate: onto a parallel segment within `reach` (so the two merge), else onto the grid. */
export function snapSegment(route: readonly Point[], index: number, value: number, grid = 8, reach = 6): number {
  const key = isAcross(route, index) ? "y" : "x";
  const parallel = [index - 2, index + 2].filter(i => i >= 0 && i < route.length - 1).map(i => route[i]![key]);
  return parallel.find(p => Math.abs(p - value) <= reach) ?? Math.round(value / grid) * grid;
}
