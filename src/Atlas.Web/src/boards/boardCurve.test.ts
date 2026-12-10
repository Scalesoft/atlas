import { describe, expect, it } from "vitest";
import { alongCurve, curveThrough, fractionOnCurve, insertWaypoint } from "./boardCurve";
import type { Port } from "./boardRoute";

const from: Port = { x: 0, y: 0, side: "right" };
const to: Port = { x: 400, y: 200, side: "left" };
const numbers = (path: string) => path.match(/-?\d+(\.\d+)?/g)!.map(Number);

describe("curved connector", () => {
  it("leaves and enters along its ports' sides and passes through every waypoint the person placed", () => {
    const curve = curveThrough(from, to, [{ x: 120, y: 160 }, { x: 300, y: -40 }]);
    expect(curve.path.startsWith("M0 0 C")).toBe(true);
    // Three pieces: start → first point → second point → end, each ending exactly on its anchor.
    expect(curve.path.match(/C/g)).toHaveLength(3);
    const values = numbers(curve.path);
    expect(values.slice(-2)).toEqual([400, 200]);
    expect(curve.path).toContain(" 120 160 C");
    expect(curve.path).toContain(" 300 -40 C");
    // The first control point lies to the right of the start (out of its side), the last one to the left of the end (into it).
    expect(values[2]).toBeGreaterThan(0);
    expect(values[3]).toBe(0);
    expect(values.at(-4)).toBeLessThan(400);
    expect(values.at(-3)).toBe(200);
    expect(curve.samples[0]).toEqual({ x: 0, y: 0 });
    expect(curve.samples.at(-1)).toEqual({ x: 400, y: 200 });
  });

  it("puts the label halfway along the drawn line, or at the fraction it was slid to", () => {
    const straightish = curveThrough({ x: 0, y: 0, side: "right" }, { x: 400, y: 0, side: "left" }, []);
    expect(straightish.label.x).toBeCloseTo(200, 0);
    expect(straightish.label.y).toBeCloseTo(0, 5);
    const slid = curveThrough({ x: 0, y: 0, side: "right" }, { x: 400, y: 0, side: "left" }, [], 0.25);
    expect(slid.label.x).toBeCloseTo(100, 0);
    expect(alongCurve(straightish.samples, 0)).toEqual({ x: 0, y: 0 });
    expect(alongCurve(straightish.samples, 1)).toEqual({ x: 400, y: 0 });
  });

  it("finds how far along the line a point lies and how far it is from it", () => {
    const { samples } = curveThrough({ x: 0, y: 0, side: "right" }, { x: 400, y: 0, side: "left" }, []);
    const near = fractionOnCurve(samples, { x: 300, y: 12 });
    expect(near.at).toBeCloseTo(0.75, 1);
    expect(near.distance).toBeCloseTo(12, 0);
  });

  it("places a new waypoint between the anchors of the piece it was pressed on", () => {
    const through = [{ x: 200, y: 100 }];
    expect(insertWaypoint(from, to, through, { x: 80, y: 30 })).toEqual({ points: [{ x: 80, y: 30 }, { x: 200, y: 100 }], index: 0 });
    expect(insertWaypoint(from, to, through, { x: 320, y: 180 })).toEqual({ points: [{ x: 200, y: 100 }, { x: 320, y: 180 }], index: 1 });
    expect(insertWaypoint(from, to, [], { x: 200, y: 100 })).toEqual({ points: [{ x: 200, y: 100 }], index: 0 });
  });
});
