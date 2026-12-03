// @vitest-environment node
import { describe, expect, it } from "vitest";
import { routeElbow, simplify, type Point, type Port } from "./boardRoute";
import { manualRoute, moveSegment, settle, snapSegment, splitSegment } from "./boardRouteManual";

const segments = (points: readonly Point[]) => points.slice(1).map((point, index) => [points[index]!, point] as const);
const orthogonal = (points: readonly Point[]) => segments(points).every(([a, b]) => a.x === b.x || a.y === b.y);
/** How long two routes run on top of each other. */
const shared = (a: readonly Point[], b: readonly Point[]) => segments(a).reduce((sum, [p, q]) => sum + segments(b).reduce((inner, [r, s]) => {
  if (p.y === q.y && r.y === s.y && p.y === r.y) return inner + Math.max(0, Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) - Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x)));
  if (p.x === q.x && r.x === s.x && p.x === r.x) return inner + Math.max(0, Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) - Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y)));
  return inner;
}, 0), 0);

describe("connector routes edited by hand", () => {
  const from: Port = { x: 200, y: 50, side: "right" }, to: Port = { x: 600, y: 250, side: "left" };
  const auto = routeElbow(from, to, []);

  it("moves a middle segment across itself and stays in right angles from port to port", () => {
    const vertical = auto.findIndex((p, i) => i < auto.length - 1 && p.x === auto[i + 1]!.x);
    const route = manualRoute(from, to, moveSegment(auto, vertical, 320));
    expect(orthogonal(route)).toBe(true);
    expect(route[0]).toEqual({ x: 200, y: 50 });
    expect(route.at(-1)).toEqual({ x: 600, y: 250 });
    expect(route.some((p, i) => i < route.length - 1 && p.x === 320 && route[i + 1]!.x === 320)).toBe(true);
  });

  it("moves a segment at a port from its stub on, leaving the port the way its side faces", () => {
    const route = manualRoute(from, to, moveSegment(auto, 0, 10));
    expect(orthogonal(route)).toBe(true);
    expect(route[1]).toEqual({ x: 224, y: 50 });
    expect(route.some(p => p.y === 10)).toBe(true);
  });

  it("keeps the placed segment when an end moves, and reaches the moved port in right angles", () => {
    const corners = settle(from, to, moveSegment(auto, 1, 320));
    const moved: Port = { x: 640, y: 400, side: "left" };
    const route = manualRoute(from, moved, corners);
    expect(orthogonal(route)).toBe(true);
    expect(route.at(-1)).toEqual({ x: 640, y: 400 });
    expect(route.some((p, i) => i < route.length - 1 && p.x === 320 && route[i + 1]!.x === 320)).toBe(true);
  });

  it("splits a segment so one half moves, and merges a segment dragged in line with its neighbour", () => {
    const split = manualRoute(from, to, splitSegment(auto, 0, { x: 230, y: 50 }));
    expect(split.length).toBe(auto.length + 2);
    const jogged = manualRoute(from, to, moveSegment(split, 2, 90));
    expect(orthogonal(jogged)).toBe(true);
    expect(simplify(jogged).length).toBe(auto.length + 2);
    // Dragged back onto its neighbour's line: the jog is gone and the route is the automatic one again.
    expect(snapSegment(jogged, 2, 53)).toBe(50);
    expect(manualRoute(from, to, settle(from, to, moveSegment(jogged, 2, 50)))).toEqual(auto);
  });
});

describe("routes that avoid each other", () => {
  it("runs a second connector beside the first instead of on it", () => {
    const first = routeElbow({ x: 0, y: 0, side: "right" }, { x: 400, y: 200, side: "left" }, []);
    const plain = routeElbow({ x: 0, y: 40, side: "right" }, { x: 400, y: 160, side: "left" }, []);
    const beside = routeElbow({ x: 0, y: 40, side: "right" }, { x: 400, y: 160, side: "left" }, [], { avoid: [first] });
    expect(shared(first, plain)).toBeGreaterThan(0);
    expect(shared(first, beside)).toBe(0);
    expect(orthogonal(beside)).toBe(true);
  });
});
