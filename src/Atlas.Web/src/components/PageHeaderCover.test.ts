import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import type { PageHeaderImage } from "../pageHeader/pageHeaderImage";
import PageHeaderCover from "./PageHeaderCover.vue";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.restoreAllMocks(); });

/** A page header whose title stands 150 px lower once the image is in the DOM; `scrolled` follows window.scrollBy. */
function render(panelOpen: boolean) {
  const image = ref<PageHeaderImage | null>(null);
  let scrolled = 0;
  const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(((options: ScrollToOptions) => { scrolled += options.top ?? 0; }) as typeof window.scrollBy);
  const Host = defineComponent({ setup: () => () => h("div", { class: "document-header" }, [
    h(PageHeaderCover, { space: { id: "s", icon: "", color: "" }, image: image.value }),
    h("h1", { class: "document-title" }),
    h("div", { "data-inline-reveal": "", "data-state": panelOpen ? "open" : "closed" }, [h("div", [h("section", { class: "page-icon-picker" })])]),
  ]) });
  wrapper = mount(Host, { attachTo: document.body, global: { stubs: { SpaceCoverImage: true } } });
  const title = wrapper.get("h1").element;
  title.getBoundingClientRect = () => ({ top: (wrapper!.find(".page-header-cover-image").exists() ? 250 : 100) - scrolled }) as DOMRect;
  return { image, scrollBy };
}

describe("PageHeaderCover", () => {
  it("keeps the open Vzhled panel under the pointer by scrolling the window by the header's change", async () => {
    const { image, scrollBy } = render(true);
    image.value = { src: "/cover.svg", tinted: true };
    await nextTick();
    expect(scrollBy).toHaveBeenCalledWith({ top: 150, behavior: "instant" });
  });

  it("leaves the window alone when the image changes without the panel", async () => {
    const { image, scrollBy } = render(false);
    image.value = { src: "/cover.svg", tinted: true };
    await nextTick();
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
