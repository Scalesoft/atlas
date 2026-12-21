import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import PersonMentions from "./PersonMentions.vue";

vi.mock("../../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../api")>()), api: vi.fn(async () => []) }));
afterEach(() => vi.restoreAllMocks());

it("draws every icon and gives each form its own id, though two panels can add to the tree", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const wrapper = mount(PersonMentions, { props: { contactId: "c-jana" }, attachTo: document.body });
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  expect(warn.mock.calls.flat().filter((text) => /icon/i.test(String(text)))).toEqual([]);
  const ids = [...document.querySelectorAll("form[id]")].map((form) => form.id);
  expect(ids.length).toBeGreaterThan(1);
  expect(new Set(ids).size).toBe(ids.length);
  wrapper.unmount();
});
