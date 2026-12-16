// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Geometry } from "./boardApi";
import { autoSides } from "./boardFlow";
import { curveThrough } from "./boardCurve";
import { cardsNear, crossings, roundedLine, routeElbow, simplify, type Point } from "./boardRoute";
import { createRouter, keepObstacles, type RouteInput } from "./boardRouting";

// As it is, watched: which lines look for the cards near them.
vi.mock("./boardRoute", async importOriginal => {
  const original = await importOriginal<typeof import("./boardRoute")>();
  return { ...original, cardsNear: vi.fn(original.cardsNear), routeElbow: vi.fn(original.routeElbow) };
});

type Card = Geometry & { id: string };
const segments = (points: readonly Point[]) => points.slice(1).map((point, index) => [points[index]!, point] as const);
/** How long the routes run on top of each other and how often they cross, over every pair. */
function tangles(routes: readonly (readonly Point[])[]) {
  let overlap = 0, crossings = 0;
  routes.forEach((one, i) => routes.slice(i + 1).forEach(other => segments(one).forEach(([p, q]) => segments(other).forEach(([r, s]) => {
    const [x1, x2, y1, y2] = [Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.y, q.y), Math.max(p.y, q.y)];
    const [u1, u2, v1, v2] = [Math.min(r.x, s.x), Math.max(r.x, s.x), Math.min(r.y, s.y), Math.max(r.y, s.y)];
    if (y1 === y2 && v1 === v2 && y1 === v1) overlap += Math.max(0, Math.min(x2, u2) - Math.max(x1, u1));
    else if (x1 === x2 && u1 === u2 && x1 === u1) overlap += Math.max(0, Math.min(y2, v2) - Math.max(y1, v1));
    else if (y1 === y2 && u1 === u2 && u1 > x1 && u1 < x2 && y1 > v1 && y1 < v2) crossings++;
    else if (x1 === x2 && v1 === v2 && v1 > y1 && v1 < y2 && x1 > u1 && x1 < u2) crossings++;
  }))));
  return { overlap, crossings };
}
const input = (id: string, source: Card, target: Card, more: Partial<RouteInput> = {}): RouteInput => {
  const [fromSide, toSide] = autoSides(source, target);
  return { id, source: source.id, target: target.id, sourceBox: source, targetBox: target, fromSide, toSide, ...more };
};

