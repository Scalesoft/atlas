// Prototype 5.3 (Kanban of a deployment page's requirements): local sample data and the rules of the board. Development only, no backend.
import { plural } from "../../../../i18n";
import { uniqueKey } from "../../../../projector/requirementModel";
import type { RequirementState } from "../../../../projector/requirementTypes";
import { sampleRequirements, type ProtoRequirement } from "../projector53/data";

/**
 * A requirement of the prototype: the 5.3 dependencies prototype's, with a deadline (today's heading attribute `date`) and the heading's
 * own word for its state (`stateLabel`, the state menu's „Vlastní…“: „k ověření“ counts as the state under it).
 */
export interface KanbanRequirement extends ProtoRequirement { readonly deadline?: string; readonly stateLabel?: string }

/**
 * The columns (owner's decision 2026-11-30): the flow from not started to done, „blokováno“ (an unplanned obstacle) between „čeká na
 * vstup“ (a planned wait) and „rozpracováno“. „Netýká se“ is no column: it folds under the board.
 */
export const columnStates = ["planned", "waiting_for_input", "blocked", "in_progress", "done"] as const satisfies readonly RequirementState[];
/** The arrow after a column, in the columns' order. */
export const flowsInto = (state: RequirementState) => state !== "done" && state !== "not_applicable";
/**
 * A column of the board: a state, or a word of „Vlastní…“ in use on the page, right after the state it counts as (its tone, its
 * count in the progress). Only the three words most in use get a column (owner's decision 2026-11-30; a tie goes to the word the page
 * mentions first), and only while the room holds them (`words`); every other word stays a chip on its card in its state's column.
 */
export interface Column { readonly id: string; readonly state: RequirementState; readonly word: string }
export const columnId = (state: RequirementState, word = "") => word ? `${state}:${word.trim().toLocaleLowerCase("cs")}` : state;
export const columnOfItem = (item: KanbanRequirement) => columnId(item.state, item.stateLabel);
export function columnsOf(items: readonly KanbanRequirement[], words = 3): Column[] {
  const uses = new Map<string, Column & { count: number }>();
  for (const item of items) {
    const word = item.stateLabel?.trim(), id = columnOfItem(item), use = uses.get(id);
    if (!word || item.state === "not_applicable") continue;
    if (use) use.count++; else uses.set(id, { id, state: item.state, word, count: 1 });
  }
  // A stable sort: equal counts keep the page's order.
  const chosen = [...uses.values()].sort((a, b) => b.count - a.count).slice(0, Math.max(0, words));
  return columnStates.flatMap(state => [{ id: state, state, word: "" }, ...chosen.filter(use => use.state === state).map(({ id, word }) => ({ id, state, word }))]);
}
/** The column a card is in: its word's when the word has one, else its state's (the word is then a chip on the card). */
export const placeOf = (columns: readonly Column[], item: KanbanRequirement) => columns.some(column => column.id === columnOfItem(item)) ? columnOfItem(item) : item.state;
/**
 * How strongly a card wears its state (the prototype's „Barvy“, to compare): Jemná a light tint, Sytá a strong tint with done and
 * blocked filled, Plná every state filled, S leskem filled with a sheen, Barevná filled with a gradient and a glow.
 */
export type Palette = "jemna" | "syta" | "plna" | "lesk" | "barevna";
export const palettes: { value: Palette; label: string }[] = [
  { value: "jemna", label: "Jemná" }, { value: "syta", label: "Sytá" }, { value: "plna", label: "Plná" }, { value: "lesk", label: "S leskem" }, { value: "barevna", label: "Barevná" },
];
const filled: RequirementState[] = ["waiting_for_input", "in_progress", "done", "blocked"];
/** The states a palette fills with their colour and white ink (the others are tinted). */
export const fills: Record<Palette, readonly RequirementState[]> = { jemna: ["blocked"], syta: ["done", "blocked"], plna: filled, lesk: filled, barevna: filled };
/** „1 karta“, „3 karty“, „12 karet“. */
export const cardsWord = (count: number) => plural(count, { one: "# karta", few: "# karty", other: "# karet" });
/** A state's word as a name („Rozpracováno“): its first letter capital. */
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const sections = ["Portál pacienta", "Strukturované dotazníky", "Informované souhlasy"] as const;

const extra = (key: string, title: string, section: string, state: RequirementState, direction: KanbanRequirement["direction"], party: string,
  more: Partial<KanbanRequirement> = {}): KanbanRequirement => ({ key, title, section, state, direction, party, partyContactId: "", requires: [], ...(notes[key] ? { notes: notes[key] } : {}), ...more });

