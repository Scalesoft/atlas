import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { clearCsrf } from "../../../api";
import ModulesPage from "./ModulesPage.vue";
import { provideReauthEnvironment } from "../useReauth";
import { providerSlug } from "./oidc";
import { fakeApi, mountPage, problem, type FakeCall, type FakeHandler } from "./testing";

const modules = [
  { id: "wiki-js-import", title: "Import z Wiki.js", description: "Přeneste obsah ze ZIP exportu.", settingsUi: "wiki-js-import", order: 30, showInSetup: true },
  { id: "oidc", title: "Firemní přihlášení", description: "Připojte poskytovatele OpenID Connect.", settingsUi: "oidc", order: 10, showInSetup: true },
  { id: "youtrack", title: "YouTrack", description: "Propojte články s úkoly.", settingsUi: "youtrack", order: 20, showInSetup: true },
  { id: "editor-assist", title: "Návrhy při psaní", description: "Pravidlové nápovědy v editoru.", settingsUi: "editor-assist", order: 25, showInSetup: false },
];
const oidc = () => ({
  version: "v1",
  publicOrigin: "https://wiki.example",
  restartRequired: false,
  builtinEnabled: true,
  providers: [{ id: "hub", displayName: "Hub", issuer: "https://hub.example", clientId: "client", hasSecret: true, scopes: ["openid", "profile"], allowSignup: false, callbackUrl: "https://wiki.example/signin-oidc/hub", adminMappings: [{ claimType: "groups", claimValue: "admins" }] }],
});
const youtrack = () => ({
  moduleEnabled: true,
  enabled: true,
  baseUrl: "https://tracker.example",
  hasToken: true,
  version: "observed",
  spaces: [{ id: "space", name: "Engineering" }],
  spaceProjects: [{ spaceId: "space", projectIds: ["0-7"] }],
  projectKeys: { "0-7": "ATLAS", "0-12": "HR" } as Record<string, string>,
  status: "configured",
});

let wrapper: VueWrapper | undefined;
let calls: FakeCall[] = [];
function api(extra?: FakeHandler) {
  calls = fakeApi((method, path, body) => {
    const custom = extra?.(method, path, body);
    if (custom !== undefined) return custom;
    if (path === "/admin/modules") return { items: modules };
    if (path === "/admin/modules/oidc" && method === "GET") return oidc();
    if (path === "/admin/integrations/youtrack" && method === "GET") return youtrack();
    if (path === "/admin/modules/editor-assist" && method === "GET") return { enabled: true, version: null };
    return problem(404, `unexpected ${method} ${path}`);
  });
}
async function open(sub?: string) {
  const Harness = defineComponent({ setup() {
    provideReauthEnvironment({ method: "local", supported: true, verifyPassword: async () => ({ ok: true, proofId: "proof-1" }), verifyHub: async () => false });
    return () => h(ModulesPage, { sub });
  } });
  const mounted = mountPage(Harness, {}, { hash: `#/settings/general/modules${sub ? `/${sub}` : ""}` });
  wrapper = mounted.wrapper;
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  if (sub === "oidc" && wrapper.find('[data-origin-settings] button').exists()) {
    await wrapper.get('[data-origin-settings] button').trigger('click');
  }
  return mounted;
}
const button = (view: VueWrapper, text: string) => view.findAll("button").find((item) => item.text().includes(text))!;
/** The fresh sign-in a security change asks for (SEC-A-1), in its dialog. */
async function reauthenticate() {
  const input = document.querySelector<HTMLInputElement>('dialog[open] input[type="password"]')!;
  input.value = "synthetic-password";
  input.dispatchEvent(new Event("input"));
  await flushPromises();
  document.querySelector<HTMLButtonElement>("dialog[open] [data-confirm-reauth]")!.click();
  await flushPromises();
}

beforeEach(() => clearCsrf());
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

