/**
 * Hash routes of the settings surfaces (plan 2026-09-27):
 * - global settings for the wiki administrator: `#/settings/<group>/<section>`,
 * - space settings for a space administrator (or the wiki administrator): `#/spaces/<spaceId>/settings/<section>`,
 * - the person page for everyone (people model 5.3.2): `#/people/<contactId>/<section>`; `#/people/account/<accountId>/<section>`
 *   names the person by an account and the shell resolves it to the account's own contact.
 * The application shell only needs to recognise them; the settings surface parses the rest itself.
 * Old links keep working: `#/settings` and the former tab names redirect to their new sections.
 */
export const globalSettingsBase = "#/settings";
export const globalSettingsHome = `${globalSettingsBase}/security/overview`;

export function spaceSettingsBase(spaceId: string) {
  return `#/spaces/${encodeURIComponent(spaceId)}/settings`;
}
export function spaceSettingsHash(spaceId: string, section = "general") {
  return `${spaceSettingsBase(spaceId)}/${section}`;
}

/** The former `#/settings` tabs and removed sections, now sections of their own. */
const legacySections: Record<string, string> = {
  users: "people/accounts",
  accounts: "people/accounts",
  groups: "people/groups",
  modules: "general/modules",
  audit: "security/audit",
  backups: "general/backups",
  // Záloha do Gitu became a tab of Zálohy (one page for every backup, 2026-09-29).
  "general/git-backup": "general/backups/git",
  vaults: "security/vaults",
  // Přehled práv became the person's card (security centre redesign 2026-09-29).
  "security/access": "people/accounts",
};

export function personBase(contactId: string) {
  return `#/people/${encodeURIComponent(contactId)}`;
}
/** The account card's tabs became sections of the person page (people model 5.3.2): Činnost is Záznam změn there. */
const cardSections: Record<string, string> = { access: "access", account: "account", groups: "groups", tokens: "tokens", activity: "audit", new: "access/new" };

export type SettingsLocation =
  | { scope: "global"; hash: string; redirect: boolean }
  | { scope: "space"; spaceId: string; hash: string; redirect: boolean }
  /** `accountId`: the person is named by an account; the hash names the section and the shell asks for the contact first. */
  | { scope: "person"; contactId: string; hash: string; redirect: boolean }
  | { scope: "person"; accountId: string; hash: string; redirect: boolean };

/** Which settings surface a hash belongs to, and the canonical hash when it has to be redirected. */
export function resolveSettingsHash(hash: string): SettingsLocation | undefined {
  // The former account card (`people/accounts/<id>[/tab]`, also the profile's link `…/account?oddil=api`) is the person page now.
  const card = /^#\/settings\/people\/accounts\/([a-zA-Z0-9-]+)(?:\/([a-z]+))?\/?(\?.*)?$/.exec(hash);
  if (card && card[1] !== "new") {
    const section = card[2] ? cardSections[card[2]] : "access";
    if (section) return { scope: "person", accountId: card[1]!, hash: `#/people/account/${card[1]}/${section}${card[3] ?? ""}`, redirect: true };
  }
  const account = /^#\/people\/account\/([a-zA-Z0-9-]+)(?:\/([^?]*))?(\?.*)?$/.exec(hash);
  if (account) return { scope: "person", accountId: account[1]!, hash, redirect: true };
  const person = /^#\/people\/([a-zA-Z0-9-]+)(?:\/([^?]*))?(\?.*)?$/.exec(hash);
  if (person) {
    const path = (person[2] ?? "").replace(/\/+$/, "");
    if (!path) return { scope: "person", contactId: person[1]!, hash: `${personBase(person[1]!)}/overview${person[3] ?? ""}`, redirect: true };
    return { scope: "person", contactId: person[1]!, hash, redirect: false };
  }
  const global = /^#\/settings(?:\/([^?]*))?(\?.*)?$/.exec(hash);
  if (global) {
    const path = (global[1] ?? "").replace(/\/+$/, "");
    if (!path) return { scope: "global", hash: globalSettingsHome, redirect: true };
    // Only an entry of the table itself: `constructor` or `toString` is a property of every object, not an old link.
    const legacy = Object.hasOwn(legacySections, path) ? legacySections[path] : undefined;
    if (legacy) return { scope: "global", hash: `${globalSettingsBase}/${legacy}`, redirect: true };
    return { scope: "global", hash, redirect: false };
  }
  const space = /^#\/spaces\/([a-zA-Z0-9-]+)\/settings(?:\/([^?]*))?(\?.*)?$/.exec(hash);
  if (space) {
    const spaceId = space[1]!;
    const path = (space[2] ?? "").replace(/\/+$/, "");
    if (!path) return { scope: "space", spaceId, hash: spaceSettingsHash(spaceId), redirect: true };
    return { scope: "space", spaceId, hash, redirect: false };
  }
  return undefined;
}

/** The first segment below `…/settings/` of a space settings hash; Obecné when the hash names none. */
export function spaceSettingsSection(hash: string) {
  return /^#\/spaces\/[a-zA-Z0-9-]+\/settings\/([^/?]+)/.exec(hash)?.[1] ?? "general";
}

/** The same section of another space. What lies below the section (a vault, a person, an exception) names a record of the old space and is dropped. */
export function sameSectionInSpace(hash: string, spaceId: string) {
  return spaceSettingsHash(spaceId, spaceSettingsSection(hash));
}

/** The account-named address of a person with the contact resolved: `#/people/account/<a>/<rest>` → `#/people/<contact>/<rest>`. */
export function personHashOf(hash: string, contactId: string) {
  const rest = /^#\/people\/account\/[a-zA-Z0-9-]+\/?([^?]*)(\?.*)?$/.exec(hash);
  return `${personBase(contactId)}/${rest?.[1] || "overview"}${rest?.[2] ?? ""}`;
}

/** True when both hashes are on the same settings surface (global, the same space, or the same person). */
export function sameSettingsSurface(a: SettingsLocation | undefined, b: SettingsLocation | undefined) {
  if (!a || !b || a.scope !== b.scope) return false;
  if (a.scope === "person") return "contactId" in a && "contactId" in b && a.contactId === b.contactId;
  return a.scope === "global" || (b.scope === "space" && a.scope === "space" && a.spaceId === b.spaceId);
}
