import type { BoardSide, Geometry } from "./boardApi";
import { cardsNear, crossings, pointAtHalf, pointOn, roundedPath, routeElbow, shiftPort, sideOffsets, simplify, type Point, type Port } from "./boardRoute";
import { manualRoute, pointAlong } from "./boardRouteManual";

/**
 * The elbow connectors of a board routed together (§ 2 of the 5.4 plan): one after another in a stable order (hand-routed ones first,
 * then by id, the same on every client), each around the cards near it and beside the routes laid before it (routeElbow's `avoid`),
 * sharing the trunk of a fork (two ends on one connection point: `follow`). Ends that share a card's side spread apart
 * (sideOffsets) unless placed on a connection point by hand. Where a line still crosses one laid before it, it jumps it (a hop).
 *
 * Incremental: a connector is routed again only when its own ends, corners or the cards near it changed, or when a route laid before it
 * near it changed. While a gesture runs (`settled` false) only connectors whose own ends or corners changed are routed; what that
 * would change further waits for the gesture's end, so the other lines hold still and a frame costs a few routes. Hops follow at once.
 */
export interface RouteInput {
  id: string; source: string; target: string; sourceBox: Geometry; targetBox: Geometry; fromSide: BoardSide; toSide: BoardSide;
  /** A connection point placed by hand: the place along the side (pointOn); none spreads with the others on that side. */
  fromAt?: number; toAt?: number;
  /** The inner corners of a connector routed by hand (boardRouteManual.ts). */
  corners?: readonly Point[];
  /** Where its label sits along the line, a fraction of its length; none: halfway. */
  labelAt?: number;
}
export interface RoutedConnector {
  from: Port; to: Port;
  /** The route as edited: a hand-routed one keeps the doubled corners of a split (each half has its handle). */
  points: readonly Point[];
  path: string; label: Point; manual: boolean;
}
type Box = { x1: number; y1: number; x2: number; y2: number };
/** `among`: the obstacles `near` holds for; the same array again (BoardCanvas keeps it while no card moved) needs no new look. */
interface Entry { key: string; near: readonly Geometry[]; among?: readonly Geometry[]; area: Box; drawn: Point[]; box: Box; hops: number[][]; result: RoutedConnector; labelAt?: number }

/** How far around its two ends a connector looks for cards and routes to keep clear of (as cardsNear). */
const REACH = 320;
/** The most routes one keeps clear of, the nearest ones: each adds lanes to its grid and a cost to every step (cardsNear caps cards so). */
const AVOID = 40;
/** A board with at most this many lines is routed whole in a budgeted call too (no frames for a few lines); a larger one at least one line a call. */
const ROUTE_AT_LEAST = 16;
const boxOf = (points: readonly Point[]): Box => ({
  x1: Math.min(...points.map(p => p.x)), y1: Math.min(...points.map(p => p.y)), x2: Math.max(...points.map(p => p.x)), y2: Math.max(...points.map(p => p.y)),
});
const overlaps = (a: Box, b: Box) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const samePort = (a: Port, b: Port) => same(a, b) && a.side === b.side;
const samePoints = (a: readonly Point[], b: readonly Point[]) => a.length === b.length && a.every((p, index) => same(p, b[index]!));
const sameBoxes = (a: readonly Geometry[], b: readonly Geometry[]) =>
  a.length === b.length && a.every((p, i) => { const q = b[i]!; return p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height; });