describe("connectors routed together", () => {
  // Two columns of cards, every one on the left joined to every one on the right: a knot of lines through one corridor.
  const left: Card[] = [0, 1, 2].map(i => ({ id: `l${i}`, x: 0, y: i * 160, width: 120, height: 80 }));
  const right: Card[] = [0, 1, 2].map(i => ({ id: `r${i}`, x: 520, y: i * 160 + 40, width: 120, height: 80 }));
  const cards = [...left, ...right];
  const inputs = left.flatMap(a => right.map(b => input(`${a.id}-${b.id}`, a, b)));

  it("run beside each other instead of on top of each other, and jump where they still cross", () => {
    const alone = inputs.map(one => routeElbow(
      { x: one.sourceBox.x + one.sourceBox.width, y: one.sourceBox.y + one.sourceBox.height / 2, side: one.fromSide },
      { x: one.targetBox.x, y: one.targetBox.y + one.targetBox.height / 2, side: one.toSide },
      [one.sourceBox, one.targetBox, ...cardsNear(cards, one.sourceBox, one.targetBox, [one.source, one.target])]));
    const routes = [...createRouter()(inputs, cards).values()];
    const before = tangles(alone), after = tangles(routes.map(route => simplify(route.points)));
    expect(before.overlap).toBeGreaterThan(1000);
    expect(after.overlap).toBe(0);
    // Lines that ran on top of each other now cross where they part; each crossing is a jump, unless it falls in a rounded corner.
    const jumps = routes.reduce((sum, route) => sum + (route.path.match(/A/g)?.length ?? 0), 0);
    expect(jumps).toBeGreaterThan(0);
    expect(jumps).toBeLessThanOrEqual(after.crossings);
  });

  it("go round a line instead of crossing it when the way round costs about as much", () => {
    // A line across the middle between two ends: the plain elbow turns down through it, one avoiding it turns at its stub.
    const across = [{ x: 330, y: 100 }, { x: 420, y: 100 }];
    const from = { x: 0, y: 0, side: "right" as const }, to = { x: 400, y: 200, side: "left" as const };
    expect(tangles([across, routeElbow(from, to, [])]).crossings).toBe(1);
    expect(tangles([across, routeElbow(from, to, [], { avoid: [across] })]).crossings).toBe(0);
  });

  it("come out the same whatever order they are given in", () => {
    const one = createRouter()(inputs, cards), other = createRouter()([...inputs].reverse(), cards);
    for (const [id, route] of one) expect(other.get(id)!.path).toBe(route.path);
  });

  it("jump a line they cross with a small arc, only the one laid later of the two", () => {
    const a: Card = { id: "a", x: 0, y: 100, width: 80, height: 60 }, b: Card = { id: "b", x: 400, y: 100, width: 80, height: 60 };
    const c: Card = { id: "c", x: 200, y: -200, width: 80, height: 60 }, d: Card = { id: "d", x: 200, y: 400, width: 80, height: 60 };
    const routes = createRouter()([input("1", a, b), input("2", c, d)], [a, b, c, d]);
    expect(routes.get("1")!.path).not.toContain("A");
    expect(routes.get("2")!.path).toMatch(/A5 5 0 0 [01] /);
  });

  it("route again only what a moved card touches while it is dragged, the rest when the drag ends", () => {
    const route = createRouter();
    const first = route(inputs, cards);
    const moved = { ...left[0]!, y: -100 };
    const dragged = inputs.map(one => (one.source === moved.id ? { ...one, sourceBox: moved } : one));
    const during = route(dragged, cards, false);
    for (const [id, result] of during) {
      if (id.startsWith("l0-")) expect(result.points).not.toEqual(first.get(id)!.points);
      // Another line holds still while the drag runs: its route stays (its hops may follow the moved line).
      else expect(result.points).toBe(first.get(id)!.points);
    }
    const after = route(dragged, cards.map(card => (card.id === moved.id ? moved : card)));
    expect(createRouter()(dragged, cards.map(card => (card.id === moved.id ? moved : card))).get("l2-r2")!.path).toBe(after.get("l2-r2")!.path);
  });

  it("route again when an end's card is resized round a port that stays where it was", () => {
    // Both ends on the top sides: a taller first card does not move its port, but the line must now go round its new bottom.
    const a: Card = { id: "a", x: 0, y: 0, width: 100, height: 60 }, b: Card = { id: "b", x: 0, y: 300, width: 100, height: 60 };
    const route = createRouter(), one = (box: Card) => [input("1", box, b, { fromSide: "top", toSide: "top" })];
    route(one(a), [a, b]);
    const taller = { ...a, height: 270 };
    expect(route(one(taller), [taller, b]).get("1")!.path).toBe(createRouter()(one(taller), [taller, b]).get("1")!.path);
  });

  it("follows corners placed by hand, ends on a connection point and puts the label where it was slid to", () => {
    const [a, b] = [left[0]!, right[2]!];
    const corners = [{ x: 300, y: 40 }, { x: 300, y: 360 }];
    const routes = createRouter()([input("m", a, b, { fromAt: 0, corners, labelAt: 0.25 })], cards);
    const m = routes.get("m")!;
    expect(m.manual).toBe(true);
    expect(m.from).toEqual({ x: 120, y: 0, side: "right" });
    expect(m.points).toContainEqual({ x: 300, y: 360 });
    expect(m.label).not.toEqual(createRouter()([input("m", a, b, { fromAt: 0, corners })], cards).get("m")!.label);
  });

  it("looks for the cards near each line again only when the cards changed, not when a card's text did", () => {
    expect(keepObstacles(cards, cards.map(card => ({ ...card })))).toBe(cards);
    const moved = cards.map(card => (card.id === "r2" ? { ...card, y: card.y + 8 } : card));
    expect(keepObstacles(cards, moved)).toBe(moved);
    const route = createRouter(), first = route(inputs, cards);
    vi.mocked(cardsNear).mockClear();
    expect(route(inputs, cards)).toEqual(first);
    expect(cardsNear).not.toHaveBeenCalled();
    // A new array (a card moved): every line looks again, once while it stays, the lines that kept their route too.
    const other = [...cards];
    route(inputs, other);
    expect(cardsNear).toHaveBeenCalledTimes(inputs.length);
    vi.mocked(cardsNear).mockClear();
    route(inputs, other);
    expect(cardsNear).not.toHaveBeenCalled();
  });

  it("spreads the ends that share a side so they do not leave on one line", () => {
    const routes = createRouter()(inputs, cards);
    const starts = inputs.filter(one => one.source === "l1").map(one => routes.get(one.id)!.from.y);
    expect(new Set(starts).size).toBe(3);
  });
});

