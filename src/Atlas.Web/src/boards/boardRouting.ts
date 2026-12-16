import type { BoardRoute, BoardSide, Geometry } from "./boardApi";
import { alongCurve, curveThrough, hoppedCurve } from "./boardCurve";
import { cardsNear, crossings, CURVE_RADIUS, curveRoute, pointOn, roundedLine, roundedPath, routeElbow, runsThrough, shiftPort, sideOffsets, simplify, type Point, type Port } from "./boardRoute";
import { manualRoute } from "./boardRouteManual";

/**
 * The connectors of a board routed together (§ 2 of the 5.4 plan): one after another in a stable order (hand-routed ones first,
 * then by id, the same on every client). An elbow goes around the cards near it and beside the routes laid before it (routeElbow's
 * `avoid`), sharing the trunk of a fork (two ends on one connection point: `follow`). A curve is the plain curve (boardCurve.ts) while
 * no card is in its way, else that elbow's route with wide round corners; one bent by hand keeps its points. A straight line stays
 * straight. Ends that share a card's side spread apart (sideOffsets) unless placed on a connection point by hand. Where a line still
 * crosses one laid before it, it jumps it (a hop). A label with text goes along its line off the cards and the labels laid before it,
 * unless slid to its place by hand.
 *
 * Incremental: a connector is routed again only when its own ends, corners or the cards near it changed, or when a route laid before it
 * near it changed. While a gesture runs (`settled` false) only connectors whose own ends or corners changed are routed; what that
 * would change further waits for the gesture's end, so the other lines hold still and a frame costs a few routes. Hops follow at once.
 */
export interface RouteInput {
  id: string; source: string; target: string; sourceBox: Geometry; targetBox: Geometry; fromSide: BoardSide; toSide: BoardSide;
  /** A connection point placed by hand: the place along the side (pointOn); none spreads with the others on that side. */
  fromAt?: number; toAt?: number;
  /** Elbow (the default), curved or straight. */
  route?: BoardRoute;
  /** The inner corners of an elbow routed by hand (boardRouteManual.ts), the points of a curve bent by hand (boardCurve.ts). */
  corners?: readonly Point[];
  /** Where its label sits along the line, a fraction of its length; none: halfway, or the nearest free place with `label`. */
  labelAt?: number;
  /** The label's plain text: its size keeps it off the cards and the other labels. */
  label?: string;
}
export interface RoutedConnector {
  from: Port; to: Port;
  /** The route as edited: a hand-routed one keeps the doubled corners of a split (each half has its handle); a bent curve is its
   * ends and points. */
  points: readonly Point[];
  /** The line as drawn, as a polyline (a curve's samples): where its label slides. */
  line: readonly Point[];
  path: string; label: Point; manual: boolean;
}
type Box = { x1: number; y1: number; x2: number; y2: number };
/** `among`: the obstacles `near` holds for; the same array again (BoardCanvas keeps it while no card moved) needs no new look. */
/** `square`: drawn in right angles (an elbow, a curve round a card), the routes a later elbow keeps clear of. `bezier`: a curve drawn
 * as one, through these points. `radius`: the corners' (a curve round a card has wide ones). `labelBox`: its label's place. */
interface Entry {
  key: string; near: readonly Geometry[]; among?: readonly Geometry[]; area: Box; drawn: Point[]; line: Point[]; box: Box; hops: number[][]; result: RoutedConnector;
  labelAt?: number; label?: string; labelBox?: Box; square: boolean; bezier?: { through: readonly Point[]; path: string }; radius: number;
  /** Its label was placed in a gesture's frame, clear of cards and labels but not of other lines: placed again once the gesture ends. */
  rough?: boolean;
  /** How far a gesture's frame carried this route and its label with its two ends (no search); taken by the label pass, once. */
  carry?: Point;
}

