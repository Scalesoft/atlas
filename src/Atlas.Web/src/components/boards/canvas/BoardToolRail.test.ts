import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import BoardToolRail from "./BoardToolRail.vue";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren(); });

describe("BoardToolRail", () => {
  it("asks the canvas for the components (its search beside the rail) instead of opening a menu of its own", async () => {
    wrapper = mount(BoardToolRail, { attachTo: document.body, props: { tool: "select", canEdit: true, canUndo: false, canRedo: false, canPickPage: false } });
    await wrapper.get("[data-board-tool=component]").trigger("click");
    expect(wrapper.emitted("components")).toHaveLength(1);
    expect(document.querySelector("[role=menu]")).toBeNull();
  });
});

describe("BoardToolRail on a phone", () => {
  it("wraps its row instead of scrolling it sideways, and gives a finger 44 px targets", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/boards/canvas/BoardToolRail.vue"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const horizontal = css.match(/\.board-rail\[aria-orientation="horizontal"\] \{([^}]*)\}/)![1]!;
    expect(horizontal).toMatch(/flex-wrap:\s*wrap/);
    expect(horizontal).not.toMatch(/overflow-x/);
    expect(css).toMatch(/@media \(pointer: coarse\)[^{]*\{[^}]*button[^{]*\{[^}]*width:\s*44px[^}]*height:\s*44px/);
  });
});
