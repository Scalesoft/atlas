import { api } from "../api";
import { liveObjects, type LiveObjects } from "../objects/liveObjects";
import { showObjectDetail } from "../objects/objectDetail";
import { pageLink } from "../pageLinks";
import { contactTypeId } from "./contactData";
import type { PersonMatch } from "./skillApi";

/**
 * The one person dock (ContentDetail; plan 5.3 §4.3 „klik na osobu kdekoli otevře týž dok“): the contact's card, E-mail · Telefon, why the
 * person matches a search (`match`, from Knihovna → Lidé, Ctrl K, the topic dock), their knowledge and a colleague's Aktivita. Opened from
 * every place that shows a person (a search result, the directory, a board card, a tree node, the page's person card, `?contact=<id>`);
 * every call opens it, also for the contact already open, and takes the focus into it. `edit` opens it with the knowledge editor. A page opened from it opens in the
 * frame. A contact the reader cannot read opens nothing.
 */
export async function showContactDetail(id: string, store: Pick<LiveObjects, "load" | "get"> = liveObjects, person: { match?: PersonMatch | null; edit?: boolean } = {}) {
  await store.load(id);
  const object = store.get(id);
  if (object?.available) showObjectDetail({ id, typeId: contactTypeId, title: object.title, spaceId: "" }, { onOpen: page => { location.hash = pageLink(page); } }, true, "overview", { ...person, refocus: true });
}

// An account's own contact, asked once per account (it never changes while the account lives; people model 5.3.2, §5.1).
const ownContacts = new Map<string, Promise<string | undefined>>();
/** The contact of an account (GET /api/people/by-account/{id}, which creates it when the account has none yet); undefined when there is none. */
export function contactOfAccount(accountId: string): Promise<string | undefined> {
  let known = ownContacts.get(accountId);
  if (!known) {
    known = api<{ contactId: string }>(`/people/by-account/${encodeURIComponent(accountId)}`).then(result => result.contactId, () => {
      ownContacts.delete(accountId);
      return undefined;
    });
    ownContacts.set(accountId, known);
  }
  return known;
}

/**
 * The person dock for whatever a surface knows of the person: a contact, or only the account (a comment's author, a version, a row of
 * access, a group member). Every place that shows a person opens it this way (docs/people-interaction-model.md §4).
 */
export async function showPersonDetail(person: { contactId: string } | { accountId: string }, options: { match?: PersonMatch | null; edit?: boolean } = {}) {
  const id = "contactId" in person ? person.contactId : await contactOfAccount(person.accountId);
  if (id) await showContactDetail(id, liveObjects, options);
}

/** The person page (`#/people/<contact>/<section>`), the place for everything about one person. */
export const personHref = (contactId: string, section?: string) => `#/people/${encodeURIComponent(contactId)}${section ? `/${section}` : ""}`;
/** The person page reached through an account only; the page resolves it to the account's contact. */
export const accountPersonHref = (accountId: string, section?: string) => `#/people/account/${encodeURIComponent(accountId)}${section ? `/${section}` : ""}`;