/** How far around its two ends a connector looks for cards and routes to keep clear of (as cardsNear). */
const REACH = 320;
/** The most routes one keeps clear of, the nearest ones: each adds lanes to its grid and a cost to every step (cardsNear caps cards so). */
const AVOID = 40;
/** A board with at most this many lines is routed whole in a budgeted call too (no frames for a few lines); a larger one at least one line a call. */
const ROUTE_AT_LEAST = 16;
const boxOf = (points: readonly Point[]): Box => ({
  x1: Math.min(...points.map(p => p.x)), y1: Math.min(...points.map(p => p.y)), x2: Math.max(...points.map(p => p.x)), y2: Math.max(...points.map(p => p.y)),
});
const sameBox = (a: Box, b: Box) => a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;
/** The hops of a line's segments (distances from each one's start) as distances from the line's start. */
const along = (line: readonly Point[], hops: readonly (readonly number[])[]) => {
  let walked = 0;
  return hops.flatMap((found, index) => { const start = walked; walked += Math.hypot(line[index + 1]!.x - line[index]!.x, line[index + 1]!.y - line[index]!.y); return found.map(at => start + at); });
};
/** How far off its line a label may reach: half its widest (120 px) and a margin. */
const LABEL_REACH = 130;
const overlaps = (a: Box, b: Box) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const samePort = (a: Port, b: Port) => same(a, b) && a.side === b.side;
const samePoints = (a: readonly Point[], b: readonly Point[]) => a.length === b.length && a.every((p, index) => same(p, b[index]!));
const sameBoxes = (a: readonly Geometry[], b: readonly Geometry[]) =>
  a.length === b.length && a.every((p, i) => { const q = b[i]!; return p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height; });
const sideLength = (box: Geometry, side: BoardSide) => (side === "top" || side === "bottom" ? box.width : box.height);
/**
 * A label's box at `at` (its padding and border included): about 7 px a letter at 12 px, wrapping at 240 px, 17 px a line. An estimate
 * from the text, for the label is measured only once drawn, after the routes.
 */
function labelBoxAt(at: Point, text: string): Box {
  const letters = 7 * text.length, width = Math.min(240, 18 + letters), height = 7 + 17 * Math.max(1, Math.ceil(letters / 222));
  return { x1: at.x - width / 2, y1: at.y - height / 2, x2: at.x + width / 2, y2: at.y + height / 2 };
}
const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
/** Where along its line a label goes: the middle, else the nearest of tenths of the line that covers no card, no label laid before it
 * and no other connector's line; when none is free, the one that covers least (a card or a label weighs more than a line). */