describe("module overview", () => {
  it("shows integration modules in server order and keeps authentication outside the landing", async () => {
    api((_, path) => path === "/admin/modules" ? { items: [...modules, { id: "hub", title: "Skupiny Hubu", description: "Členství", settingsUi: "hub", order: 15, showInSetup: false }, { id: "ai", title: "AI", description: "AI", settingsUi: "ai", order: 40, showInSetup: false }] } : undefined);
    const { wrapper: view } = await open();
    const cards = view.findAll("[data-module]");
    expect(cards.map((card) => card.attributes("data-module"))).toEqual(["youtrack", "editor-assist", "wiki-js-import"]);
    expect(cards[0]!.attributes("href")).toBe("#/settings/general/modules/youtrack");
    expect(view.get('[data-module-state="youtrack"]').text()).toBe("Nakonfigurováno");
    expect(view.get('[data-module-state="editor-assist"]').text()).toBe("Zapnuto");
    expect(view.get('[data-module-state="wiki-js-import"]').text()).toBe("Jednorázový import");
  });

  it("marks a module whose form this client does not have, and explains an unknown link", async () => {
    api((_, path) => (path === "/admin/modules" ? { items: [...modules, { id: "future", title: "Budoucí", description: "", settingsUi: "future-ui", order: 99, showInSetup: false }] } : undefined));
    const { wrapper: view } = await open();
    expect(view.get('[data-module="future"]').text()).toContain("Nedostupné v této verzi");
    wrapper!.unmount();
    const unknown = await open("nothing");
    expect(unknown.wrapper.text()).toContain("Modul nenalezen");
  });

  it("offers a reload when the module list fails", async () => {
    api((_, path) => (path === "/admin/modules" ? problem(500, "Server neodpovídá.") : undefined));
    const { wrapper: view } = await open();
    expect(view.get("[role=alert]").text()).toContain("Server neodpovídá.");
    expect(button(view, "Zkusit znovu").exists()).toBe(true);
  });
});

