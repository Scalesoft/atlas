import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { DirectoryUser } from "../../../administration";
import type { PrincipalAccess } from "../access/accessModel";
import PersonAccount, { type PersonAccountSource } from "./PersonAccount.vue";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.innerHTML = ""; });

const account: DirectoryUser = { id: "acc-1", username: "eva", displayName: "Eva Dvořáková", isActive: true, isWikiAdmin: false, version: "v1",
  hasBuiltinCredential: true, source: "builtin", credentialState: "active", contactId: "c-1" };
const access = { principal: { kind: "user", id: "acc-1", name: "Eva Dvořáková", detail: "eva", isActive: true, isWikiAdmin: false, lastSignInAt: null,
  groups: [{ id: "g-dev", name: "Vývojáři" }] }, entries: [] } as unknown as PrincipalAccess;
function source(admin: boolean): PersonAccountSource & { [K in keyof PersonAccountSource]: ReturnType<typeof vi.fn> } {
  return {
    me: vi.fn(async () => ({ id: "me", isWikiAdmin: admin })),
    account: vi.fn(async () => account),
    principal: vi.fn(async () => access),
    create: vi.fn(async () => ({ token: "code", expiresAt: "2026-12-01T00:00:00Z", purpose: "invitation" as const })),
  };
}
const show = (props: { accountId?: string; more?: string; source: PersonAccountSource }) => {
  wrapper = mount(PersonAccount, { props, attachTo: document.body });
  return flushPromises().then(() => wrapper!);
};

describe("the account part of a person's profile", () => {
  it("is nothing and asks the admin endpoints nothing for anyone but a wiki administrator", async () => {
    const api = source(false);
    const view = await show({ accountId: "acc-1", source: api });
    expect(view.find("[data-person-account]").exists()).toBe(false);
    expect(api.account).not.toHaveBeenCalled();
    expect(api.principal).not.toHaveBeenCalled();
  });

  it("shows a wiki administrator the account in two lines and „Vše →“ to the person page, without its groups and spaces", async () => {
    const api = source(true);
    const view = await show({ accountId: "acc-1", more: "#/people/c-1/account", source: api });
    expect(api.account).toHaveBeenCalledWith("acc-1");
    expect(view.get("[data-person-account]").text()).toContain("eva");
    // Groups and spaces live on the person page (Přístupy, Skupiny); the dock's footer has Spravovat účet.
    expect(view.get("[data-person-account]").text()).not.toContain("Vývojáři");
    expect(view.get("[data-person-more]").attributes("href")).toBe("#/people/c-1/account");
    expect(view.find("[data-person-account-admin]").exists()).toBe(false);
  });

  it("names the group a wiki administrator's role comes from when the account's own switch is off", async () => {
    const api = source(true);
    api.principal.mockResolvedValue({ ...access, principal: { ...access.principal, isWikiAdmin: true, wikiAdminGroups: [{ id: "g-admins", name: "Global-Admin" }] } });
    const view = await show({ accountId: "acc-1", source: api });
    expect(view.get("[data-person-account-admin]").text()).toBe("Správce wiki ze skupiny Global-Admin");
  });

  it("says a contact has no account yet, without a link to a section it does not have", async () => {
    const api = source(true);
    const view = await show({ more: "#/people/c-2/account", source: api });
    expect(api.account).not.toHaveBeenCalled();
    expect(view.get("[data-person-account]").text()).toContain("Kontakt zatím nemá účet ve wiki.");
    expect(view.find("[data-person-more]").exists()).toBe(false);
  });

  it("says an account Lidé does not list cannot be managed here instead of an empty block", async () => {
    const api = source(true);
    api.account.mockResolvedValue(undefined);
    const view = await show({ accountId: "acc-1", source: api });
    expect(view.get("[data-person-account-unlisted]").text()).toContain("není v seznamu Lidé");
  });
});
