import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import type { DirectoryUser } from "../../administration";
import type { Space } from "../../api";
import { createLiveObjects } from "../../objects/liveObjects";
import type { ObjectDto } from "../../objects/objectApi";
import { createDirtyGuard } from "../settings/dirtyGuard";
import { provideSettingsSurface, testContext } from "../settings/general/testing";
import PersonPage from "./PersonPage.vue";
import { showObjectDetail } from "../../objects/objectDetail";
import { useWorkspacePanel } from "../../composables/useWorkspacePanel";

// The sections load their own data; here only the page's own decision (which sections whom) is under test.
vi.mock("../objects/ContentDetail.vue", () => ({ __esModule: true, default: defineComponent({ render: () => h("p", { "data-overview": "" }) }) }));
vi.mock("../settings/people/PersonCard.vue", () => ({ __esModule: true, default: defineComponent({ props: { part: String }, render() { return h("p", { "data-card-part": this.part }); } }) }));

const contact = (id: string, data: Record<string, unknown>): ObjectDto => ({ id, typeId: "atlas.contact", scope: "wiki", spaceId: null, title: String(data.name), version: 1,
  updatedAt: "2026-11-30T09:00:00Z", data, ownerId: null, createdAt: "2026-11-30T09:00:00Z", createdBy: null, editingModel: "fields", canEdit: false });
const objects: Record<string, ObjectDto> = {
  "c-jana": contact("c-jana", { name: "Jana Nováková", title: "Vedoucí provozu", directoryId: "u-jana" }),
  "c-ota": contact("c-ota", { name: "Ota Dodavatel", organization: "Dodavatel a.s." }),
};
const jana = { id: "u-jana", username: "jana", displayName: "Jana Nováková", isActive: true, isWikiAdmin: false } as DirectoryUser;
const ops = { id: "ops", name: "Provoz", role: "Admin" } as Space;

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });

async function open(hash: string, contactId: string, context = testContext({ isWikiAdmin: false }), account: DirectoryUser | null = jana) {
  history.replaceState(null, "", `/${hash}`);
  const store = createLiveObjects({ get: async (id) => objects[id]!, change: vi.fn() });
  const Host = defineComponent({
    setup() {
      provideSettingsSurface({ context, guard: createDirtyGuard(), base: `#/people/${contactId}` });
      return () => h(PersonPage, { contactId, store, accountOf: async () => account ?? undefined });
    },
  });
  wrapper = mount(Host, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}
const sections = (view: VueWrapper) => view.findAll(".settings-shell-rail nav a").map((link) => link.text().trim());

describe("the person page", () => {
  it("shows a colleague the person, a space administrator also their access, a wiki administrator the account", async () => {
    let view = await open("#/people/c-jana/overview", "c-jana");
    expect(sections(view)).toEqual(["Přehled", "Znalosti", "Aktivita", "Výskyty"]);
    expect(view.text()).toContain("Jana Nováková");
    expect(view.find("[data-overview]").exists()).toBe(true);
    wrapper!.unmount();

    view = await open("#/people/c-jana/access", "c-jana", testContext({ isWikiAdmin: false, spaces: [ops] }));
    expect(sections(view)).toEqual(["Přehled", "Znalosti", "Aktivita", "Výskyty", "Přístupy"]);
    expect(view.get('[data-person-space="ops"] a').attributes("href")).toBe("#/spaces/ops/settings/access/people/u-jana");
    wrapper!.unmount();

    view = await open("#/people/c-jana/audit", "c-jana", testContext({ isWikiAdmin: true }));
    expect(sections(view)).toEqual(["Přehled", "Znalosti", "Aktivita", "Výskyty", "Přístupy", "Skupiny", "Tokeny", "Účet", "Záznam změn"]);
    // The former card's Činnost is Záznam změn; Přidat přístup is a sub-page of Přístupy.
    expect(view.get("[data-card-part]").attributes("data-card-part")).toBe("audit");
  });

  it("gives an external contact only the person, and says when a section is not the reader's", async () => {
    let view = await open("#/people/c-ota/overview", "c-ota", testContext({ isWikiAdmin: true }));
    expect(sections(view)).toEqual(["Přehled", "Znalosti", "Výskyty"]);
    expect(view.text()).toContain("Dodavatel a.s.");
    wrapper!.unmount();
    view = await open("#/people/c-jana/tokens", "c-jana");
    expect(view.text()).toContain("Tento oddíl tu není");
    expect(view.find("[data-card-part]").exists()).toBe(false);
    wrapper!.unmount();
    // An account Lidé does not list (a restored author): a note, not a load that never ends.
    view = await open("#/people/c-jana/account", "c-jana", testContext({ isWikiAdmin: true }), null);
    expect(view.find("[data-person-account-missing]").exists()).toBe(true);
  });

  it("closes the dock of the same person, which would only repeat the page beside it", async () => {
    showObjectDetail({ id: "c-ota", typeId: "atlas.contact", title: "Ota", spaceId: "" }, { onOpen: () => {} });
    expect(useWorkspacePanel().open.value).toBe(true);
    await open("#/people/c-jana/overview", "c-jana");
    expect(useWorkspacePanel().open.value).toBe(true);
    wrapper!.unmount();
    showObjectDetail({ id: "c-jana", typeId: "atlas.contact", title: "Jana", spaceId: "" }, { onOpen: () => {} });
    await open("#/people/c-jana/overview", "c-jana");
    expect(useWorkspacePanel().open.value).toBe(false);
    useWorkspacePanel().reset();
  });
});
