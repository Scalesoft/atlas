import { computed, shallowReactive, shallowRef, toRaw } from "vue";
import type { UnsentSession } from "@atlas/markdown/collaboration/signalr";

/** The text of a page as its writer last saw it, while the server does not have all of it. Projected only when it is copied. */
export interface UnsentText { account: string; pageId: string; title: string; markdown: () => string; copied?: boolean }

/**
 * How long a page that was left goes on delivering its typing: a dead connection is noticed after 30 s (SignalR's server timeout) and
 * the rejoin needs a moment. Then the person gets the text to copy.
 */
const DELIVERY_MS = 60_000;

/**
 * Typing the server never acknowledged, in one place (COLL-1 to 5): a page that was left goes on delivering it without its editor
 * (`deliverUnsent`), and what the server refused, or did not take in time, is held for its writer to copy (UnsentTextNotice). The tab's
 * memory only, and only for the account that typed it: a session that ended keeps it until somebody signs in, another account drops it.
 */
const held = shallowReactive<UnsentText[]>([]);
const deliveries = shallowReactive(new Map<UnsentSession, UnsentText>());
const account = shallowRef<string>();
/** Off once the account signed out on purpose: what its closing editors still report is dropped. */
let keeping = true;

/** What the signed-in person can copy. */
export const unsentTexts = computed(() => held.filter(text => text.account === account.value));
/** Closing the tab now would lose typing. */
export const unsentTextLeft = () => deliveries.size > 0 || held.some(text => !text.copied);

const indexOf = (text: UnsentText) => held.findIndex(other => toRaw(other) === toRaw(text));
export function holdUnsentText(text: UnsentText) {
  if (!keeping || (account.value && account.value !== text.account) || indexOf(text) >= 0) return;
  held.push(shallowReactive(text));
}
export function releaseUnsentText(text: UnsentText) {
  const index = indexOf(text);
  if (index >= 0) held.splice(index, 1);
}

/** The editor went while the server had not acknowledged everything (`onUnsent` of the page's session). */
export function deliverUnsent(session: UnsentSession, text: UnsentText) {
  deliveries.set(session, text);
  const timer = setTimeout(session.stop, DELIVERY_MS);
  void session.settled.then(acknowledged => {
    clearTimeout(timer);
    deliveries.delete(session);
    if (!acknowledged) holdUnsentText(text);
  });
  // Nobody signed in, or somebody else: the connection would carry the text under the wrong account.
  if (account.value !== text.account) session.stop();
}

/** Resolves once every page that was left has delivered its typing, at the latest after `timeoutMs`. */
export async function untilDelivered(timeoutMs: number) {
  if (!deliveries.size) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all([...deliveries.keys()].map(session => session.settled)), new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })]);
  clearTimeout(timer);
}

/** The shell says who is signed in (undefined: nobody). */
export function setUnsentAccount(id: string | undefined) {
  account.value = id;
  for (const [session, text] of deliveries) if (text.account !== id) session.stop();
  if (!id) return;
  keeping = true;
  for (const text of held.filter(text => text.account !== id)) releaseUnsentText(text);
}
/** A deliberate sign-out: nothing typed stays. */
export function forgetUnsentText() {
  keeping = false;
  held.length = 0;
  for (const session of deliveries.keys()) session.stop();
}
