// @vitest-environment node
import { describe, expect, it } from "vitest";
import { personTarget } from "./personRoute";

const resolve = async (accountId: string) => (accountId === "u-1" ? "c-1" : accountId === "u-me" ? "c-me" : undefined);

describe("where a person address leads (people model 5.3.2)", () => {
  it("sends the former account card and an account-named person to the account's contact", async () => {
    expect(await personTarget("#/settings/people/accounts/u-1", "c-me", resolve)).toBe("#/people/c-1/access");
    // Činnost is Záznam změn; the profile's API link keeps its query.
    expect(await personTarget("#/settings/people/accounts/u-1/activity", "c-me", resolve)).toBe("#/people/c-1/audit");
    expect(await personTarget("#/settings/people/accounts/u-1/account?oddil=api", "c-me", resolve)).toBe("#/people/c-1/account?oddil=api");
    expect(await personTarget("#/settings/people/accounts/u-1/new", "c-me", resolve)).toBe("#/people/c-1/access/new");
    expect(await personTarget("#/people/account/u-1", "c-me", resolve)).toBe("#/people/c-1/overview");
    expect(await personTarget("#/people/account/u-1/knowledge", "c-me", resolve)).toBe("#/people/c-1/knowledge");
    expect(await personTarget("#/people/account/u-gone", "c-me", resolve)).toBeUndefined();
  });

  it("makes one's own person the profile, at the matching section", async () => {
    expect(await personTarget("#/people/c-me/tokens", "c-me", resolve)).toBe("#/profile/api");
    expect(await personTarget("#/people/c-me", "c-me", resolve)).toBe("#/profile/overview");
    expect(await personTarget("#/settings/people/accounts/u-me/account", "c-me", resolve)).toBe("#/profile/account");
  });
});
