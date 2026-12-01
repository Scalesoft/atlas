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