const sideLength = (box: Geometry, side: BoardSide) => (side === "top" || side === "bottom" ? box.width : box.height);
const byOrder = (a: RouteInput, b: RouteInput) => Number(!!b.corners?.length) - Number(!!a.corners?.length) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `previous` while it holds the same cards at the same places (only a card's text changed): the router then looks for no line's cards again. */
export function keepObstacles<T extends Geometry & { id: string }>(previous: readonly T[] | undefined, next: readonly T[]): readonly T[] {
  return previous && sameBoxes(previous, next) && previous.every((box, index) => box.id === next[index]!.id) ? previous : next;
}

/** A router that remembers its routes between calls; each call answers every connector's route (the same object while it stays). */
export function createRouter() {
  let entries = new Map<string, Entry>();
  const stale = new Set<string>();
  /**
   * `budget` (ms) bounds a settled call: past it (a small board excepted, and after at least one line) the rest keep clear of cards only and stay stale;
   * `pending()` then says so and the caller calls again on a later frame, which goes on in the routing order where this one stopped.
   * A dense board (450 cards, 480 lines) took seconds at once, before its first paint and again at each drop.
   */
  const route = function route(inputs: readonly RouteInput[], obstacles: readonly (Geometry & { id: string })[], settled = true, budget?: number): ReadonlyMap<string, RoutedConnector> {
    const deadline = budget === undefined ? Infinity : performance.now() + budget;
    let routed = 0;
    const small = inputs.length <= ROUTE_AT_LEAST;
    const ordered = [...inputs].sort(byOrder);
    const base = new Map(ordered.map(input => [input.id, [pointOn(input.sourceBox, input.fromSide, input.fromAt), pointOn(input.targetBox, input.toSide, input.toAt)] as const]));
    const offsets = sideOffsets(ordered.flatMap(input => {
      const [from, to] = base.get(input.id)!;
      return [
        ...(input.fromAt === undefined ? [{ key: `${input.id}>`, card: input.source, side: from.side, length: sideLength(input.sourceBox, from.side), toward: to }] : []),
        ...(input.toAt === undefined ? [{ key: `${input.id}<`, card: input.target, side: to.side, length: sideLength(input.targetBox, to.side), toward: from }] : []),
      ];
    }));
    const next = new Map<string, Entry>(), changed: Box[] = [];
    for (const [id, entry] of entries) if (!base.has(id)) changed.push(entry.box);
    const laid: { from: Port; to: Port; entry: Entry }[] = [];
    for (const input of ordered) {
      const [baseFrom, baseTo] = base.get(input.id)!;
      const from = shiftPort(baseFrom, offsets.get(`${input.id}>`) ?? 0), to = shiftPort(baseTo, offsets.get(`${input.id}<`) ?? 0);
      const manual = !!input.corners?.length;
      // Its own cards are obstacles too: a card resized round a port that stays (its height, with the line on its top) routes it again.
      const own = (box: Geometry) => `${box.x},${box.y},${box.width},${box.height}`;
      // Its ends' ids too: the cards near it leave them out.
      const key = `${input.source} ${input.target} ${from.x},${from.y},${from.side} ${to.x},${to.y},${to.side} ${own(input.sourceBox)} ${own(input.targetBox)} ${manual ? JSON.stringify(input.corners) : ""}`;
      const old = entries.get(input.id);
      const area = { x1: Math.min(from.x, to.x) - REACH, y1: Math.min(from.y, to.y) - REACH, x2: Math.max(from.x, to.x) + REACH, y2: Math.max(from.y, to.y) + REACH };
      // The cards near it: only worked out when it may be routed (during a gesture, only for the connectors it moves) and the cards
      // changed since (a colleague typing in a card changes none: every line looked again on each save).
      const reuse = manual || (!!old && old.key === key && (!settled || old.among === obstacles));
      const near = reuse ? old?.near ?? [] : cardsNear(obstacles, from, to, [input.source, input.target]);
      const moved = !old || old.key !== key;
      const sameNear = !!old && (old.near === near || sameBoxes(old.near, near));
      // A line kept as it was holds for these obstacles too.
      if (old && !reuse && sameNear) old.among = obstacles;
      const nearby = !!old && (!sameNear || changed.some(box => overlaps(box, old.area)));
      let entry = old;
      // Routed round the other lines: settled, and within the budget.
      const thorough = settled && (small || routed < 1 || performance.now() < deadline);
      if (moved || (thorough && (nearby || stale.has(input.id)))) {
        // During a gesture the moved ones keep clear of cards only (a card with 60 lines cost 250 ms a frame with every route avoided):
        // they are routed round the other lines once it ends.
        if (thorough) { stale.delete(input.id); routed++; } else stale.add(input.id);
        const avoid: { drawn: Point[]; box: Box }[] = [], follow: Point[][] = [];
        if (!manual && thorough) for (const other of laid) {
          if (!overlaps(other.entry.box, area)) continue;
          if (same(other.from, from) || same(other.to, to)) follow.push(other.entry.drawn); else avoid.push(other.entry);
        }
        // The nearest ones to its ends' middle (stable: the routing order breaks ties).
        const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
        const distance = (box: Box) => Math.max(0, box.x1 - mx, mx - box.x2) + Math.max(0, box.y1 - my, my - box.y2);
        const kept = avoid.length > AVOID ? [...avoid].sort((a, b) => distance(a.box) - distance(b.box)).slice(0, AVOID) : avoid;
        const points = manual ? manualRoute(from, to, input.corners!) : routeElbow(from, to, [input.sourceBox, input.targetBox, ...near], { avoid: kept.map(other => other.drawn), follow });
        const drawn = simplify(points);
        entry = { key, near, among: reuse ? old?.among : obstacles, area, drawn, box: boxOf(drawn), hops: old?.hops ?? [], result: old?.result ?? ({} as RoutedConnector) };
        // A new route, or one that left or joined the hand-routed ones at the front of the order, changes what comes after it.
        if (!old || !samePoints(old.drawn, drawn) || !!old.result.manual !== manual) changed.push(entry.box, ...(old ? [old.box] : []));
        entry.result = { from, to, points: manual ? points : drawn, path: "", label: { x: 0, y: 0 }, manual };
      } else if (nearby) stale.add(input.id);
      laid.push({ from: entry!.result.from, to: entry!.result.to, entry: entry! });
      next.set(input.id, entry!);
    }
    // Hops: each line jumps the ones laid before it that it crosses; worked out again where any route changed.
    const result = new Map<string, RoutedConnector>();
    laid.forEach(({ entry }, index) => {
      const id = ordered[index]!.id, old = entries.get(id), input = ordered[index]!;
      let hops = entry.hops;
      const fresh = old !== entry || changed.some(box => overlaps(box, entry.box));
      // Untouched by this call (most lines during a drag frame): its path and label stand as they were drawn.
      if (!fresh && entry.labelAt === input.labelAt) { result.set(id, entry.result); return; }
      if (fresh) {
        const before = laid.slice(0, index).filter(other => overlaps(other.entry.box, entry.box)).map(other => other.entry.drawn);
        hops = crossings(entry.drawn, before);
      }
      entry.hops = hops; entry.labelAt = input.labelAt;
      const path = roundedPath(entry.drawn, 12, hops);
      const label = input.labelAt === undefined ? pointAtHalf(entry.drawn) : pointAlong(entry.drawn, input.labelAt);
      // The same object while nothing an edge draws changed: the edge then renders nothing anew.
      const known = old?.result, draft = entry.result;
      const kept = !!known && (draft === known || (samePort(known.from, draft.from) && samePort(known.to, draft.to) && samePoints(known.points, draft.points) && known.manual === draft.manual))
        && known.path === path && same(known.label, label);
      entry.result = kept ? known! : { ...draft, path, label };
      result.set(id, entry.result);
    });
    entries = next;
    for (const id of stale) if (!next.has(id)) stale.delete(id);
    return result;
  };
  /** Lines still to be routed round the others (a gesture's, or past a settled call's budget). */
  return Object.assign(route, { pending: () => stale.size > 0 });
}
