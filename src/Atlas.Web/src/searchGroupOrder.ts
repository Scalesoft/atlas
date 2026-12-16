import { foldText } from "./lib/foldText";
import { plainTitle } from "./lib/plainTitle";

/** A title as the server compares it (SearchText.Normalize): no case, no diacritics, punctuation as single spaces. */
const searchable = (text: string) => foldText(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** 0 the whole title, 1 the start of the title, 2 every word starts a word of the title, 3 none of these. */
// shortcut: another form of a word („smlouva“ for „Smlouvy“) is no title match here; share the server's stem if the owner meets it.
export function titleMatch(title: string, query: string): number {
  const folded = searchable(title), wanted = searchable(query);
  if (!wanted) return 3;
  const words = folded.split(" ");
  return folded === wanted ? 0 : folded.startsWith(wanted) ? 1 : wanted.split(" ").every(word => words.some(own => own.startsWith(word))) ? 2 : 3;
}

/**
 * UX SE3-3: the omnisearch's groups (Stránky, Nadpisy, Tabule, …) by their best title match, and each group's items likewise, so
 * the item whose whole title (or else its start) is the query is the preselected first one whatever its kind; Enter opens it.
 * 5.3: what the query names comes before a hit in a page's text: a group found by its name (`named`: people, spaces, a topic of
 * Znalosti) ranks as a title that names every word (2), above the pages, headings, boards and comments that only say it (3).
 * UX SE5-1: a group with `rankFloor` (the headings) never outranks a better group on its own whole-title match: a heading called „Server“ is
 * no more the page the reader means than „Serverová strana“, and 49 of them must not push the page titles below the fold.
 * A `rankFloor` of 4 (YouTrack) is below any match, even none (3): such a group is always last, after the spaces too.
 * Stable: without such a match the groups and the server's order stay as they are.
 */
export function orderSearchGroups<G extends { items: readonly { title: string }[]; rankFloor?: number; named?: boolean }>(groups: readonly G[], query: string): G[] {
  const ranked = groups.map((group, position) => {
    const items = group.items.map((item, index) => ({ item, index, rank: Math.min(titleMatch(plainTitle(item.title), query), group.named ? 2 : 3) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index);
    return { group: { ...group, items: items.map(entry => entry.item) } as G, position, rank: Math.max(group.rankFloor ?? 0, items[0]?.rank ?? 3) };
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.position - b.position).map(entry => entry.group);
}
