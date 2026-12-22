import { afterEach, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { fakeApi, mountPage, problem } from "../general/testing";
import { createVaultRegistry } from "../vaultRegistry";
import AddVaultPage from "./AddVaultPage.vue";
import VaultWizard from "../vaults/VaultWizard.vue";

vi.mock("../vaultRegistry", async (original) => {
  const module = await original<typeof import("../vaultRegistry")>();
  const registry = module.createVaultRegistry();
  return { ...module, createVaultRegistry: () => registry, useVaultRegistry: () => registry };
});
afterEach(() => vi.unstubAllGlobals());

it("a retry after a refused vault keeps the new location that was already saved", async () => {
  let refused = false;
  const calls = fakeApi((method, path, body) => {
    if (path.startsWith("/vault-locations")) return method === "GET" ? [] : { id: "l-1", ...(body as object), hasPassword: true, vaultCount: 0 };
    if (method !== "GET" && !refused) { refused = true; return problem(400, "Hlavní heslo nesouhlasí."); }
    return method === "GET" ? [] : { id: "v-1", name: "Trezor", entryCount: 2, spaceId: "provoz" };
  });
  createVaultRegistry().loaded.value = true;
  const { wrapper } = mountPage(AddVaultPage, { spaceId: "provoz", backPath: "vaults" }, { hash: "#/spaces/provoz/settings/vaults/new" });
  await flushPromises();
  const submit = wrapper.getComponent(VaultWizard).props("submit");
  const draft = { mode: "attach" as const, vault: { spaceId: "provoz", locationId: "", name: "Trezor", fileName: "a.kdbx" }, password: "synthetic", newLocation: { name: "Sdílení", kind: "smb" as const, root: "smb://server/share", username: "", domain: "", password: "" } };
  await expect(submit(draft)).rejects.toThrow("Hlavní heslo nesouhlasí.");
  await submit({ ...draft, newLocation: { ...draft.newLocation, name: "Sdílení 2" } });
  const saves = calls.filter((call) => call.path.startsWith("/vault-locations") && call.method !== "GET");
  expect(saves.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /vault-locations", "PUT /vault-locations/l-1"]);
  expect(calls.at(-1)?.body).toMatchObject({ locationId: "l-1" });
  wrapper.unmount();
});
