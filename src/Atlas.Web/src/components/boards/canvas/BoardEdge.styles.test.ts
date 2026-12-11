// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The connector's drawing rules that jsdom cannot lay out, each of which once broke: a label as wide as its text, the line in its own
 * colour while selected, the flow's dashes looping without a jump.
 */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const edge = read("src/components/boards/canvas/BoardEdge.vue");
const style = edge.slice(edge.indexOf("<style>"));
const motion = read("src/motion.css");
/** The declarations of every rule whose selector matches `selector`. */
const rules = (css: string, selector: RegExp) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head, body]) => ({ head: head!.trim(), body: body! })).filter(rule => selector.test(rule.head));
const declared = (selector: RegExp) => rules(style, selector).map(rule => rule.body).join();

describe("BoardEdge styles", () => {
  it("sizes a label to its text, not to the editor's containment, and wraps it only between words at its widest", () => {
    const label = declared(/^\.board-edge-label$/);
    expect(label).toMatch(/(^|;|\s)width:\s*max-content/);
    expect(label).toMatch(/max-width:\s*\d+px/);
    // The editor's body is a size container and its blocks skip their layout off screen: both 0 wide to a label sized by its content
    // (the label was its padding, a letter a line).
    expect(declared(/^\.board-edge-label\b.*\.editor-body$/)).toMatch(/container-type:\s*normal/);
    expect(declared(/^\.board-edge-label\b.*\.ProseMirror > \*$/)).toMatch(/content-visibility:\s*visible/);
    // Its text breaks anywhere (a card's narrow column); a label's between words.
    expect(declared(/^\.board-edge-label\b.*\.editor-body$/)).toMatch(/overflow-wrap:\s*break-word/);
    // An empty label being written has room for its placeholder, over the editor's own min-width: 0 (as specific, loaded later).
    expect(declared(/^\.board-edge-label \.board-edge-field:has\(\.is-editor-empty\)$/)).toMatch(/min-width:\s*120px/);
  });

  it("keeps the connector's own colour on its line when it is selected or focused: selection shows beside the line, not instead of it", () => {
    const strokes = rules(style, /\.board-edge-line/).filter(rule => /selected|focus/.test(rule.head) && /(^|;|\s)stroke:/.test(rule.body));
    // Vue Flow paints a selected or focused edge's path grey (style.css), more specific than the line's own rule.
    expect(strokes.some(rule => /\.vue-flow__edge:is\([^)]*\.selected[^)]*:focus[^)]*\) \.board-edge \.board-edge-line/.test(rule.head))).toBe(true);
    for (const rule of strokes) expect(rule.body, rule.head).toMatch(/(^|;|\s)stroke:\s*var\(--board-edge\)/);
    // The selection is a pale accent band under the line (a glow merged into a dark line).
    expect(declared(/^\.board-edge-halo$/)).toMatch(/stroke:\s*var\(--accent\)/);
    expect(edge).toMatch(/<path v-if="selected"[^>]*class="board-edge-halo"/);
  });

  it("rings a connector focused from the keyboard with a 2 px accent outline 2 px off its line, unlike the selection's band", () => {
    expect(edge).toMatch(/<g v-if="selected" class="board-edge-focus"[^>]*>\s*<path :d="geometry\[0\]" class="board-edge-focus-ring" \/>\s*<path :d="geometry\[0\]" class="board-edge-focus-gap" \/>/);
    expect(declared(/^\.board-edge-focus$/)).toMatch(/display:\s*none/);
    expect(declared(/^\.vue-flow__edge:focus-visible \.board-edge-focus$/)).toMatch(/display:\s*inline/);
    // Ring and gap are strokes around the line: (ring − gap) / 2 is the outline's 2 px, (gap − line) / 2 its offset of about 2 px.
    const width = (selector: RegExp) => Number(/stroke-width:\s*([\d.]+)/.exec(declared(selector))![1]);
    for (const [thick, line] of [["", 2.5], ['\\[data-thickness="l"\\]', 4]] as const) {
      const ring = width(new RegExp(`^\\.board-edge${thick} \\.board-edge-focus-ring$`)), gap = width(new RegExp(`^\\.board-edge${thick} \\.board-edge-focus-gap$`));
      expect((ring - gap) / 2, thick || "m").toBe(2);
      expect((gap - line) / 2, thick || "m").toBeGreaterThanOrEqual(2);
    }
    expect(declared(/^\.board-edge-focus-ring$/)).toMatch(/stroke:\s*var\(--accent\)/);
    expect(declared(/^\.board-edge-focus-gap$/)).toMatch(/stroke:\s*var\(--board-surface\)/);
    // No glow that reads as the selection's band any more.
    expect(declared(/:focus-visible \.board-edge-line$/)).not.toMatch(/filter:/);
  });

  it("draws a white connector from the surface and a black one from the text in both themes, so they never look alike", () => {
    expect(declared(/^\.board-edge\[data-board-color="white"\]$/)).toMatch(/var\(--surface\)/);
    expect(declared(/^\.board-edge\[data-board-color="black"\]$/)).toMatch(/--board-edge:\s*var\(--text\)/);
    // In a dark theme the text is light: a white drawn from the text there (once 85 %) was the black one.
    expect(rules(style, /data-mode="dark"\].*\[data-board-color="(white|black)"\]/)).toEqual([]);
  });

  it("fades a label out when it is taken away, its layer staying until the fade ends", () => {
    expect(edge).toMatch(/<Transition name="board-edge-label" @after-leave="labelShown = !!label \|\| editing">/);
    expect(edge).toMatch(/<svg v-if="merged \|\| labelShown \|\| editing \|\| popoverShown">/);
    expect(declared(/^\.board-edge-label-leave-active$/)).toMatch(/animation:\s*st-fade-out var\(--atlas-motion-[a-z]+\) var\(--atlas-ease-[a-z-]+\)/);
  });

  it("loops the flow by whole dash periods, so the dashes never jump back when the animation starts over", () => {
    const offset = Math.abs(Number(/@keyframes atlas-dash-flow\s*\{\s*to\s*\{\s*stroke-dashoffset:\s*(-?[\d.]+)/.exec(motion)![1]));
    const periods = rules(style, /\.board-edge-flow/).flatMap(rule => [...rule.body.matchAll(/stroke-dasharray:\s*([\d.\s]+)/g)])
      .map(([, dashes]) => dashes!.trim().split(/\s+/).map(Number).reduce((a, b) => a + b, 0));
    expect(periods.length).toBeGreaterThan(1);
    for (const period of periods) expect(offset % period, `period ${period} of ${offset}`).toBe(0);
  });
});