const deadlines: Record<string, string> = { "portal.ssl": "2026-12-04", "portal.install": "2026-12-11", "dotazniky.konektor": "2026-11-27", souhlasy: "2027-01-15" };
/** Words of „Vlastní…“: „k ověření“ twice (below), three more once each; the fourth word in use stays a chip. */
const words: Record<string, string> = { "dotazniky.sablony": "eskalováno", "dotazniky.konektor": "u dodavatele" };
/** The texts under the headings (what the card's preview shows). */
const notes: Record<string, readonly string[]> = {
  "portal.ssl": ["Certifikát pro portal.example.test a www.portal.example.test vystaví IT nemocnice z interní certifikační autority.", "Po dodání ho nahrajeme do reverzní proxy a ověříme celý řetězec."],
  "portal.install": ["Instalace na připravený server přes RDP, potom kontrola přihlášení a odeslání testovací zprávy."],
  "dotazniky.konektor": ["Dodavatel NIS pošle specifikaci rozhraní; bez ní nejde namapovat pole dotazníků do záznamu pacienta."],
  "portal.sso": ["Skupina „Portal-Users“ v AD nemocnice, LDAPS na dc01.example.test."],
  "dotazniky.pilot": ["Dva týdny na interně: tři lékaři a staniční sestra. Sbíráme připomínky k pořadí otázek."],
  "dotazniky.skoleni": ["Hodinové školení po směnách, materiály jsou v příloze stránky."],
  "souhlasy.texty": ["Právní oddělení dodá konečné znění dvanácti souhlasů."],
  "souhlasy.sablona": ["Šablona v NIS podle textů od právního oddělení; čeká na kontrolu tiskového výstupu."],
};

/** Seventeen requirements in three sections, the 5.3 prototype's eight among them (example.test), in the document's order. */
export function sampleBoard(): KanbanRequirement[] {
  const all: KanbanRequirement[] = [
    ...sampleRequirements().map(item => ({ ...item, deadline: deadlines[item.key], ...(words[item.key] ? { stateLabel: words[item.key] } : {}), ...(notes[item.key] ? { notes: notes[item.key] } : {}) })),
    extra("portal.dns", "DNS záznamy pro portál", "Portál pacienta", "done", "inbound", "IT nemocnice", { stateLabel: "předáno" }),
    extra("portal.sso", "Přihlášení přes AD nemocnice", "Portál pacienta", "waiting_for_input", "inbound", "IT nemocnice", { deadline: "2026-12-02" }),
    extra("dotazniky.skoleni", "Školení sester pro dotazníky", "Strukturované dotazníky", "planned", "outbound", "Staniční sestry", { deadline: "2027-01-20" }),
    extra("dotazniky.test", "Testovací provoz dotazníků", "Strukturované dotazníky", "in_progress", "internal", "Tým nasazení", { requires: ["dotazniky.konektor"] }),
    extra("souhlasy.texty", "Texty souhlasů od právního oddělení", "Informované souhlasy", "waiting_for_input", "inbound", "Právní oddělení"),
    extra("souhlasy.podpis", "Elektronický podpis souhlasů", "Informované souhlasy", "planned", "internal", "Tým nasazení", { requires: ["souhlasy.texty"] }),
    extra("dotazniky.pilot", "Pilotní provoz na interně", "Strukturované dotazníky", "in_progress", "internal", "Tým nasazení", { stateLabel: "k ověření" }),
    extra("souhlasy.sablona", "Šablona souhlasu v NIS", "Informované souhlasy", "in_progress", "inbound", "Právní oddělení", { stateLabel: "k ověření" }),
    extra("souhlasy.archiv", "Archivace v NIS", "Informované souhlasy", "not_applicable", "inbound", "Dodavatel NIS"),
  ];
  return sections.flatMap(section => all.filter(item => item.section === section));
}

export type Grouping = "" | "section" | "party";
/** A swimlane: its value (a section or a party as written, "" for none named) and its requirements in the document's order. */
export interface Lane { readonly value: string; readonly label: string; readonly items: KanbanRequirement[] }

/** The board's lanes: one unnamed lane without grouping, else the sections in the document's order or the parties by first mention. */
export function lanesOf(items: readonly KanbanRequirement[], grouping: Grouping): Lane[] {
  if (!grouping) return [{ value: "", label: "", items: [...items] }];
  const values = [...new Set(items.map(item => grouping === "section" ? item.section : item.party.trim()))];
  return values.map(value => ({ value, label: value || "Bez určení", items: items.filter(item => (grouping === "section" ? item.section : item.party.trim()) === value) }));
}