describe("curved and straight connectors routed with the others", () => {
  const a: Card = { id: "a", x: 0, y: 0, width: 120, height: 80 }, b: Card = { id: "b", x: 600, y: 0, width: 120, height: 80 };
  const between: Card = { id: "m", x: 300, y: -20, width: 120, height: 120 };
  /** Whether a polyline passes through a box's inside. */
  const through = (line: readonly Point[], box: Geometry) => line.some((p, i) => {
    const q = line[i + 1];
    if (!q) return false;
    for (let s = 0; s <= 20; s++) { const x = p.x + ((q.x - p.x) * s) / 20, y = p.y + ((q.y - p.y) * s) / 20; if (x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height) return true; }
    return false;
  });

  it("draw a curve round a card in its way, and the plain curve while the way is clear", () => {
    const clear = createRouter()([input("c", a, b, { route: "curved" })], [a, b]).get("c")!;
    expect(clear.path).toBe(curveThrough(clear.from, clear.to, []).path);
    const blocked = createRouter()([input("c", a, b, { route: "curved" })], [a, b, between]).get("c")!;
    expect(through(clear.line, between)).toBe(true);
    expect(through(blocked.line, between)).toBe(false);
    // Smooth: its corners are wide arcs, no right angles.
    expect(blocked.path).toMatch(/Q/);
  });

  it("keep a curve bent by hand where the person put it, and a straight line straight", () => {
    const corners = [{ x: 360, y: 200 }];
    const bent = createRouter()([input("c", a, b, { route: "curved", corners })], [a, b, between]).get("c")!;
    expect(bent.manual).toBe(true);
    expect(bent.path).toBe(curveThrough(bent.from, bent.to, corners).path);
    const straight = createRouter()([input("s", a, b, { route: "straight" })], [a, b, between]).get("s")!;
    expect(straight.path).toBe(`M${straight.from.x} ${straight.from.y}L${straight.to.x} ${straight.to.y}`);
  });

  it("spread the ends that share a side, as elbows do", () => {
    const targets: Card[] = [0, 1, 2].map(i => ({ id: `t${i}`, x: 500, y: i * 140 - 140, width: 100, height: 60 }));
    const routes = createRouter()(targets.map((target, i) => input(`k${i}`, a, target, { route: i ? "straight" : "curved" })), [a, ...targets]);
    expect(new Set([...routes.values()].map(route => route.from.y)).size).toBe(3);
  });

  it("jump a line laid before them, and an elbow jumps a straight line laid before it", () => {
    const c: Card = { id: "c", x: 300, y: -300, width: 80, height: 60 }, d: Card = { id: "d", x: 300, y: 300, width: 80, height: 60 };
    const elbowFirst = createRouter()([input("1", a, b), input("2", c, d, { route: "straight" })], [a, b, c, d]);
    expect(elbowFirst.get("2")!.path).toMatch(/A5 5 0 0 [01] /);
    const curveLater = createRouter()([input("1", a, b, { route: "straight" }), input("2", c, d, { route: "curved" })], [a, b, c, d]);
    expect(curveLater.get("2")!.path).toMatch(/A5 5 0 0 [01] /);
    const elbowLater = createRouter()([input("1", c, d, { route: "straight" }), input("2", a, b)], [a, b, c, d]);
    expect(elbowLater.get("2")!.path).toMatch(/A5 5 0 0 [01] /);
  });

  it("jump a curve where they cross it on one of its samples, and not at an elbow's corner they only touch", () => {
    // The curve between two cards level with each other is straight, and its middle sample lies exactly on the vertical line.
    const c: Card = { id: "c", x: 320, y: -300, width: 80, height: 60 }, d: Card = { id: "d", x: 320, y: 300, width: 80, height: 60 };
    const routes = createRouter()([input("1", a, b, { route: "curved" }), input("2", c, d, { route: "straight" })], [a, b, c, d]);
    expect(routes.get("2")!.path).toMatch(/A5 5 0 0 [01] /);
    // Nor on the middle point of a curve's wide corner round a card, a turn of 28°.
    const corner = roundedLine([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }], 48);
    expect(corner).toContainEqual({ x: 188, y: 12 });
    expect(crossings([{ x: 188, y: -50 }, { x: 188, y: 100 }], [corner])[0]).toHaveLength(1);
    // A line through an elbow's corner touches it there and does not jump.
    expect(crossings([{ x: 0, y: 50 }, { x: 100, y: 50 }], [[{ x: 50, y: 0 }, { x: 50, y: 50 }, { x: 80, y: 50 }]])).toEqual([[]]);
  });
});

