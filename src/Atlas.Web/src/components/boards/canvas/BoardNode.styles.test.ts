// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/* The frame's drawing rules that jsdom cannot lay out (BoardEdge.styles.test.ts has the connector's). */
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const node = read("src/components/boards/canvas/BoardNode.vue");
const style = node.slice(node.indexOf("<style"));
// The unscoped block: a scoped rule's last selector carries the node's attribute, which the editor's own elements do not.
const unscoped = node.slice(node.indexOf("<style>"));
const declared = (selector: RegExp, css = style) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, head]) => selector.test(head!.trim())).map(([, , body]) => body).join();

describe("BoardNode styles", () => {
  it("answers a hover on a card's connection handle with colour, never with its size (AGENTS.md: hover never moves or resizes)", () => {
    const hover = declared(/\.board-handle:hover$/);
    expect(hover).toMatch(/background/);
    expect(hover).not.toMatch(/scale|transform|width|height|padding|border-width/);
  });

  it("gives a frame's or group's name its text's width, on one line ending in an ellipsis within the frame", () => {
    // The editor's body is a size container and its blocks skip their layout off screen: both 0 wide to a name sized by its content
    // (the name was a letter a line, 10 px wide).
    expect(declared(/^\.board-frame-name\.board-text\b.*\.editor-body$/, unscoped)).toMatch(/container-type:\s*normal/);
    const line = declared(/^\.board-frame-name\.board-text\b.*\.ProseMirror > \*$/, unscoped);
    expect(line).toMatch(/content-visibility:\s*visible/);
    // One line (ProseMirror's own pre-wrap would wrap it), cut with an ellipsis where the frame ends.
    expect(line).toMatch(/white-space:\s*nowrap/);
    expect(line).toMatch(/overflow:\s*hidden/);
    expect(line).toMatch(/text-overflow:\s*ellipsis/);
    // The row is at most the frame's width and the name may shrink in it.
    expect(declared(/^\.board-frame-title$/)).toMatch(/max-width:\s*100%/);
    expect(declared(/^\.board-frame-name$/)).toMatch(/overflow:\s*hidden/);
  });

  it("draws the name in the frame's ink and weight on its row, which the text inherits (a scoped rule does not reach the text's root)", () => {
    // BoardText has several roots, so the node's scope attribute never reaches the editor's root: the name stayed regular, in the page's ink.
    const row = declared(/^\.board-frame-title, \.board-group-title$/);
    expect(row).toMatch(/color:\s*color-mix\(in oklab, var\(--appearance-fg, var\(--muted\)\) 80%, var\(--text\)\)/);
    expect(row).toMatch(/font-weight:\s*600/);
    expect(declared(/^\.board-frame-name$/)).not.toMatch(/(^|;|\s)color:|font-weight:/);
  });
});