/** Progress as the summary counts it: done of all that apply („netýká se“ counts neither way). */
export function progressOf(items: readonly KanbanRequirement[]) {
  const counted = items.filter(item => item.state !== "not_applicable"), done = counted.filter(item => item.state === "done").length;
  const counts = Object.fromEntries(columnStates.map(state => [state, counted.filter(item => item.state === state).length])) as Record<typeof columnStates[number], number>;
  return { done, all: counted.length, percent: counted.length ? Math.round(done / counted.length * 100) : 0, counts };
}

/**
 * A card dropped into another column: the requirement's state changes, nothing else (the document's order stays; a requirement is a
 * heading of the page). Into „blokováno“ it keeps the state it had for „Odblokovat“; out of it the blocker goes. A column of a word
 * writes the word with its state; a state's own column clears the word (as the state menu does).
 */
export function moveTo(items: readonly KanbanRequirement[], key: string, state: RequirementState, word = ""): KanbanRequirement[] {
  return items.map(item => {
    if (item.key !== key || (item.state === state && (item.stateLabel ?? "") === word)) return item;
    const { stateLabel: _label, ...unlabelled } = item;
    const labelled = word ? { ...unlabelled, stateLabel: word } : unlabelled;
    if (state === item.state) return labelled;
    if (state === "blocked") return { ...labelled, state, previousState: item.state };
    const { blocker: _blocker, previousState: _previous, ...rest } = labelled;
    return { ...rest, state };
  });
}

/** Takes one requirement back to how `before` had it (Esc after a move that asks, „Zpět“ of a move); others' changes since stay. */
export function restore(items: readonly KanbanRequirement[], before: readonly KanbanRequirement[], key: string): KanbanRequirement[] {
  const was = before.find(item => item.key === key);
  return items.map(item => item.key === key && was ? was : item);
}

/**
 * Who changed a requirement, as the collaboration layer names them: a person, or an agent writing for a person („ai:<person>“, shown
 * as „<person> · AI (<source>)“, LivePageWrites), with the channel and the client (its API token) the page history and ChannelBadge show.
 */
export interface Author { readonly id: string; readonly name: string; readonly agent: boolean; readonly channel?: "mcp" | "assistant"; readonly client?: string }
export const sceneAgent: Author = { id: "ai:00000004", name: "Tomáš Svoboda · AI (MCP: Claude)", agent: true, channel: "mcp", client: "Claude" };
export const scenePerson: Author = { id: "00000002", name: "Jana Nováková", agent: false };
export interface Move { readonly key: string; readonly state: RequirementState }
/** The scene „AI přesouvá požadavky“: one bulk call (projector_update_requirements) marks two done and starts three. */
export const agentMoves: readonly Move[] = [
  { key: "portal.ssl", state: "done" }, { key: "dotazniky.test", state: "done" },
  { key: "portal.install", state: "in_progress" }, { key: "dotazniky.skoleni", state: "in_progress" }, { key: "souhlasy.podpis", state: "in_progress" },
];
/** A larger call (the second scene): ten cards, more than eight, so every column gets its group at once. */
export const bigAgentMoves: readonly Move[] = [
  ...["portal.ssl", "dotazniky.test", "dotazniky.pilot", "souhlasy.sablona"].map(key => ({ key, state: "done" as const })),
  ...["portal.install", "portal.sso", "dotazniky", "dotazniky.skoleni", "souhlasy", "souhlasy.podpis"].map(key => ({ key, state: "in_progress" as const })),
];
/** Up to eight cards the stack deals one by one; from nine on, each column it deals to gets its group at once. */
export const DEAL_ONE_BY_ONE = 8;
/** …while a person moves one herself, in her own update. */
export const personMove: Move = { key: "souhlasy.texty", state: "done" };
export const applyMoves = (items: readonly KanbanRequirement[], moves: readonly Move[]) => moves.reduce((next, move) => moveTo(next, move.key, move.state), [...items]);

/**
 * Quick add at a column's foot: a new heading with that state at the end of its section (the lane's section, else the document's last),
 * the lane's party when grouped by party. Its key is the title's slug, made unique.
 */
export function addTo(items: readonly KanbanRequirement[], title: string, state: RequirementState, grouping: Grouping, lane: string): KanbanRequirement[] {
  const text = title.trim();
  if (!text) return [...items];
  const section = grouping === "section" ? lane : items.at(-1)?.section ?? sections[0];
  const key = uniqueKey(text, new Set(items.map(item => item.key))) || `novy-${items.length + 1}`;
  const made = extra(key, text, section, state, "internal", grouping === "party" ? lane : "", { created: true });
  const last = items.map(item => item.section).lastIndexOf(section);
  return last < 0 ? [...items, made] : [...items.slice(0, last + 1), made, ...items.slice(last + 1)];
}
