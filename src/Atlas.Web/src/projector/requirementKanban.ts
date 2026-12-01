// The requirements Kanban (plan 5.3 § 7c, docs/projector-kanban-5.3.md): the rules of the board over a page's requirement headings. A view of
// the document, never stored: columns are the states (and the words of „Vlastní…“ most in use), lanes the page's sections or parties.
import { awaitedBy, keyed, type PageRequirement } from "./requirementModel";
import { overviewSections, sectionName, type OutlineEntry } from "./requirementOverview";
import type { RequirementState } from "./requirementTypes";

/**
 * The columns in their order (owner's decision 2): the flow from not started to done, „blokováno“ (an unplanned obstacle) between „čeká
 * na vstup“ (a planned wait) and „rozpracováno“. „Netýká se“ is no column: it folds under the board.
 */
export const kanbanStates = ["planned", "waiting_for_input", "blocked", "in_progress", "done"] as const satisfies readonly RequirementState[];

/** A column: a state, or a word of „Vlastní…“ (`stateLabel`) right after the state it counts as. */
export interface KanbanColumn { readonly id: string; readonly state: RequirementState; readonly word: string }

/** Words compare without regard to case („K ověření“ is „k ověření“). */
export const columnId = (state: RequirementState, word = "") => word.trim() ? `${state}:${word.trim().toLowerCase()}` : state;
const ownColumn = (item: PageRequirement) => columnId(item.attrs.state, item.attrs.stateLabel);

/** At most this many words get a column (owner's decision 11); the others stay a chip on their cards. */
export const KANBAN_WORD_COLUMNS = 3;

/**
 * The board's columns: the five states, and after each state the words of its requirements that are among the `words` most in use on
 * the page (a tie goes to the word the page mentions first). A word nobody uses has no column.
 */
export function kanbanColumns(items: readonly PageRequirement[], words = KANBAN_WORD_COLUMNS): KanbanColumn[] {
  const uses = new Map<string, KanbanColumn & { count: number }>();
  for (const item of items) {
    const word = item.attrs.stateLabel.trim(), id = ownColumn(item), use = uses.get(id);
    if (!word || item.attrs.state === "not_applicable") continue;
    if (use) use.count++; else uses.set(id, { id, state: item.attrs.state, word, count: 1 });
  }
  // A stable sort: equal counts keep the page's order.
  const chosen = [...uses.values()].sort((a, b) => b.count - a.count).slice(0, Math.max(0, words));
  return kanbanStates.flatMap(state => [{ id: state, state, word: "" }, ...chosen.filter(use => use.state === state).map(({ id, word }) => ({ id, state, word }))]);
}

/** The column a card is in: its word's when the word has one, else its state's (its word is then a chip on the card). */
export const placeOf = (columns: readonly KanbanColumn[], item: PageRequirement) => {
  const own = ownColumn(item);
  return columns.some(column => column.id === own) ? own : item.attrs.state;
};

/** The neighbour column a card moves to by Alt+←/→, undefined at either end (or for a card in no column, „netýká se“). */
export function stepColumn(columns: readonly KanbanColumn[], item: PageRequirement, by: -1 | 1): KanbanColumn | undefined {
  const at = columns.findIndex(column => column.id === placeOf(columns, item));
  return at < 0 ? undefined : columns[at + by];
}

/** The width of a column and the gap after it (10.5 rem and 1 rem at 16 px): the room decides how many columns show. */
export const KANBAN_COLUMN_PX = 168, KANBAN_GAP_PX = 16;
/**
 * How many columns of words the board's width holds beside the five states, or -1 when not even the five fit (one column at a time then).
 * Words give way first (owner's decision 11): 904 px hold the five states, every word column asks for 184 px more.
 */
export function wordRoom(width: number): number {
  const fits = Math.floor((width + KANBAN_GAP_PX) / (KANBAN_COLUMN_PX + KANBAN_GAP_PX));
  return fits < kanbanStates.length ? -1 : Math.min(KANBAN_WORD_COLUMNS, fits - kanbanStates.length);
}

