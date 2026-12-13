import type { BoardSide } from "./boardApi";
import { HOP, type Point, type Port } from "./boardRoute";

/**
 * A curved connector: one smooth line out of its start side, through the points a person placed on it (in order), into its end
 * side. Each piece between two anchors is a cubic Bézier; a waypoint is passed along the direction from its previous anchor to its
 * next one (Catmull-Rom), the ends along their sides. The line is also kept as a polyline of samples, for the label's place, the
 * fraction a pointer lies at and where a new point goes. Pure functions, no Vue.
 */
export interface Curve { path: string; samples: Point[]; label: Point }

const outward: Record<BoardSide, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
/** Samples per piece: enough for a label and a pointer to sit on the line within a pixel at the lengths a board draws. */
const SAMPLES = 24;
const unit = (p: Point): Point => { const length = Math.hypot(p.x, p.y); return length ? { x: p.x / length, y: p.y / length } : { x: 0, y: 0 }; };
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const format = (value: number) => String(Math.round(value * 10) / 10);
const bezier = (a: Point, c1: Point, c2: Point, b: Point, t: number): Point => {
  const u = 1 - t;
  return { x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y };
};

/** The pieces of the curve: anchors with the control points between them. */
function pieces(from: Port, to: Port, through: readonly Point[]) {
  const anchors: Point[] = [from, ...through, to];
  // The direction the line passes each anchor in: out of the start's side, into the end's, along the neighbours between them.
  const tangents = anchors.map((anchor, index) => {
    if (index === 0) return outward[from.side];
    if (index === anchors.length - 1) { const side = outward[to.side]; return { x: -side.x, y: -side.y }; }
    const along = unit({ x: anchors[index + 1]!.x - anchors[index - 1]!.x, y: anchors[index + 1]!.y - anchors[index - 1]!.y });
    return along.x || along.y ? along : unit({ x: anchors[index + 1]!.x - anchor.x, y: anchors[index + 1]!.y - anchor.y });
  });
  return anchors.slice(1).map((b, index) => {
    const a = anchors[index]!, length = distance(a, b);
    // A port's side bends the line more than a waypoint does, and still leaves its card when the two cards are close.
    const reach = (end: boolean) => (end ? Math.max(length / 2, 30) : length / 3);
    const ta = tangents[index]!, tb = tangents[index + 1]!, ra = reach(index === 0), rb = reach(index === anchors.length - 2);
    return { a, b, c1: { x: a.x + ta.x * ra, y: a.y + ta.y * ra }, c2: { x: b.x - tb.x * rb, y: b.y - tb.y * rb } };
  });
}

/** The curve from `from` through `through` to `to`, with its label at `labelAt` of its length (half by default). */
export function curveThrough(from: Port, to: Port, through: readonly Point[], labelAt = 0.5): Curve {
  const parts = pieces(from, to, through);
  const path = `M${format(from.x)} ${format(from.y)}` + parts.map(({ c1, c2, b }) => ` C${format(c1.x)} ${format(c1.y)} ${format(c2.x)} ${format(c2.y)} ${format(b.x)} ${format(b.y)}`).join("");
  const samples: Point[] = [{ x: from.x, y: from.y }];
  for (const { a, c1, c2, b } of parts) {
    for (let step = 1; step < SAMPLES; step++) samples.push(bezier(a, c1, c2, b, step / SAMPLES));
    samples.push({ x: b.x, y: b.y });
  }
  return { path, samples, label: alongCurve(samples, labelAt) };
}

type Cubic = readonly [Point, Point, Point, Point];
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** The part of a cubic between t0 and t1 (de Casteljau). */
function part([a, c1, c2, b]: Cubic, t0: number, t1: number): Cubic {
  const cut = ([p, q, r, s]: Cubic, t: number): [Cubic, Cubic] => {
    const pq = mix(p, q, t), qr = mix(q, r, t), rs = mix(r, s, t), m1 = mix(pq, qr, t), m2 = mix(qr, rs, t), m = mix(m1, m2, t);
    return [[p, pq, m1, m], [m, m2, rs, s]];
  };
  const head = t1 < 1 ? cut([a, c1, c2, b], t1)[0] : ([a, c1, c2, b] as Cubic);
  return t0 > 0 ? cut(head, t0 / t1)[1] : head;
}
/**
 * The curve's path with a jump (a small arc of the boardRoute HOP radius) at each of `hops`, distances along its samples where it crosses
 * a line laid before it. A jump that does not fit inside one piece, or overlaps the one before it, is left out.
 */
