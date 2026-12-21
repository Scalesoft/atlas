import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import AddToTreeDialog from "./AddToTreeDialog.vue";
import { jsonResponse as response, resetBrowser, routedFetch } from "../../testing/appHarness";

let wrapper: VueWrapper | undefined;
beforeEach(() => vi.stubGlobal("fetch", routedFetch(path => path === "/api/spaces" ? response([{ id: "space-1", name: "Engineering", role: "Writer" }])
  : path === "/api/spaces/space-1/tree" ? response({ spaceId: "space-1", version: 1, items: [] }) : undefined)));
afterEach(() => { wrapper?.unmount(); wrapper = undefined; resetBrowser(); });

// Its hosts keep the dialog mounted, so a second opening starts from the state the first one left (FE-2).
it("can be submitted at every opening, not only the first", async () => {
  wrapper = mount(AddToTreeDialog, { attachTo: document.body, props: { open: false, object: { id: "object-1", typeId: "atlas.contact", title: "Jana" } } });
  const submit = () => document.querySelector<HTMLButtonElement>("button[form=add-to-tree-form]")!;
  for (let opening = 1; opening <= 2; opening++) {
    await wrapper.setProps({ open: true }); await flushPromises();
    expect(submit().disabled, `opening ${opening}`).toBe(false);
    await wrapper.setProps({ open: false }); await flushPromises();
  }
});
