// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("printing from the browser", () => {
  it("is loaded by the application and drops the shell, the dock and the editing controls", () => {
    expect(readFileSync("src/main.ts", "utf8")).toContain('import "./print/screen.css";');
    const css = readFileSync("src/print/screen.css", "utf8");
    for (const part of [".sidebar", ".workspace-bar", ".workspace-panel", ".page-mobile-bar", ".bubble-menu", ".dh-wrap", ".tt-table-controls"])
      expect(css).toContain(part);
    expect(css).toContain("table-layout: fixed !important");
  });
});