export type KanbanGrouping = "" | "section" | "party";
export const kanbanGroupings: readonly KanbanGrouping[] = ["section", "party", ""];
/** A swimlane: its key, its name ("" without grouping or for none named) and its requirements in the document's order. */
export interface KanbanLane<T extends PageRequirement = PageRequirement> { readonly key: string; readonly label: string; readonly items: T[] }

/**
 * The lanes: one unnamed lane without grouping, the page's sections in the document's order (a section is the nearest heading, named
 * with the headings above it), or the parties by first mention ("" for none named, shown as „Bez určení“).
 */
export function kanbanLanes<T extends PageRequirement>(items: readonly T[], grouping: KanbanGrouping, entries: readonly OutlineEntry[]): KanbanLane<T>[] {
  if (grouping === "section") return overviewSections(items, entries).map(section => ({ key: section.key, label: sectionName(section.path), items: section.items }));
  if (grouping === "party") {
    const lanes = new Map<string, T[]>();
    for (const item of items) { const party = item.attrs.party.trim(); lanes.set(party, [...lanes.get(party) ?? [], item]); }
    return [...lanes].map(([party, laneItems]) => ({ key: `party:${party}`, label: party, items: laneItems }));
  }
  return [{ key: "", label: "", items: [...items] }];
}

/**
 * Who blocks and why, read from the blocked requirement's record „Blokováno: kdo — co“ (its newest history line, else its first note:
 * `blockedReason`, requirementOverview.ts): the part before the dash is who, the rest what. A record without a dash is a reason alone.
 */
export function blockerOf(record: string): { who: string; reason: string } {
  // A note written as the record itself keeps its word (content, as the page carries it).
  const text = record.trim().replace(/^Blokováno:?\s*/, ""), at = text.indexOf(" — ");
  return at < 0 ? { who: "", reason: text } : { who: text.slice(0, at).trim(), reason: text.slice(at + 3).trim() };
}
/** The record a blocker question writes after „Blokováno: “ (recordHeading). */
export const blockerRecord = (who: string, reason: string) => [who.trim(), reason.trim()].filter(Boolean).join(" — ");

/** The unfinished prerequisites of each requirement of the page that waits for some (the card's „čeká na N“). */
export function awaitedOf<T extends PageRequirement>(items: readonly T[]): Map<string, T[]> {
  const byKey = keyed(items), found = new Map<string, T[]>();
  for (const item of items) { const open = awaitedBy(item, byKey); if (open.length) found.set(item.id, open); }
  return found;
}

/**
 * The cards an update moved (a state or a word changed), by id, in the document's order: what a colleague's or an agent's change did to
 * the board. One update moving several is one bulk change (the stack).
 */
export function movedCards(before: readonly PageRequirement[], after: readonly PageRequirement[]): { id: string; state: RequirementState; word: string }[] {
  const was = new Map(before.map(item => [item.id, item]));
  return after.flatMap(item => {
    const old = was.get(item.id);
    return old && (old.attrs.state !== item.attrs.state || old.attrs.stateLabel.trim() !== item.attrs.stateLabel.trim())
      ? [{ id: item.id, state: item.attrs.state, word: item.attrs.stateLabel.trim() }] : [];
  });
}

/** Up to eight cards a stack deals one by one; from nine on, each column it deals to gets its group at once (owner's decision 12). */
export const DEAL_ONE_BY_ONE = 8;
/** The dealing order of a stack: one unit per card up to eight, else one unit per column it deals to (`cellOf`), in the stack's order. */
export function dealUnits<T>(cards: readonly T[], cellOf: (card: T) => unknown): T[][] {
  if (cards.length <= DEAL_ONE_BY_ONE) return cards.map(card => [card]);
  const groups = new Map<unknown, T[]>();
  for (const card of cards) { const cell = cellOf(card); groups.set(cell, [...groups.get(cell) ?? [], card]); }
  return [...groups.values()];
}
