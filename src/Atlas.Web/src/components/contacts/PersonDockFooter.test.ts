import { afterEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createLiveObjects } from "../../objects/liveObjects";
import type { ObjectDto } from "../../objects/objectApi";
import InviteAccountWizard from "../settings/people/InviteAccountWizard.vue";
import PersonDockFooter from "./PersonDockFooter.vue";
import { hideObjectDetail } from "../../objects/objectDetail";

vi.mock("../../objects/objectDetail", () => ({ hideObjectDetail: vi.fn() }));

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.innerHTML = ""; });

const id = "c-1";
async function show(admin: boolean, directoryId?: string) {
  const get = vi.fn(async () => ({ id, typeId: "atlas.contact", title: "Ota Novák", version: 1, data: { name: "Ota Novák", directoryId }, canEdit: true }) as unknown as ObjectDto);
  const store = createLiveObjects({ get, change: vi.fn() });
  await store.load(id);
  const source = { me: vi.fn(async () => ({ id: "me", isWikiAdmin: admin })), create: vi.fn(async () => ({ token: "code", expiresAt: "", purpose: "invitation" as const })) };
  wrapper = mount(PersonDockFooter, { props: { row: { id, typeId: "atlas.contact", title: "Ota Novák", spaceId: "" }, store, source }, attachTo: document.body });
  await flushPromises();
  return { get, source, view: wrapper };
}
const actions = (view: VueWrapper) => view.findAll("[data-person-dock-profile], [data-person-dock-account], [data-person-dock-create]").map(action => action.text());

it("offers a colleague only Otevřít profil, the person page's Přehled", async () => {
  const { view } = await show(false, "acc-1");
  expect(actions(view)).toEqual(["Otevřít profil"]);
  expect(view.get("[data-person-dock-profile]").attributes("href")).toBe("#/people/c-1/overview");
});

it("offers a wiki administrator Spravovat účet for the contact of an account", async () => {
  const { view } = await show(true, "acc-1");
  expect(actions(view)).toEqual(["Otevřít profil", "Spravovat účet"]);
  expect(view.get("[data-person-dock-account]").attributes("href")).toBe("#/people/c-1/account");
});

it("makes a wiki administrator an account of an external contact, prefilled, linked to it and read again", async () => {
  const { view, source, get } = await show(true);
  expect(actions(view)).toEqual(["Otevřít profil", "Vytvořit účet"]);
  await view.get("[data-person-dock-create]").trigger("click");
  await flushPromises();
  const wizard = view.findComponent(InviteAccountWizard);
  expect(wizard.props("initial")).toEqual({ displayName: "Ota Novák" });
  await wizard.props("submit")({ username: "ota", displayName: "Ota Novák", isWikiAdmin: false }, null);
  expect(source.create).toHaveBeenCalledWith({ username: "ota", displayName: "Ota Novák", isWikiAdmin: false, contactId: "c-1" }, null);
  wizard.vm.$emit("done", { token: "code", expiresAt: "", purpose: "invitation" });
  await flushPromises();
  expect(get).toHaveBeenCalledTimes(2);
});

it("closes the dock when it opens the person page in this tab, not when Ctrl+click opens another", async () => {
  const { view } = await show(false, "acc-1");
  const link = view.get("[data-person-dock-profile]").element as HTMLAnchorElement;
  link.addEventListener("click", event => event.preventDefault()); // jsdom would navigate
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
  expect(hideObjectDetail).not.toHaveBeenCalled();
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  expect(hideObjectDetail).toHaveBeenCalledOnce();
});
