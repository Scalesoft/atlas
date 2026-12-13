// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestBlockMount } from "./blockMounting";

// Frames by hand, and a clock each grant moves on by as much as its mount costs.
let frames: (() => void)[] = [];
let now = 0;
beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { frames.push(callback); return frames.length; });
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => vi.unstubAllGlobals());
async function frame() {
  const due = frames;
  frames = [];
  for (const callback of due) callback();
  await vi.waitFor(() => Promise.resolve());
  await new Promise(resolve => setTimeout(resolve, 0));
}

describe("mounting the editors of a board's blocks", () => {
  it("mounts one costly block a frame, the ones in view first, so opening a board is no single long task", async () => {
    const mounted: string[] = [];
    const block = (name: string, visible: boolean, cost = 30) => requestBlockMount(() => { mounted.push(name); now += cost; }, () => visible);
    block("near", false);
    block("seen 1", true);
    block("seen 2", true);
    expect(mounted).toEqual([]);
    await frame();
    expect(mounted).toEqual(["seen 1"]);
    await frame();
    expect(mounted).toEqual(["seen 1", "seen 2"]);
    await frame();
    expect(mounted).toEqual(["seen 1", "seen 2", "near"]);
    await frame();
    expect(frames).toHaveLength(0);
  });

  it("mounts cheap blocks together within the frame's budget, and forgets one taken away before its turn", async () => {
    const mounted: string[] = [];
    const cancel = requestBlockMount(() => mounted.push("gone"), () => true);
    for (const name of ["a", "b", "c"]) requestBlockMount(() => { mounted.push(name); now += 3; }, () => true);
    cancel();
    await frame();
    // 3 ms each against an 8 ms budget: the third starts at 6 ms and still fits.
    expect(mounted).toEqual(["a", "b", "c"]);
  });
});
