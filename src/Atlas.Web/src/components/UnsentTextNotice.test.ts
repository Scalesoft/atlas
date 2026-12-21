import { afterEach, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import UnsentTextNotice from "./UnsentTextNotice.vue";
import { forgetUnsentText, holdUnsentText, releaseUnsentText, setUnsentAccount, unsentTexts } from "../editor/unsentText";

afterEach(() => { forgetUnsentText(); Reflect.deleteProperty(Element.prototype, "animate"); });

it("folds each notice with its text still in it, the last one too", async () => {
  const running: EventTarget[] = [];
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: vi.fn(() => { const animation = Object.assign(new EventTarget(), { cancel() {} }); running.push(animation); return animation; }) });
  setUnsentAccount("ann");
  const wrapper = mount(UnsentTextNotice, { attachTo: document.body });
  // The same page twice: two texts.
  for (const title of ["První", "Druhá"]) holdUnsentText({ account: "ann", pageId: "page", title, markdown: () => title });
  await nextTick();
  expect(running).toHaveLength(2);
  const [first, second] = wrapper.findAll("[data-unsent-text]").map((notice) => notice.element);
  releaseUnsentText(unsentTexts.value[0]!);
  await nextTick();
  expect(first!.isConnected).toBe(true);
  expect(first!.textContent).toContain("První");
  expect(first!.hasAttribute("inert")).toBe(true);
  expect(second!.hasAttribute("inert")).toBe(false);
  running.at(-1)!.dispatchEvent(new Event("finish"));
  expect(first!.isConnected).toBe(false);
  releaseUnsentText(unsentTexts.value[0]!);
  await nextTick();
  expect(second!.textContent).toContain("Druhá");
  running.at(-1)!.dispatchEvent(new Event("finish"));
  expect(wrapper.find("[data-unsent-text]").exists()).toBe(false);
  wrapper.unmount();
});
