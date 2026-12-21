import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { ApiError } from "../../../api";
import type { SpaceAiApi } from "../../../aiPreferences";
import { mountPage } from "../general/testing";
import SpaceAiPage from "./SpaceAiPage.vue";

let mounted: ReturnType<typeof mountPage> | undefined;
afterEach(() => { mounted?.wrapper.unmount(); mounted = undefined; document.body.innerHTML = ""; });

function open(overrides: Partial<SpaceAiApi> = {}) {
  const api = {
    load: vi.fn(async () => ({ included: true, version: "v1" })),
    save: vi.fn(async (_space: string, included: boolean) => ({ included, version: "v2" })),
    ...overrides,
  } as SpaceAiApi & { load: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
  mounted = mountPage(SpaceAiPage, { spaceId: "provoz", api }, { hash: "#/spaces/provoz/settings/ai" });
  return api;
}
const view = () => mounted!.wrapper;
const toggle = () => view().get("[data-space-ai-included]");

describe("SpaceAiPage", () => {
  it("previews the impact before excluding the space and handles a version conflict", async () => {
    const api = open({ save: vi.fn(async () => { throw new ApiError(409, "Conflict"); }) });
    await flushPromises();
    api.load.mockResolvedValue({ included: true, version: "v3" });
    expect(toggle().attributes("aria-checked")).toBe("true");
    expect(view().find("[data-space-ai-impact]").exists()).toBe(false);
    await toggle().trigger("click");
    await flushPromises();
    // The preview names what changes and that ordinary search stays, before anything is saved.
    const impact = view().get("[data-space-ai-impact]");
    expect(impact.text()).toContain("související stránky");
    expect(impact.text()).toContain("v odpovědích asistenta");
    expect(impact.text()).toContain("běžné hledání");
    expect(api.save).not.toHaveBeenCalled();
    await view().get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(api.save).toHaveBeenCalledWith("provoz", false, "v1");
    // Nobody changed the switch itself: the draft and the server's reason stay, and the next save goes over the current version.
    expect(toggle().attributes("aria-checked")).toBe("false");
    expect(view().get(".save-bar").text()).toContain("Conflict");
    await view().get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(api.save).toHaveBeenLastCalledWith("provoz", false, "v3");
    // Someone else excluded the space meanwhile: that is what was wanted, so nothing is left to save.
    api.load.mockResolvedValueOnce({ included: false, version: "v4" });
    await view().get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(toggle().attributes("aria-checked")).toBe("false");
    expect(view().find("[data-space-ai-conflict]").exists()).toBe(false);
    expect(mounted!.guard.dirty.value).toBe(false);
  });

  it("talks only about what is on: MCP without AI, and both", async () => {
    mounted = mountPage(SpaceAiPage, { spaceId: "provoz", ai: false, mcp: true, api: { load: vi.fn(async () => ({ included: true, version: "v1" })), save: vi.fn() } }, { hash: "#/spaces/provoz/settings/ai" });
    await flushPromises();
    expect(view().text()).toContain("Zahrnout prostor do nástrojů MCP");
    await toggle().trigger("click");
    const impact = view().get("[data-space-ai-impact]").text();
    expect(impact).toContain("Nástroje MCP");
    expect(impact).not.toContain("významové");
    mounted.wrapper.unmount();
    mounted = mountPage(SpaceAiPage, { spaceId: "provoz", ai: true, mcp: true, api: { load: vi.fn(async () => ({ included: true, version: "v1" })), save: vi.fn() } }, { hash: "#/spaces/provoz/settings/ai" });
    await flushPromises();
    expect(view().text()).toContain("Zahrnout prostor do AI a nástrojů MCP");
    await toggle().trigger("click");
    const both = view().get("[data-space-ai-impact]").text();
    expect(both).toContain("související stránky");
    expect(both).toContain("Nástroje MCP");
  });

  it("saves the exclusion with the version and adopts the answer", async () => {
    const api = open();
    await flushPromises();
    await toggle().trigger("click");
    await view().get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(api.save).toHaveBeenCalledWith("provoz", false, "v1");
    expect(mounted!.guard.dirty.value).toBe(false);
    expect(toggle().attributes("aria-checked")).toBe("false");
  });

  it("registers its draft with the leave guard and discards it", async () => {
    open();
    await flushPromises();
    await toggle().trigger("click");
    expect(mounted!.guard.dirty.value).toBe(true);
    mounted!.guard.discard();
    await flushPromises();
    expect(toggle().attributes("aria-checked")).toBe("true");
  });

  it("shows no section to someone the server answers 404", async () => {
    open({ load: vi.fn(async () => { throw new ApiError(404, "Not found"); }) });
    await flushPromises();
    expect(view().text()).toContain("Tato sekce neexistuje");
    expect(view().find("[data-space-ai-included]").exists()).toBe(false);
  });
});