export function hoppedCurve(from: Port, to: Port, through: readonly Point[], hops: readonly number[]): string {
  const parts = pieces(from, to, through), { samples } = curveThrough(from, to, through);
  const walked = [0];
  for (let index = 1; index < samples.length; index++) walked.push(walked[index - 1]! + distance(samples[index - 1]!, samples[index]!));
  // The piece and its parameter at a distance along the samples.
  const at = (s: number) => {
    let index = walked.findIndex(w => w >= s);
    if (index <= 0) return { piece: 0, t: 0 };
    const length = walked[index]! - walked[index - 1]!, step = index - 1 + (length ? (s - walked[index - 1]!) / length : 0);
    return { piece: Math.min(parts.length - 1, Math.floor(step / SAMPLES)), t: step / SAMPLES - Math.min(parts.length - 1, Math.floor(step / SAMPLES)) };
  };
  const jumps: { piece: number; t0: number; t1: number }[] = [];
  let free = 0;
  for (const s of [...hops].sort((p, q) => p - q)) {
    const start = at(s - HOP), end = at(s + HOP);
    if (s - HOP < Math.max(free, 1) || s + HOP > walked.at(-1)! - 1 || start.piece !== end.piece || end.t >= 1) continue;
    jumps.push({ piece: start.piece, t0: start.t, t1: end.t });
    free = s + HOP;
  }
  const point = (p: Point) => `${format(p.x)} ${format(p.y)}`;
  let d = `M${point(from)}`;
  parts.forEach(({ a, c1, c2, b }, index) => {
    const cubic: Cubic = [a, c1, c2, b];
    let t = 0;
    for (const jump of jumps.filter(j => j.piece === index)) {
      const [, p1, p2, q] = part(cubic, t, jump.t0), [, , , landing] = part(cubic, jump.t0, jump.t1);
      // Across: the arc bulges up; down: to the right, whichever way the line runs (as an elbow's jump).
      const dx = landing.x - q.x, dy = landing.y - q.y, sweep = (Math.abs(dx) >= Math.abs(dy) ? dx : dy) > 0 ? 1 : 0;
      d += ` C${point(p1)} ${point(p2)} ${point(q)}A${HOP} ${HOP} 0 0 ${sweep} ${point(landing)}`;
      t = jump.t1;
    }
    const [, p1, p2, q] = part(cubic, t, 1);
    d += ` C${point(p1)} ${point(p2)} ${point(q)}`;
  });
  return d;
}

/** The point `at` (0–1) of the way along a sampled line. */
export function alongCurve(samples: readonly Point[], at: number): Point {
  const lengths = samples.slice(1).map((p, index) => distance(samples[index]!, p));
  let left = Math.min(1, Math.max(0, at)) * lengths.reduce((sum, length) => sum + length, 0);
  for (const [index, length] of lengths.entries()) {
    if (length > 0 && left <= length) {
      const a = samples[index]!, b = samples[index + 1]!, f = left / length;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    left -= length;
  }
  return { ...samples.at(-1)! };
}

/** How far along a sampled line (0–1) the point nearest to `p` lies, how far `p` is from it, and the sample before it. */
export function fractionOnCurve(samples: readonly Point[], p: Point): { at: number; distance: number; index: number } {
  let walked = 0, best = { at: 0, distance: Infinity, index: 0 };
  for (let index = 0; index < samples.length - 1; index++) {
    const a = samples[index]!, b = samples[index + 1]!, length = distance(a, b);
    const f = length ? Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length))) : 0;
    const q = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, off = distance(p, q);
    if (off < best.distance) best = { at: walked + length * f, distance: off, index };
    walked += length;
  }
  return { ...best, at: walked ? best.at / walked : 0 };
}

/** The waypoints with `p` added where the line was pressed: between the two anchors of the piece nearest to it. */
export function insertWaypoint(from: Port, to: Port, through: readonly Point[], p: Point): { points: Point[]; index: number } {
  const { samples } = curveThrough(from, to, through), index = Math.min(through.length, Math.floor(fractionOnCurve(samples, p).index / SAMPLES));
  return { points: [...through.slice(0, index), { x: p.x, y: p.y }, ...through.slice(index)], index };
}

/** The middle of each piece: where a new point is offered (a ghost handle). */
export function pieceMiddles(from: Port, to: Port, through: readonly Point[]): Point[] {
  return pieces(from, to, through).map(({ a, c1, c2, b }) => bezier(a, c1, c2, b, 0.5));
}
