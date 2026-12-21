import { afterEach, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import SaveState from "./SaveState.vue";

enableAutoUnmount(afterEach);

it("closes the reason on „Zkusit znovu“ and keeps the keyboard on the state when it changes", async () => {
  const retry = vi.fn();
  const wrapper = mount(SaveState, { props: { state: "error", error: "Server neodpovídá.", retry }, attachTo: document.body });
  await wrapper.get("button").trigger("click");
  await flushPromises();
  const button = document.querySelector<HTMLButtonElement>("[data-save-state-retry]")!;
  button.focus();
  button.click();
  await flushPromises();
  await new Promise((done) => setTimeout(done));
  expect(retry).toHaveBeenCalledOnce();
  expect(document.querySelector("[data-save-state-detail]")).toBeNull();
  // The state stays „Chyba“ until the answer; then its button goes with the badge.
  await wrapper.setProps({ state: "saved", error: undefined });
  expect(document.activeElement).toBe(wrapper.element);
});