describe("Firemní přihlášení", () => {
  it("adds a provider through the wizard into the draft and saves it with the SaveBar in one PUT", async () => {
    const saved = { ...oidc(), version: "v2", restartRequired: true };
    api((method, path, body) => {
      if (path === "/admin/modules/oidc" && method === "PUT") {
        const request = body as { providers: { id: string; displayName: string; issuer: string; clientId: string; scopes: string[]; allowSignup: boolean; adminMappings: unknown[] }[] };
        saved.providers = request.providers.map((provider) => ({ ...provider, hasSecret: true, callbackUrl: "", adminMappings: provider.adminMappings as never }));
        return saved;
      }
      return undefined;
    });
    const { wrapper: view, guard } = await open("oidc");
    expect(view.get("[data-auth-legacy] a").attributes("href")).toBe("#/settings/general/authentication/login");
    expect(view.get(".settings-page-back").attributes("href")).toBe("#/settings/general/authentication");
    expect(view.text()).toContain("Firemní přihlášení");
    expect(view.get('[data-provider="hub"]').text()).toContain("Tajný klíč uložen");
    await view.get("[data-add-provider]").trigger("click");

    await view.get("[data-provider-name]").setValue("Firemní účet");
    expect((view.get("[data-provider-id]").element as HTMLInputElement).value).toBe("firemni-ucet");
    await view.get("[data-provider-issuer]").setValue("https://login.example.cz");
    await view.get("[data-provider-client]").setValue("atlas");
    await view.get("[data-provider-secret]").setValue("synthetic-secret");
    expect(view.get("[data-copy-value]").text()).toBe("https://wiki.example/signin-oidc/firemni-ucet");
    await view.get("[data-provider-signup]").trigger("click");
    await view.get("[data-add-mapping]").trigger("click");
    await view.get('input[aria-label="Hodnota skupiny nebo role"]').setValue("atlas-admins");
    expect(view.get('[aria-label="Souhrn poskytovatele"]').text()).toContain("groups = atlas-admins");
    await view.get("[data-provider-issuer]").setValue("invalid");
    expect(view.find('[aria-label="Souhrn poskytovatele"]').exists()).toBe(true);
    expect(view.get("[data-flow-next]").attributes("disabled")).toBeDefined();
    await view.get("[data-provider-issuer]").setValue("https://login.example.cz");
    expect(view.get('[aria-label="Souhrn poskytovatele"]').text()).toContain("groups = atlas-admins");
    expect(guard.dirty.value).toBe(true);
    // Leaving now can only discard: the wizard's draft is not part of the configuration yet.
    expect(guard.canSave.value).toBe(false);
    await view.get("[data-flow-next]").trigger("click");
    await flushPromises();

    expect(view.get('[data-provider="firemni-ucet"]').text()).toContain("Nový · neuložený");
    expect(guard.canSave.value).toBe(true);
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    // Who signs in, and who becomes a wiki administrator, is a security change: nothing goes out before the fresh sign-in.
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
    await reauthenticate();

    const put = calls.find((call) => call.method === "PUT")!;
    expect(put.path).toBe("/admin/modules/oidc");
    expect(put.body).toMatchObject({
      expectedVersion: "v1",
      publicOrigin: "https://wiki.example",
      providers: [
        { id: "hub" },
        { id: "firemni-ucet", displayName: "Firemní účet", issuer: "https://login.example.cz", clientId: "atlas", clientSecret: "synthetic-secret", allowSignup: true, scopes: ["openid", "profile"], adminMappings: [{ claimType: "groups", claimValue: "atlas-admins" }] },
      ],
    });
    expect((put.body as { providers: Record<string, unknown>[] }).providers[0]).not.toHaveProperty("clientSecret");
    expect(guard.dirty.value).toBe(false);
    expect(view.get("[data-oidc-restart]").text()).toContain("čeká na restart");
    expect(view.text()).toContain("Přihlášení ho použije po restartu serveru.");
  });

  it("keeps a conflicted draft over the settings another administrator saved, the submitted secret with it", async () => {
    let theirs = false;
    api((method, path) => {
      if (path !== "/admin/modules/oidc") return undefined;
      if (method === "PUT") { theirs = true; return problem(409, "Nastavení změnil jiný správce."); }
      return theirs ? { ...oidc(), version: "theirs", publicOrigin: "https://their-wiki.example", providers: [{ ...oidc().providers[0]!, displayName: "Jejich Hub" }] } : undefined;
    });
    const { wrapper: view, guard } = await open("oidc");
    await view.get("[data-oidc-origin]").setValue("https://new-wiki.example");
    await view.get("[data-edit-provider]").trigger("click");
    await view.get("[data-provider-secret]").setValue("typed-secret");
    await view.get("[data-flow-next]").trigger("click");
    await flushPromises();
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    await reauthenticate();
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ publicOrigin: "https://new-wiki.example", providers: [{ id: "hub", clientSecret: "typed-secret" }] });
    // Both changed the address, only the other administrator the provider's name.
    expect(view.get("[data-module-conflict]").text()).toContain("Veřejná HTTPS adresa wiki");
    expect(view.get("[data-module-conflict]").text()).not.toContain("Jejich Hub");
    expect(view.text()).toContain("Jejich Hub");
    expect((view.get("[data-oidc-origin]").element as HTMLInputElement).value).toBe("https://new-wiki.example");
    expect(guard.dirty.value).toBe(true);
    expect(view.find("[data-module-conflict] [data-conflict-overwrite]").exists()).toBe(false);
    // The secret was not stored either: it stays with the other changes until the next save.
    await view.get("[data-edit-provider]").trigger("click");
    expect((view.get("[data-provider-secret]").element as HTMLInputElement).value).toBe("typed-secret");
    // The explicit way out: the draft goes, the settings of the other administrator stay.
    await view.get("[data-module-conflict] [data-conflict-reload]").trigger("click");
    await flushPromises();
    expect((view.get("[data-oidc-origin]").element as HTMLInputElement).value).toBe("https://their-wiki.example");
    expect(guard.dirty.value).toBe(false);
    expect(view.find("[data-module-conflict]").exists()).toBe(false);
  });

  it("says that a secret typed alone was not saved on a conflict, and sends it again after any refusal until it is stored", async () => {
    let answer: () => unknown = () => problem(409, "Nastavení změnil jiný správce.");
    let theirs = false;
    api((method, path) => path !== "/admin/modules/oidc" ? undefined : method === "PUT" ? answer()
      : theirs ? { ...oidc(), version: "theirs", publicOrigin: "https://their-wiki.example" } : oidc());
    const { wrapper: view, guard } = await open("oidc");
    const save = async () => { await view.get("[data-save-bar-save]").trigger("click"); await flushPromises(); await reauthenticate(); };
    const puts = () => calls.filter((call) => call.method === "PUT").map((call) => call.body);
    await view.get("[data-edit-provider]").trigger("click");
    await view.get("[data-provider-secret]").setValue("typed-secret");
    await view.get("[data-flow-next]").trigger("click");
    await flushPromises();
    theirs = true;
    await save();
    expect(view.get("[data-module-conflict]").text()).toContain("vaše úpravy zůstaly");
    expect(guard.dirty.value).toBe(true);
    // A refused fresh sign-in asks again; the save it confirms still carries the secret.
    answer = () => problem(403, "Potvrďte změnu novým přihlášením.", "reauth_required");
    await save();
    expect(guard.dirty.value).toBe(true);
    answer = () => ({ ...oidc(), version: "stored" });
    await reauthenticate();
    expect(puts()).toHaveLength(3);
    for (const body of puts().slice(1)) expect(body).toMatchObject({ expectedVersion: "theirs", providers: [{ id: "hub", clientSecret: "typed-secret" }] });
    expect(guard.dirty.value).toBe(false);
    await view.get("[data-edit-provider]").trigger("click");
    expect((view.get("[data-provider-secret]").element as HTMLInputElement).value).toBe("");
  });

  it("tests only the saved provider and shows the result next to it", async () => {
    api((method, path, body) => (path === "/admin/modules/oidc/test" ? { ok: (body as { id: string }).id === "hub", message: "Discovery dokument je dostupný." } : undefined));
    const { wrapper: view } = await open("oidc");
    await view.get("[data-provider-test]").trigger("click");
    await flushPromises();
    expect(calls.filter((call) => call.path === "/admin/modules/oidc/test")).toEqual([{ method: "POST", path: "/admin/modules/oidc/test", body: { id: "hub" } }]);
    expect(view.get("[data-provider-test-result]").text()).toBe("Discovery dokument je dostupný.");
    expect(view.get("[data-provider-test-result]").attributes("data-tone")).toBe("success");
    expect(view.get("[data-provider-test-mapping]").attributes("href")).toBe("/api/auth/oidc/hub/test-mapping");

    await view.get("[data-oidc-origin]").setValue("https://other.example");
    expect(view.get("[data-provider-test]").attributes("disabled")).toBeDefined();
    expect(view.find("[data-provider-test-mapping]").exists()).toBe(false);
    await view.get("[data-save-bar-cancel]").trigger("click");
    expect((view.get("[data-oidc-origin]").element as HTMLInputElement).value).toBe("https://wiki.example");
    expect(view.get("[data-provider-test]").attributes("disabled")).toBeUndefined();
  });

  it("removes a provider only from the draft until saved, after saying who signs in through it, and requires the public origin", async () => {
    api((_, path) => (path === "/admin/modules/oidc" ? { ...oidc(), publicOrigin: "", providers: [{ ...oidc().providers[0]!, linkedAccounts: 3 }] } : undefined));
    const { wrapper: view } = await open("oidc");
    await view.get("[data-oidc-origin]").setValue("");
    await view.get("[data-remove-provider]").trigger("click");
    await flushPromises();
    // UX-N-12: removing a saved provider asks first and names its impact.
    expect(view.find('[data-provider="hub"]').exists()).toBe(true);
    expect(document.querySelector("dialog[open] [data-remove-provider-impact]")!.textContent).toContain("přihlašuje 3 účty");
    document.querySelector<HTMLButtonElement>("dialog[open] [data-confirm-action]")!.click();
    await flushPromises();
    expect(view.text()).toContain("Firemní přihlášení zatím není připojené");
    await view.get("[data-save-bar-cancel]").trigger("click");
    expect(view.find('[data-provider="hub"]').exists()).toBe(true);
    await view.get("[data-oidc-origin]").setValue(" ");
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
    expect(view.text()).toContain("Zadejte adresu, na které uživatelé wiki otevírají.");
  });

  it("keeps the restart and local sign-in notes", async () => {
    api((_, path) => (path === "/admin/modules/oidc" ? { ...oidc(), restartRequired: true, builtinEnabled: false } : undefined));
    const { wrapper: view } = await open("oidc");
    expect(view.get("[data-oidc-restart]").text()).toContain("čeká na restart serveru");
    expect(view.get("[data-oidc-builtin]").text()).toContain("vypnuté");
    // A pending restart makes the mapping test meaningless until the new configuration runs.
    expect(view.find("[data-provider-test-mapping]").exists()).toBe(false);
  });

  it("suggests a stable id from the button name", () => {
    expect(providerSlug("Firemní účet")).toBe("firemni-ucet");
    expect(providerSlug("123 Hub")).toBe("p-123-hub");
    expect(providerSlug("")).toBe("");
  });
});

