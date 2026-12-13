import { afterEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";

const loaded = vi.fn();
vi.mock("../boards/editorBlocks", async original => { loaded(); return await original(); });
const { default: InlineMarkdown } = await import("./InlineMarkdown.vue");

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });

it("draws a title without markup as it is, loading no editor (Fast first)", async () => {
  for (const text of ["Projekt: Atlas", "Q&A a dotazy", "Vydání #12 | 2026!", "mail@example.test"]) {
    wrapper = mount(InlineMarkdown, { props: { text } });
    await flushPromises();
    expect(wrapper.text()).toBe(text);
    wrapper.unmount();
  }
  wrapper = undefined;
  expect(loaded).not.toHaveBeenCalled();
});

it("reads a title with markup as the editor does: its plain text first, then the marks", async () => {
  wrapper = mount(InlineMarkdown, { props: { text: "Plán **vydání** a A -&gt; B" } });
  expect(wrapper.text()).toBe("Plán vydání a A -> B");
  await vi.waitFor(() => expect(wrapper!.find("strong").exists()).toBe(true), { timeout: 20_000 });
  expect(wrapper.get("strong").text()).toBe("vydání");
  expect(wrapper.text()).toBe("Plán vydání a A -> B");
}, 30_000);
