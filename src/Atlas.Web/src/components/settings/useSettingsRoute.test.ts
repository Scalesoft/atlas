import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { provideSettingsRoute, type SettingsRouter } from "./useSettingsRoute";

let wrapper: VueWrapper | undefined;
let router: SettingsRouter;
let dirty = false;
const guard = vi.fn(() => !dirty);
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 20)); await flushPromises(); };

beforeEach(async () => {
  dirty = false;
  guard.mockClear();
  history.pushState(null, "", "#/settings/general");
  wrapper = mount(defineComponent({
    setup() {
      router = provideSettingsRoute("#/settings", { guard });
      return () => h("a", { href: "#/settings/backups" }, "Zálohy");
    },
  }), { attachTo: document.body });
});
afterEach(() => wrapper?.unmount());

it("a refused link or navigation never reaches the address or the history", async () => {
  const seen: string[] = [];
  const note = () => seen.push(location.hash);
  window.addEventListener("hashchange", note);
  const entries = history.length;
  dirty = true;
  wrapper!.get("a").element.click();
  router.navigate("backups");
  await settle();
  window.removeEventListener("hashchange", note);
  expect(guard).toHaveBeenCalledWith("#/settings/backups");
  expect(guard).toHaveBeenCalledTimes(2);
  expect(seen).toEqual([]);
  expect(history.length).toBe(entries);
  expect(location.hash).toBe("#/settings/general");

  // Confirmed (saved or discarded): the move goes on, and Back returns to the page that was left.
  router.visit("#/settings/backups");
  expect(router.route.value.path).toBe("backups");
  dirty = false;
  history.back();
  await settle();
  expect(router.route.value.path).toBe("general");
});

it("leaves a link that opens elsewhere to the browser", async () => {
  dirty = true;
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  wrapper!.get("a").element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(false);
  expect(guard).not.toHaveBeenCalled();
});