describe("YouTrack", () => {
  const chosen = (view: VueWrapper) => view.findAll('[data-youtrack-space="space"] [data-tag]').map((tag) => tag.text());
  const choose = async (view: VueWrapper, text: string) => {
    const field = view.get('[data-youtrack-space="space"] input');
    await field.trigger("focusin");
    await field.setValue(text);
    await field.trigger("keydown", { key: "Enter" });
  };

  it("chooses a space's projects by their names among those the connection listed, an unknown one stays by its ID", async () => {
    api((method, path) => (path === "/admin/integrations/youtrack" && method === "GET" ? { ...youtrack(), spaceProjects: [{ spaceId: "space", projectIds: ["0-7", "0-99"] }] }
      : path === "/admin/integrations/youtrack/test" ? { ok: true, checkedAt: "2026-10-01T10:00:00Z", message: "Spojení funguje.", projects: [{ id: "0-20", name: "Provoz a servery", shortName: "OPS" }] } : undefined));
    const { wrapper: view, guard } = await open("youtrack");
    expect(chosen(view)).toEqual(["ATLAS", "0-99"]);
    expect(guard.dirty.value).toBe(false);
    // A test lists the projects that are there now, with the names to search by.
    await view.get("[data-youtrack-test]").trigger("click");
    await flushPromises();
    await choose(view, "servery");
    expect(chosen(view)).toEqual(["ATLAS", "0-99", "OPS"]);
    expect(guard.dirty.value).toBe(true);
    await view.get('[data-tag="0-20"]').trigger("click");
    expect(guard.dirty.value).toBe(false);
  });

  it("saves the connection and projects with the CAS version, then clears the token", async () => {
    api((method, path, body) => (path === "/admin/integrations/youtrack" && method === "PUT" ? { ...youtrack(), baseUrl: (body as { baseUrl: string }).baseUrl, version: "next" } : undefined));
    const { wrapper: view, guard } = await open("youtrack");
    expect(view.get('[data-module-header-state="youtrack"]').text()).toBe("Nakonfigurováno");
    await view.get("[data-youtrack-url]").setValue("https://new.example");
    await view.get("[data-youtrack-token]").setValue("fixture-only");
    await choose(view, "HR");
    expect(guard.dirty.value).toBe(true);
    expect(view.get("[data-youtrack-test]").attributes("disabled")).toBeDefined();
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(calls.find((call) => call.method === "PUT")!.body).toEqual({
      enabled: true,
      baseUrl: "https://new.example",
      token: "fixture-only",
      clearToken: false,
      expectedVersion: "observed",
      spaceProjects: [{ spaceId: "space", projectIds: ["0-7", "0-12"] }],
    });
    expect((view.get("[data-youtrack-token]").element as HTMLInputElement).value).toBe("");
    expect(guard.dirty.value).toBe(false);
  });

  it("answers a conflict with the note, keeps the address and the typed token and saves both over the version of the other administrator", async () => {
    let theirs = false;
    api((method, path) => {
      if (path !== "/admin/integrations/youtrack") return undefined;
      if (method === "PUT") { theirs = true; return problem(409, "Nastavení změnil jiný správce."); }
      return theirs ? { ...youtrack(), version: "theirs", spaceProjects: [{ spaceId: "space", projectIds: ["0-99"] }] } : undefined;
    });
    // The second save is held back so that the note can be looked at while its request is pending.
    const answer = fetch;
    let hold = false;
    let release = () => {};
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (hold && init?.method === "PUT") await new Promise<void>((resolve) => (release = resolve));
      return answer(input, init);
    }));
    const { wrapper: view } = await open("youtrack");
    await view.get("[data-youtrack-url]").setValue("https://new.example");
    await view.get("[data-youtrack-token]").setValue("fixture-only");
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(calls.find((call) => call.method === "PUT")!.body).toMatchObject({ token: "fixture-only", expectedVersion: "observed" });
    expect(view.find("[data-module-conflict]").exists()).toBe(true);
    expect((view.get("[data-youtrack-url]").element as HTMLInputElement).value).toBe("https://new.example");
    expect((view.get("[data-youtrack-token]").element as HTMLInputElement).value).toBe("fixture-only");

    hold = true;
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(view.get("[data-save-bar-save]").attributes("disabled")).toBeDefined();
    expect(view.find("[data-module-conflict]").exists()).toBe(false);
    release();
    await flushPromises();
    expect(calls.filter((call) => call.method === "PUT")[1]!.body).toMatchObject({ expectedVersion: "theirs", baseUrl: "https://new.example", token: "fixture-only", spaceProjects: [{ spaceId: "space", projectIds: ["0-99"] }] });
  });

  it("says that a token typed alone was not saved, whatever the refusal, and keeps it until it is stored or thrown away", async () => {
    let current = youtrack();
    let answer: () => unknown = () => { current = { ...current, version: "theirs", spaceProjects: [] }; return problem(409, "Nastavení změnil jiný správce."); };
    api((method, path) => path !== "/admin/integrations/youtrack" ? undefined : method === "PUT" ? answer() : current);
    const { wrapper: view, guard } = await open("youtrack");
    const token = () => (view.get("[data-youtrack-token]").element as HTMLInputElement).value;
    await view.get("[data-youtrack-token]").setValue("fixture-only");
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(view.get("[data-module-conflict]").text()).toContain("vaše úpravy zůstaly");
    expect(view.text()).toContain("Neuloženo");
    expect(guard.dirty.value).toBe(true);
    expect(token()).toBe("fixture-only");
    // Theirs was a new token too, which nobody can see: the server's reason stands beside the typed one.
    answer = () => { current = { ...current, version: "theirs again" }; return problem(409, "Nastavení změnil jiný správce."); };
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(view.text()).toContain("Nastavení změnil jiný správce.");
    expect(token()).toBe("fixture-only");
    // No other version, only a failure: said in the bar, with the token still to save.
    answer = () => problem(503, "YouTrack neodpovídá.");
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(view.get(".save-bar").text()).toContain("YouTrack neodpovídá.");
    expect(guard.dirty.value).toBe(true);
    expect(token()).toBe("fixture-only");
    await view.get("[data-save-bar-cancel]").trigger("click");
    expect(token()).toBe("");
    expect(guard.dirty.value).toBe(false);
  });

  it("tests only the stored connection and reports an upstream failure beside the button", async () => {
    api((method, path) => (path === "/admin/integrations/youtrack/test" ? problem(502, "YouTrack není dostupný.") : undefined));
    const { wrapper: view } = await open("youtrack");
    await view.get("[data-youtrack-test]").trigger("click");
    await flushPromises();
    expect(calls.filter((call) => call.path.endsWith("/test"))).toHaveLength(1);
    expect(view.get("[data-youtrack-test-error]").text()).toContain("není dostupný");
    expect(view.find("[data-youtrack-test-result]").exists()).toBe(false);
  });

  it("cancel discards token and project edits without a request", async () => {
    api();
    const { wrapper: view } = await open("youtrack");
    await view.get("[data-youtrack-token]").setValue("fixture-only");
    await choose(view, "HR");
    expect(chosen(view)).toEqual(["ATLAS", "HR"]);
    await view.get("[data-save-bar-cancel]").trigger("click");
    expect((view.get("[data-youtrack-token]").element as HTMLInputElement).value).toBe("");
    expect(chosen(view)).toEqual(["ATLAS"]);
    expect(calls.some((call) => call.method === "PUT")).toBe(false);
  });
});

