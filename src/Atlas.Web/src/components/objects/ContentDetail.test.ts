import { afterEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import ContentDetail from "./ContentDetail.vue";
import ContactCard from "../contacts/ContactCard.vue";
import { createLiveObjects } from "../../objects/liveObjects";
import type { ObjectDto } from "../../objects/objectApi";
import type { DetailRow } from "../../objects/relationsApi";

const id = "88888888-8888-4888-8888-888888888888";
let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.restoreAllMocks(); });
/** The directory's live objects over one contact: `data` as stored, `canEdit` the reader's right to change it. */
function directory(data: Record<string, unknown> | null, canEdit = false) {
  const get = vi.fn(async (objectId: string) => ({ id: objectId, typeId: "atlas.contact", title: String(data?.name ?? ""), version: 1, data, canEdit }) as unknown as ObjectDto);
  const change = vi.fn(async (_id: string, _payload: Record<string, unknown>) => ({ version: 2, duplicate: false }));
  return { store: createLiveObjects({ get, change }), get, change };
}
async function show(row: DetailRow, store?: ReturnType<typeof directory>["store"], graph = true, extra: { tab?: "overview" | "activity" | "mentions"; page?: boolean } = {}) {
  wrapper = mount(ContentDetail, { props: { tab: "overview" as const, row, store, graph, ...extra } });
  await flushPromises(); await vi.dynamicImportSettled(); await flushPromises();
  return wrapper;
}
const contactRow = (title: string): DetailRow => ({ id, typeId: "atlas.contact", title, spaceId: "s" });

it("shows any contact's profile: its card, edited in place through the directory's store, and the account part", async () => {
  const { store, get, change } = directory({ name: "Ota Dodavatel", organization: "Partner s.r.o." }, true);
  const app = await show(contactRow("Ota Dodavatel"), store, false);
  expect(get).toHaveBeenCalledWith(id);
  const card = app.findComponent(ContactCard);
  expect([card.props("contact").name, card.props("editable")]).toEqual(["Ota Dodavatel", true]);
  await card.props("save")!({ title: "Obchodník" }, card.props("contact"));
  expect(change).toHaveBeenCalledWith(id, { fields: { title: "Obchodník" } });
  expect(store.get(id)?.data).toMatchObject({ title: "Obchodník" });
  // Someone outside the company: no activity, which only an account has; their knowledge (colleagues record it) and the account part
  // decide by themselves what they show.
  expect(app.findComponent({ name: "PersonActivity" }).exists()).toBe(false);
  expect(app.findComponent({ name: "PersonKnowledge" }).props("contactId")).toBe(id);
  expect(app.findComponent({ name: "PersonAccount" }).props()).toMatchObject({ accountId: undefined });
  // Every contact's profile names them once (the card) and has no object facts (Druh: Kontakt).
  expect(app.find(".content-detail-head").exists()).toBe(false);
  expect(app.find(".content-detail-facts").exists()).toBe(false);
  // A contact has no frame of its own to open; a host without a graph offers none.
  expect(app.find("[data-content-detail-open]").exists()).toBe(false);
  expect(app.find("[data-content-detail-focus]").exists()).toBe(false);
});

it("a field still open when the panel moves on to another contact is saved to its own one", async () => {
  type Editable = HTMLElement & { editor?: import("@tiptap/core").Editor };
  const { store, change } = directory({ name: "Ota Dodavatel" }, true);
  const app = await show(contactRow("Ota Dodavatel"), store, false);
  await app.get('[data-contact-field="name"]').trigger("click");
  const prose = await vi.waitFor(() => { const element = app.find<Editable>('[data-contact-field="name"] .ProseMirror').element; expect(element.editor).toBeDefined(); return element; });
  await flushPromises();
  prose.editor!.chain().focus("end").insertContent(" ml.").run();
  await flushPromises();
  await app.setProps({ row: { ...contactRow("Eva"), id: "99999999-9999-4999-8999-999999999999" } });
  await vi.waitFor(() => expect(change).toHaveBeenCalled());
  expect(change.mock.calls).toEqual([[id, { fields: { name: "Ota Dodavatel ml." } }]]);
});

