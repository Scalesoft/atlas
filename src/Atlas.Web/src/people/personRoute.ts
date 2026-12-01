import { contactOfAccount } from "../contacts/contactDock";
import type { ProfileTab } from "../shellRoute";

/** The account card's tabs became sections of the person page (people model 5.3.2): Činnost is Záznam změn there. */
const cardSections: Record<string, string> = { access: "access", account: "account", groups: "groups", tokens: "tokens", activity: "audit", new: "access/new" };
/** One's own person is the profile: the profile section of each person section. */
const profileTabs: Record<string, ProfileTab> = { overview: "overview", knowledge: "knowledge", activity: "activity", mentions: "mentions", access: "access", groups: "access", tokens: "api", account: "account", audit: "audit" };

/**
 * Where a person address really leads (loaded only for the addresses that need it, so the shell's first load stays small): the former
 * account card (`#/settings/people/accounts/<id>[/tab]`, also `…/account?oddil=api`) and `#/people/account/<id>/<section>` to the
 * account's own contact, one's own person to the profile. Undefined when the account has no person.
 */
export async function personTarget(hash: string, ownContactId: string | null | undefined, resolve = contactOfAccount): Promise<string | undefined> {
  const card = /^#\/settings\/people\/accounts\/([a-zA-Z0-9-]+)(?:\/([a-z]+))?\/?(\?.*)?$/.exec(hash);
  const account = card ? undefined : /^#\/people\/account\/([a-zA-Z0-9-]+)\/?([^?]*)(\?.*)?$/.exec(hash);
  const named = card ?? account;
  const contactId = named ? await resolve(named[1]!) : /^#\/people\/([a-zA-Z0-9-]+)/.exec(hash)?.[1];
  if (!contactId) return undefined;
  const section = card ? cardSections[card[2] ?? "access"] ?? "access" : (account ? account[2] : /^#\/people\/[^/?]+\/?([^?]*)/.exec(hash)?.[1]) || "overview";
  const query = named?.[3] ?? /\?.*$/.exec(hash)?.[0] ?? "";
  if (contactId === ownContactId) return `#/profile/${profileTabs[section.split("/")[0]!] ?? "overview"}`;
  return `#/people/${encodeURIComponent(contactId)}/${section}${query}`;
}