describe("Návrhy při psaní", () => {
  it("is on by default and saves the switch with the CAS version", async () => {
    api((method, path, body) => (path === "/admin/modules/editor-assist" && method === "PUT" ? { enabled: (body as { enabled: boolean }).enabled, version: "v1" } : undefined));
    const { wrapper: view, guard } = await open("editor-assist");
    expect(view.get("[data-editor-assist-status]").text()).toBe("Zapnuto");
    expect(view.get("[data-editor-assist-enabled]").attributes("aria-checked")).toBe("true");
    expect(guard.dirty.value).toBe(false);
    await view.get("[data-editor-assist-enabled]").trigger("click");
    expect(guard.dirty.value).toBe(true);
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(calls.find((call) => call.method === "PUT")).toEqual({ method: "PUT", path: "/admin/modules/editor-assist", body: { enabled: false, expectedVersion: null } });
    expect(view.get("[data-editor-assist-status]").text()).toBe("Vypnuto");
    expect(guard.dirty.value).toBe(false);
  });

  it("keeps the draft and says why when a save is refused with 409", async () => {
    api((method, path) => (path === "/admin/modules/editor-assist" && method === "PUT" ? problem(409, "Údaj se mezitím změnil.") : undefined));
    const { wrapper: view, guard } = await open("editor-assist");
    await view.get("[data-editor-assist-enabled]").trigger("click");
    await view.get("[data-save-bar-save]").trigger("click");
    await flushPromises();
    expect(view.get(".save-bar").text()).toContain("Údaj se mezitím změnil.");
    expect(guard.dirty.value).toBe(true);
    await view.get("[data-save-bar-cancel]").trigger("click");
    expect(guard.dirty.value).toBe(false);
    expect(view.get("[data-editor-assist-enabled]").attributes("aria-checked")).toBe("true");
  });
});