it("shows a colleague's knowledge, a line of their activity and the account part, each linking „Vše →“ to the person page, and opens their pages", async () => {
  const { store } = directory({ name: "Eva Dvořáková", directoryId: "acc-1" });
  const app = await show(contactRow("Eva Dvořáková"), store);
  expect(app.findComponent(ContactCard).props("editable")).toBe(false);
  expect(app.findComponent({ name: "PersonKnowledge" }).props()).toMatchObject({ contactId: id, more: `#/people/${id}/knowledge` });
  const activity = app.findComponent({ name: "PersonActivity" });
  expect(activity.props()).toMatchObject({ accountId: "acc-1", summary: true, more: `#/people/${id}/activity` });
  activity.vm.$emit("open", "page-1");
  expect(app.emitted("open")?.[0]).toEqual(["page-1", "atlas.page"]);
  expect(app.findComponent({ name: "PersonAccount" }).props()).toMatchObject({ accountId: "acc-1", more: `#/people/${id}/account` });
  // A person's profile: the card names them once, and an object's facts (Druh: Kontakt) say nothing about a person.
  expect(app.find(".content-detail-head").exists()).toBe(false);
  expect(app.find(".content-detail-facts").exists()).toBe(false);
});

it("reads nothing for a page and offers Otevřít and Ukázat v grafu", async () => {
  const { store, get } = directory(null);
  const app = await show({ id, typeId: "atlas.page", title: "Úvod", spaceId: "s" }, store);
  expect(get).not.toHaveBeenCalled();
  expect(app.find("[data-content-detail-open]").exists()).toBe(true);
  expect(app.find("[data-content-detail-focus]").exists()).toBe(true);
});

it("is the person page's Přehled with `page`: no „Vše →“ links and no account part, which the page has as its own section", async () => {
  const { store } = directory({ name: "Eva Dvořáková", directoryId: "acc-1" });
  const app = await show(contactRow("Eva Dvořáková"), store, false, { page: true });
  expect(app.findComponent({ name: "PersonKnowledge" }).props("more")).toBeUndefined();
  expect(app.findComponent({ name: "PersonActivity" }).props("more")).toBeUndefined();
  expect(app.findComponent({ name: "PersonAccount" }).exists()).toBe(false);
});

it("shows a person's Aktivita in full and their Výskyty as Použito na and Vazby in one tab", async () => {
  const { store } = directory({ name: "Eva Dvořáková", directoryId: "acc-1" });
  const activity = await show(contactRow("Eva Dvořáková"), store, false, { tab: "activity" });
  expect(activity.findComponent({ name: "PersonActivity" }).props()).toMatchObject({ accountId: "acc-1", summary: false });
  activity.unmount();
  const usage = { usage: vi.fn(async (_id: string) => null), count: vi.fn(async () => null) };
  const api = { contents: vi.fn(), relations: vi.fn(async (_id: string) => null) };
  wrapper = mount(ContentDetail, { props: { tab: "mentions", row: contactRow("Eva Dvořáková"), store, usage, api } });
  await flushPromises(); await vi.dynamicImportSettled(); await flushPromises();
  expect(usage.usage.mock.calls[0]![0]).toBe(id);
  expect(api.relations.mock.calls[0]![0]).toBe(id);
  expect(wrapper.findAll(".content-detail-part h4").map(heading => heading.text())).toEqual(["Použito na", "Vazby"]);
});

it("keeps loading the contact the reader switched to when the one before answers first", async () => {
  const other = "99999999-9999-4999-8999-999999999999", answers = new Map<string, (value: ObjectDto) => void>();
  const store = createLiveObjects({ get: objectId => new Promise<ObjectDto>(resolve => answers.set(objectId, resolve)), change: vi.fn() });
  const app = await show(contactRow("Eva"), store);
  await app.setProps({ row: { ...contactRow("Ota"), id: other } });
  answers.get(id)!({ id, typeId: "atlas.contact", title: "Eva", version: 1, data: { name: "Eva" }, canEdit: false } as unknown as ObjectDto);
  await flushPromises();
  expect(app.findComponent({ name: "LoadingSkeleton" }).exists()).toBe(true);
  expect(app.findComponent({ name: "EmptyState" }).exists()).toBe(false);
});
