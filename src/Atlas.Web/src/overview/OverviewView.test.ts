import { mount } from "@vue/test-utils";
import { h } from "vue";
import { expect, it, vi } from "vitest";
import { registerOverviewKind } from "./overviewKinds";
import OverviewView from "./OverviewView.vue";

const selected = vi.hoisted(() => vi.fn());
vi.mock("./overviewNode", () => ({ selectOverview: selected }));

const Card = () => h("div", { class: "room" }, [h("button", [h("span", "+ Požadavek")]), h("div", { "data-overview-level": "probe" }, [h("i", "Kanban")])]);

it("a click on a control that its own handler takes away does not select the overview, nor one on a level's name; one on the card's empty room does", async () => {
  registerOverviewKind({ kind: "probe", label: "Zkouška", levels: [], initial: "", card: Card, collect: () => [] } as never);
  const wrapper = mount(OverviewView, { attachTo: document.body, props: { editor: { isEditable: true }, node: { type: { name: "overview" }, attrs: { kind: "probe" } }, getPos: () => 3, extension: { options: {} } } as never });
  // As the Kanban's „+ Požadavek“: its press shows a field instead of the button before the click reaches the frame.
  wrapper.get(".atlas-overview-node").element.addEventListener("click", () => wrapper.get("button").element.remove(), { capture: true, once: true });
  wrapper.get<HTMLElement>("button span").element.click();
  wrapper.get<HTMLElement>("i").element.click();
  expect(selected).not.toHaveBeenCalled();
  wrapper.get<HTMLElement>(".room").element.click();
  expect(selected).toHaveBeenCalledTimes(1);
  wrapper.unmount();
});