describe("connector labels", () => {
  const a: Card = { id: "a", x: 0, y: 0, width: 120, height: 80 }, b: Card = { id: "b", x: 600, y: 0, width: 120, height: 80 };
  /** The label's box as the router reckons it: about 7 px a letter, one line. */
  const box = (at: Point, text: string) => { const width = Math.min(240, 18 + 7 * text.length); return { x1: at.x - width / 2, x2: at.x + width / 2, y1: at.y - 12, y2: at.y + 12 }; };
  const overlap = (p: ReturnType<typeof box>, q: { x1: number; x2: number; y1: number; y2: number }) => p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2;
  const boxOfCard = (card: Card) => ({ x1: card.x, x2: card.x + card.width, y1: card.y, y2: card.y + card.height });

  it("moves along its line off a card that sits on the line's middle", () => {
    const sitting: Card = { id: "m", x: 320, y: 20, width: 80, height: 40 };
    const route = createRouter()([input("1", a, b, { route: "straight", label: "schváleno" })], [a, b, sitting]).get("1")!;
    expect(route.label.y).toBe(40);
    expect(overlap(box(route.label, "schváleno"), boxOfCard(sitting))).toBe(false);
  });

  it("moves off the label of a line laid before it, and stays where it was slid to by hand", () => {
    // Two lines between the same cards run 16 px apart: their labels in the middle would cover each other.
    const routes = createRouter()([input("1", a, b, { route: "straight", label: "první" }), input("2", a, b, { route: "straight", label: "druhý" })], [a, b]);
    const one = routes.get("1")!.label, two = routes.get("2")!.label;
    expect(one.x).toBe(360);
    expect(overlap(box(one, "první"), box(two, "druhý"))).toBe(false);
    const slid = createRouter()([input("1", a, b, { route: "straight", label: "první" }), input("2", a, b, { route: "straight", label: "druhý", labelAt: 0.5 })], [a, b]);
    expect(slid.get("2")!.label.x).toBe(360);
  });

  it("comes back to the middle when the label that pushed it away goes, once a drag ends, or when its line is deleted", () => {
    // Ends on fixed connection points: the second line's route never changes, only the first one's label moves.
    const one = (at: number) => input("1", a, b, { route: "straight", label: "první", fromAt: at, toAt: at });
    const two = input("2", a, b, { route: "straight", label: "druhý", fromAt: 0.6, toAt: 0.6 });
    const route = createRouter();
    expect(route([one(0.4), two], [a, b]).get("2")!.label.x).not.toBe(360);
    // The first line is dragged up out of the way: the other label holds still while the drag runs, and takes the middle when it ends.
    expect(route([one(0.1), two], [a, b], false).get("2")!.label.x).not.toBe(360);
    expect(route([one(0.1), two], [a, b]).get("2")!.label.x).toBe(360);
    const again = createRouter();
    again([one(0.4), two], [a, b]);
    expect(again([two], [a, b]).get("2")!.label.x).toBe(360);
  });

  it("moves off another connector's line too, when a free spot along its own is there", () => {
    // A vertical line laid through the middle of the first line's label.
    const c: Card = { id: "c", x: 320, y: -300, width: 80, height: 60 }, d: Card = { id: "d", x: 320, y: 300, width: 80, height: 60 };
    const routes = createRouter()([input("1", a, b, { route: "straight", label: "schváleno" }), input("2", c, d, { route: "straight" })], [a, b, c, d]);
    const at = routes.get("1")!.label;
    expect(Math.abs(at.x - 360)).toBeGreaterThan(40);
  });

  it("keeps clear of other lines only once the gesture ends: a drag frame places a moved line's label off cards and labels alone", () => {
    const c: Card = { id: "c", x: 320, y: -300, width: 80, height: 60 }, d: Card = { id: "d", x: 320, y: 300, width: 80, height: 60 };
    const lines = [input("1", a, b, { route: "straight", label: "schváleno" }), input("2", c, d, { route: "straight" })];
    const route = createRouter();
    // The frame of a drag: the label stays in the middle, on the other line (testing every nearby line for each moved label cost a frame).
    expect(route(lines, [a, b, c, d], false).get("1")!.label.x).toBe(360);
    // Dropped: it moves off that line.
    expect(Math.abs(route(lines, [a, b, c, d]).get("1")!.label.x - 360)).toBeGreaterThan(40);
  });

  it("stays in the middle without a text", () => {
    const sitting: Card = { id: "m", x: 320, y: 20, width: 80, height: 40 };
    expect(createRouter()([input("1", a, b, { route: "straight" })], [a, b, sitting]).get("1")!.label).toEqual({ x: 360, y: 40 });
  });
});