function placeLabel(line: readonly Point[], text: string, cards: readonly Geometry[], labels: readonly Box[], lines: readonly { line: readonly Point[]; box: Box }[]): { at: Point; box: Box } {
  const obstacles = [...cards.map(card => ({ x1: card.x, y1: card.y, x2: card.x + card.width, y2: card.y + card.height })), ...labels];
  let best: { at: Point; box: Box; covered: number } | undefined;
  for (const fraction of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
    const at = alongCurve(line, fraction), box = labelBoxAt(at, text);
    const area_ = { x: box.x1, y: box.y1, width: box.x2 - box.x1, height: box.y2 - box.y1 };
    // A line's box first: most lines near a label are nowhere near its place (a polyline test each cost most of a drop's label work).
    const covered = obstacles.reduce((sum, other) => sum + area(box, other), 0) + LINE_WEIGHT * lines.filter(other => overlaps(other.box, box) && runsThrough(other.line, [area_])).length;
    if (!covered) return { at, box };
    if (!best || covered < best.covered) best = { at, box, covered };
  }
  return best!;
}
/** What a line under a label weighs against the area of a card or a label it covers (px²): a few pixels of a card cost less. */
const LINE_WEIGHT = 50;
const byOrder = (a: RouteInput, b: RouteInput) => Number(!!b.corners?.length) - Number(!!a.corners?.length) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `previous` while it holds the same cards at the same places (only a card's text changed): the router then looks for no line's cards again. */
export function keepObstacles<T extends Geometry & { id: string }>(previous: readonly T[] | undefined, next: readonly T[]): readonly T[] {
  return previous && sameBoxes(previous, next) && previous.every((box, index) => box.id === next[index]!.id) ? previous : next;
}

/** A router that remembers its routes between calls; each call answers every connector's route (the same object while it stays). */
export function createRouter() {
  let entries = new Map<string, Entry>();
  /** Where labels moved during a gesture, per line its place before it and its last one: the labels near them are placed again once it ends. */
  let movedDuring = new Map<string, { from?: Box; to?: Box }>();
  let routesDuring: Box | undefined;
  const moveDuring = (id: string, from: Box | undefined, to: Box | undefined) => { const known = movedDuring.get(id); if (known) known.to = to; else movedDuring.set(id, { from, to }); };
  const stale = new Set<string>();
  /** Lines whose label was placed clear of cards and labels alone, past a call's budget: placed again, clear of the other lines, in later calls. */
  const rough = new Set<string>();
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
    // A line gone frees its route and its label's place.
    const movedLabels: Box[] = settled ? [...movedDuring.values()].flatMap(({ from, to }) => [from, to].filter(box => !!box)) : [];
    if (settled) movedDuring = new Map();
    for (const [id, entry] of entries) if (!base.has(id)) { changed.push(entry.box); if (entry.labelBox) { if (settled) movedLabels.push(entry.labelBox); else moveDuring(id, entry.labelBox, undefined); } }
    const laid: { from: Port; to: Port; entry: Entry }[] = [];
    for (const input of ordered) {
      const [baseFrom, baseTo] = base.get(input.id)!;
      const from = shiftPort(baseFrom, offsets.get(`${input.id}>`) ?? 0), to = shiftPort(baseTo, offsets.get(`${input.id}<`) ?? 0);
      const manual = !!input.corners?.length, kind = input.route ?? "elbow";
      // Its own cards are obstacles too: a card resized round a port that stays (its height, with the line on its top) routes it again.
      const own = (box: Geometry) => `${box.x},${box.y},${box.width},${box.height}`;
      // Its ends' ids too: the cards near it leave them out.
      const key = `${kind} ${input.source} ${input.target} ${from.x},${from.y},${from.side} ${to.x},${to.y},${to.side} ${own(input.sourceBox)} ${own(input.targetBox)} ${manual ? JSON.stringify(input.corners) : ""}`;
      const old = entries.get(input.id);
      const area = { x1: Math.min(from.x, to.x) - REACH, y1: Math.min(from.y, to.y) - REACH, x2: Math.max(from.x, to.x) + REACH, y2: Math.max(from.y, to.y) + REACH };
      // The cards near it: only worked out when it may be routed (during a gesture, only for the connectors it moves) and the cards
      // changed since (a colleague typing in a card changes none: every line looked again on each save).
      // A gesture's frame in which both ends moved by the same amount (a group of cards dragged together) carries the line: its old route
      // shifted, with its label, the cards near it as they were. Found without a search (a drag of 40 cards searched every line
      // between them each frame, most of the frame); once the gesture ends it is routed round the cards and lines as any.
      const was = old?.result.from, then = old?.result.to;
      const carry = !settled && !manual && old && old.key !== key && old.key.startsWith(`${kind} `) && !!was && !!then && was.side === from.side && then.side === to.side
        && to.x - then.x === from.x - was.x && to.y - then.y === from.y - was.y && (from.x !== was.x || from.y !== was.y) ? { x: from.x - was.x, y: from.y - was.y } : undefined;
      const reuse = !!carry || (!!old && old.key === key && (!settled || old.among === obstacles));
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
        // Only lines in right angles: the elbow's search runs along grid lines.
        if (!manual && thorough && kind !== "straight") for (const other of laid) {
          if (!other.entry.square || !overlaps(other.entry.box, area)) continue;
          if (same(other.from, from) || same(other.to, to)) follow.push(other.entry.drawn); else avoid.push(other.entry);
        }
        // The nearest ones to its ends' middle (stable: the routing order breaks ties).
        const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
        const distance = (box: Box) => Math.max(0, box.x1 - mx, mx - box.x2) + Math.max(0, box.y1 - my, my - box.y2);
        const kept = avoid.length > AVOID ? [...avoid].sort((a, b) => distance(a.box) - distance(b.box)).slice(0, AVOID) : avoid;
        const elbow = () => routeElbow(from, to, [input.sourceBox, input.targetBox, ...near], { avoid: kept.map(other => other.drawn), follow });
        let points: Point[], bezier: Entry["bezier"], square = kind === "elbow";
        const shift = (line: readonly Point[]) => line.map(p => ({ x: p.x + carry!.x, y: p.y + carry!.y }));
        if (carry) {
          points = shift(old!.drawn);
          square = old!.square;
          bezier = old!.bezier && { through: [], path: curveThrough(from, to, []).path };
        } else if (kind === "straight") points = [{ x: from.x, y: from.y }, { x: to.x, y: to.y }];
        else if (kind === "curved") {
          const routed = manual ? { curve: curveThrough(from, to, input.corners!) } : curveRoute(from, to, [input.sourceBox, input.targetBox], near, elbow);
          if ("curve" in routed) { points = routed.curve.samples; bezier = { through: input.corners ?? [], path: routed.curve.path }; }
          else { points = routed.points; square = true; }
        } else points = manual ? manualRoute(from, to, input.corners!) : elbow();
        const drawn = square ? simplify(points) : points, radius = kind === "straight" ? 0 : kind === "curved" ? CURVE_RADIUS : 12;
        entry = {
          key, near, among: reuse ? old?.among : obstacles, area, drawn, line: carry ? shift(old!.line) : radius === CURVE_RADIUS && square ? roundedLine(drawn, radius) : drawn, box: boxOf(drawn), ...(carry && { carry }), hops: old?.hops ?? [], result: old?.result ?? ({} as RoutedConnector),
          labelAt: old?.labelAt, label: old?.label, labelBox: old?.labelBox, square, bezier, radius,
        };
        // A new route, or one that left or joined the hand-routed ones at the front of the order, changes what comes after it.
        if (!old || !samePoints(old.drawn, drawn) || !!old.result.manual !== manual) changed.push(entry.box, ...(old ? [old.box] : []));
        const own = manual && kind === "curved" ? [{ x: from.x, y: from.y }, ...input.corners!, { x: to.x, y: to.y }] : manual ? points : drawn;
        entry.result = { from, to, points: own, line: entry.line, path: "", label: { x: 0, y: 0 }, manual };
      } else if (nearby) stale.add(input.id);
      laid.push({ from: entry!.result.from, to: entry!.result.to, entry: entry! });
      next.set(input.id, entry!);
    }
    // Hops: each line jumps the ones laid before it that it crosses; worked out again where any route changed. Labels: placed in the
    // routing order, again where the line, its text or a label laid before it near it changed.
    const result = new Map<string, RoutedConnector>(), labels: Box[] = [];
    let placed = 0;
    // Routes changed during a gesture move no other label until it ends: then the labels near all of them are placed again.
    for (const box of changed) routesDuring = routesDuring ? { x1: Math.min(routesDuring.x1, box.x1), y1: Math.min(routesDuring.y1, box.y1), x2: Math.max(routesDuring.x2, box.x2), y2: Math.max(routesDuring.y2, box.y2) } : box;
    const routedNear = settled && routesDuring ? [routesDuring] : [];
    if (settled) routesDuring = undefined;
    laid.forEach(({ entry }, index) => {
      const id = ordered[index]!.id, old = entries.get(id), input = ordered[index]!, text = input.label?.trim() || undefined;
      let hops = entry.hops;
      const fresh = old !== entry || changed.some(box => overlaps(box, entry.box));
      // A label reaches at most its half width (120 px) and a few lines off its line.
      const reach = { x1: entry.box.x1 - LABEL_REACH, y1: entry.box.y1 - LABEL_REACH, x2: entry.box.x2 + LABEL_REACH, y2: entry.box.y2 + LABEL_REACH };
      // A route that changed near it (another line now under its label, or gone from there) places it again too.
      const relabel = entry.labelAt !== input.labelAt || entry.label !== text || (settled && !!entry.rough) || (!!text && [...movedLabels, ...(settled ? routedNear : [])].some(box => overlaps(box, reach)));
      // Untouched by this call (most lines during a drag frame): its path and label stand as they were drawn.
      if (!fresh && !relabel) { if (entry.labelBox) labels.push(entry.labelBox); result.set(id, entry.result); return; }
      if (fresh) {
        const before = laid.slice(0, index).filter(other => overlaps(other.entry.box, entry.box)).map(other => other.entry.line);
        hops = crossings(entry.drawn, before);
      }
      const { from: start, to: end } = entry.result;
      const path = !entry.bezier ? roundedPath(entry.drawn, entry.radius, hops)
        : hops.some(found => found.length) ? hoppedCurve(start, end, entry.bezier.through, along(entry.drawn, hops)) : entry.bezier.path;
      let label: Point, labelBox: Box | undefined;
      const carried = entry.carry && old?.labelBox && old.result.label ? entry.carry : undefined;
      entry.carry = undefined;
      if (carried && input.labelAt === undefined && text) {
        // Carried with its line (its place is checked against the others once the gesture ends).
        label = { x: old!.result.label.x + carried.x, y: old!.result.label.y + carried.y };
        const b = old!.labelBox!;
        labelBox = { x1: b.x1 + carried.x, y1: b.y1 + carried.y, x2: b.x2 + carried.x, y2: b.y2 + carried.y };
        entry.rough = true;
      } else if (input.labelAt === undefined && text) {
        // Clear of other lines too only in a settled call within its budget (at least one a call): a drag frame places each moved line's
        // label, and testing every line near it was most of a frame; past the budget the rest wait for a later call.
        const full = settled && (small || placed < 1 || performance.now() < deadline);
        if (full) placed++;
        const lines = full ? laid.filter((other, at) => at !== index && overlaps(other.entry.box, reach)).map(other => ({ line: other.entry.line, box: other.entry.box })) : [];
        entry.rough = !full;
        if (settled && !full) rough.add(id); else rough.delete(id);
        ({ at: label, box: labelBox } = placeLabel(entry.line, text, [input.sourceBox, input.targetBox, ...entry.near], labels.filter(box => overlaps(box, reach)), lines));
      }
      else { label = alongCurve(entry.line, input.labelAt ?? 0.5); labelBox = text ? labelBoxAt(label, text) : undefined; }
      if (labelBox) labels.push(labelBox);
      const was = entry.labelBox;
      // During a gesture the other labels hold still: the ones near it are placed again once it ends.
      if (!was !== !labelBox || (was && labelBox && !sameBox(was, labelBox))) {
        if (settled) movedLabels.push(...(was ? [was] : []), ...(labelBox ? [labelBox] : [])); else moveDuring(id, was, labelBox);
      }
      entry.hops = hops; entry.labelAt = input.labelAt; entry.label = text; entry.labelBox = labelBox;
      // The same object while nothing an edge draws changed: the edge then renders nothing anew.
      const known = old?.result, draft = entry.result;
      const kept = !!known && (draft === known || (samePort(known.from, draft.from) && samePort(known.to, draft.to) && samePoints(known.points, draft.points) && known.manual === draft.manual))
        && known.path === path && same(known.label, label);
      entry.result = kept ? known! : { ...draft, path, label };
      result.set(id, entry.result);
    });
    entries = next;
    for (const id of stale) if (!next.has(id)) stale.delete(id);
    for (const id of rough) if (!next.has(id)) rough.delete(id);
    return result;
  };
  /** Lines still to be routed round the others (a gesture's, or past a settled call's budget). */
  return Object.assign(route, { pending: () => stale.size > 0 || rough.size > 0 });
}