describe("a board of 450 items", () => {
  // As the browser test's seedBig (ux-boards.spec.ts BD2): six frames of 40 cards, 34 connectors in each.
  const cards: Card[] = [], inputs: RouteInput[] = [];
  for (let f = 0; f < 6; f++) {
    const fx = (f % 3) * 1500, fy = Math.floor(f / 3) * 1300;
    let previous: Card | undefined;
    for (let i = 0; i < 40; i++) {
      const card: Card = { id: `c${f}-${String(i).padStart(2, "0")}`, x: fx + 40 + (i % 8) * 165, y: fy + 70 + Math.floor(i / 8) * 215, width: 150, height: i % 3 === 0 ? 150 : i % 3 === 1 ? 90 : 50 };
      cards.push(card);
      if (previous && i % 8 !== 0) inputs.push(input(`e${f}-${i}`, previous, card));
      previous = card;
    }
    // And, harder than the browser test's board, 17 long connectors across each frame, through the cards between their ends.
    const frame = cards.slice(-40);
    for (let i = 0; i < 17; i++) inputs.push(input(`x${f}-${i}`, frame[i]!, frame[(i * 7 + 13) % 40]!));
  }
  it("routes a board over several budgeted calls to the same lines one call draws", () => {
    const whole = createRouter()(inputs, cards);
    const sliced = createRouter();
    let result = sliced(inputs, cards, true, 0), calls = 1;
    // Every line has a route from the first call; the ones past the budget keep clear of cards only until a later call.
    expect(result.size).toBe(whole.size);
    while (sliced.pending() && calls < 1000) { result = sliced(inputs, cards, true, 0); calls++; }
    expect(calls).toBeGreaterThan(1);
    for (const [id, route] of whole) expect(result.get(id)!.path).toBe(route.path);
  });

  it("places labels within the same frame budget, the rest in later calls, to the labels one call places", () => {
    // Straight lines: their routes do not depend on the budget, only their labels do. Twenty level lines, and four vertical ones through
    // the middle of every level line's label.
    const left = Array.from({ length: 20 }, (_, i): Card => ({ id: `l${i}`, x: 0, y: i * 100, width: 100, height: 60 }));
    const right = Array.from({ length: 20 }, (_, i): Card => ({ id: `r${i}`, x: 800, y: i * 100, width: 100, height: 60 }));
    const top = Array.from({ length: 4 }, (_, i): Card => ({ id: `t${i}`, x: 400 + i * 30, y: -400, width: 100, height: 60 }));
    const bottom = Array.from({ length: 4 }, (_, i): Card => ({ id: `b${i}`, x: 400 + i * 30, y: 2400, width: 100, height: 60 }));
    const all = [...left, ...right, ...top, ...bottom];
    const lines = [...left.map((l, i) => input(`h${i}`, l, right[i]!, { route: "straight", label: "schváleno" })), ...top.map((t, i) => input(`v${i}`, t, bottom[i]!, { route: "straight" }))];
    const whole = createRouter()(lines, all);
    const sliced = createRouter();
    let result = sliced(lines, all, true, 0), calls = 1;
    // Past a budget a label stands where the cards and labels alone put it (still on a vertical line), and the call says more is to come.
    expect(sliced.pending()).toBe(true);
    const off = (done: ReadonlyMap<string, { label: Point }>) => lines.filter(one => one.id.startsWith("h") && done.get(one.id)!.label.x !== whole.get(one.id)!.label.x).length;
    expect(off(whole)).toBe(0);
    expect(off(result)).toBeGreaterThan(0);
    while (sliced.pending() && calls < 2000) { result = sliced(lines, all, true, 0); calls++; }
    expect(off(result)).toBe(0);
    for (const [id, route] of whole) expect(result.get(id)!.label).toEqual(route.label);
  });

  it("carries a line whose two ends move together in a drag frame (no search), and routes it round the cards once the gesture ends", () => {
    const route = createRouter();
    const first = route(inputs, cards);
    // Both ends of e0-1 (and nothing else) move 40 px along: the line is its old route shifted, found without a search.
    const by = { x: 40, y: 24 }, one = inputs.find(line => line.id === "e0-1")!;
    const a = { ...one.sourceBox, x: one.sourceBox.x + by.x, y: one.sourceBox.y + by.y }, b = { ...one.targetBox, x: one.targetBox.x + by.x, y: one.targetBox.y + by.y };
    const moved = inputs.map(line => (line.id === "e0-1" ? { ...line, sourceBox: a, targetBox: b } : line));
    const all = cards.map(card => (card.id === one.source ? { ...card, ...a } : card.id === one.target ? { ...card, ...b } : card));
    vi.mocked(routeElbow).mockClear();
    vi.mocked(cardsNear).mockClear();
    const frame = route(moved, all, false).get("e0-1")!;
    expect(routeElbow).not.toHaveBeenCalled();
    expect(cardsNear).not.toHaveBeenCalled();
    expect(frame.points).toEqual(first.get("e0-1")!.points.map(p => ({ x: p.x + by.x, y: p.y + by.y })));
    // Dropped: routed anew, as a router that never saw the drag routes it.
    const dropped = route(moved, all).get("e0-1")!;
    expect(dropped.path).toBe(createRouter()(moved, all).get("e0-1")!.path);
  });

  it("routes all connectors at once, then in a drag frame redraws only the lines the moved card touches", () => {
    const route = createRouter();
    const open = route(inputs, cards);
    // A drag frame: one card moves 8 px; only its connectors (and lines whose hops they change) get a new result.
    const moved = { ...cards[17]!, x: cards[17]!.x + 8 };
    const frame = route(inputs.map(one => (one.source === moved.id ? { ...one, sourceBox: moved } : one.target === moved.id ? { ...one, targetBox: moved } : one)), cards, false);
    const own = inputs.filter(one => one.source === moved.id || one.target === moved.id).map(one => one.id);
    const redrawn = [...frame].filter(([id, result]) => open.get(id) !== result).map(([id]) => id);
    expect(redrawn).toEqual(expect.arrayContaining(own));
    expect(redrawn.length).toBeLessThan(own.length + 20);
  });
});
