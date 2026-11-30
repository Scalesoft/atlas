// Prototype 5.3 (dependencies and blockers): local sample data and the rules the prototype's rows follow. Development only, no backend.
import { foldText as fold } from "../../../../lib/foldText";
import { historyStamp, historyText } from "../../../../projector/requirementHistory";
import { dependencyCycle, satisfied, uniqueKey } from "../../../../projector/requirementModel";
import type { PartyRow, PartySuggest } from "../../../../projector/partySuggestions";
import type { RequirementDirection, RequirementState } from "../../../../projector/requirementTypes";

/**
 * Who blocks a requirement, as variant A's line reads it. Stored as today (R3): the history line „25. 11. 2026 — Blokováno: kdo — co“
 * (blockerRecord, readBlocker); the contact is the mention on the name.
 */
export interface Blocker { readonly reason: string; readonly who: string; readonly whoContactId: string; readonly since: string }

/** The history line the blocker is (R3): the date is „od“, before the first „ — “ who, after it why; without a who only the reason. */
export function blockerRecord(blocker: Blocker): string {
  const body = blocker.who ? `${blocker.who} — ${blocker.reason}`.trimEnd() : blocker.reason;
  return historyText(body ? `Blokováno: ${body}` : "Blokováno", { date: blocker.since });
}

/** A history line „<date> — Blokováno: …“ read back; null for any other line. A record without a dash is only the reason. */
export function readBlocker(record: string, whoContactId = ""): Blocker | null {
  const stamp = historyStamp(record), rest = stamp ? record.slice(stamp.textStart).trim() : "";
  if (!stamp || !/^Blokováno\b/.test(rest)) return null;
  const body = rest.replace(/^Blokováno:?\s*/, ""), dash = body.search(/\s—(\s|$)/);
  const who = dash < 0 ? "" : body.slice(0, dash).trim();
  return { who, whoContactId: who ? whoContactId : "", reason: (dash < 0 ? body : body.slice(dash + 2)).trim(), since: stamp.date };
}

export interface ProtoRequirement {
  readonly key: string;
  readonly title: string;
  readonly section: string;
  readonly state: RequirementState;
  readonly direction: RequirementDirection;
  readonly party: string;
  readonly partyContactId: string;
  /** Keys it depends on (today's „Závislosti:“ line). */
  readonly requires: readonly string[];
  readonly blocker?: Blocker;
  /** The state before „blokováno“, for „Odblokovat“. */
  readonly previousState?: RequirementState;
  /** Variant B of the blocker: the requirement is an obstacle of another one. */
  readonly obstacle?: boolean;
  /** Made from a typed name in a dependency line: a new requirement to fill in. */
  readonly created?: boolean;
  readonly notes?: readonly string[];
}

export type Direction = "requires" | "blocks";

const r = (key: string, title: string, section: string, state: RequirementState, direction: RequirementDirection, party: string, requires: string[] = [],
  extra: Partial<ProtoRequirement> = {}): ProtoRequirement => ({ key, title, section, state, direction, party, partyContactId: "", requires, ...extra });

/** An anonymised deployment with the patterns of a real one (example.test): inputs of the hospital, our work, a supplier's blocker. */
export const sampleRequirements = (): ProtoRequirement[] => [
  r("portal.server", "Server pro portál", "Portál pacienta", "done", "inbound", "IT nemocnice", [], { notes: ["Virtuální server s Windows Server 2022, 8 vCPU, 16 GB RAM."] }),
  r("portal.rdp", "RDP přístup na server portálu", "Portál pacienta", "done", "inbound", "IT nemocnice", ["portal.server"]),
  r("portal.ssl", "SSL certifikát pro domény portálu", "Portál pacienta", "in_progress", "inbound", "IT nemocnice", ["portal.server"], { notes: ["Domény portal.example.test a objednavky.example.test."] }),
  r("portal.install", "Instalace portálu", "Portál pacienta", "planned", "internal", "Tým nasazení", ["portal.rdp", "portal.ssl"]),
  r("dotazniky.sablony", "Šablony požadavků a dotazníků", "Strukturované dotazníky", "blocked", "inbound", "nemocnice", [], {
    previousState: "planned",
    blocker: readBlocker("25. 11. 2026 — Blokováno: Petr Dvořák — Šablony nejsou schválené, schválení vyřizuje dodavatel NIS.", "c-dvorak")!,
  }),
  r("dotazniky.konektor", "Konektor pro import do NIS", "Strukturované dotazníky", "waiting_for_input", "inbound", "Dodavatel NIS"),
  r("dotazniky", "Strukturované dotazníky", "Strukturované dotazníky", "planned", "internal", "Tým nasazení", ["dotazniky.sablony", "dotazniky.konektor", "portal.install"],
    { notes: ["Kdo: Tým nasazení.", "Nastavení šablon a import vyplněných dotazníků do NIS."] }),
  r("souhlasy", "Informované souhlasy", "Informované souhlasy", "planned", "internal", "Tým nasazení", ["portal.install"]),
];

/** People and organisations of the directory (example.test), as the party field offers them. */
export const sampleContacts: readonly PartyRow[] = [
  { id: "c-dvorak", value: "Petr Dvořák", description: "Dodavatel NIS s.r.o. · petr.dvorak@example.test", contactId: "c-dvorak" },
  { id: "c-novakova", value: "Jana Nováková", description: "IT nemocnice · jana.novakova@example.test", contactId: "c-novakova" },
  { id: "c-svoboda", value: "Tomáš Svoboda", description: "Tým nasazení · tomas.svoboda@example.test", contactId: "c-svoboda" },
  { id: "c-nis", value: "Dodavatel NIS", description: "Organizace · info@example.test", contactId: "c-nis" },
  { id: "c-it", value: "IT nemocnice", description: "Organizace · it@example.test", contactId: "c-it" },
];

/** The party field's suggestions over the sample directory (PartyInput's seam). */
export const suggestContacts: PartySuggest = Object.assign(
  async (text: string) => sampleContacts.filter(row => fold(`${row.value} ${row.description}`).includes(fold(text.trim()))),
  { cached: (text: string) => sampleContacts.filter(row => fold(`${row.value} ${row.description}`).includes(fold(text.trim()))) },
);

export const byKey = (items: readonly ProtoRequirement[]) => new Map(items.map(item => [item.key, item]));

/** What blocks it („Blokuje“ seen from the other side): the requirements that depend on it. */
export const dependentsOf = (items: readonly ProtoRequirement[], key: string) => items.filter(item => item.requires.includes(key));

/** Its unfinished dependencies: what it waits for. */
export const awaitedOf = (items: readonly ProtoRequirement[], item: ProtoRequirement) => {
  const keyed = byKey(items);
  return satisfied(item.state) ? [] : item.requires.flatMap(key => keyed.get(key) ?? []).filter(other => !satisfied(other.state));
};

/** `from` depends on `to`, or `from` blocks `to` (then `to` depends on `from`): who gets the key in its line. */
const edge = (from: string, to: string, direction: Direction) => direction === "requires" ? { holder: from, target: to } : { holder: to, target: from };

/** The titles of the circle the link would close, or null: the picker refuses it and says why. */
export function linkCycle(items: readonly ProtoRequirement[], from: string, to: string, direction: Direction): string[] | null {
  const { holder, target } = edge(from, to, direction), keyed = byKey(items);
  const path = dependencyCycle(items.map(item => ({ title: item.title, attrs: { key: item.key, requires: item.requires.join(",") } })) as never, holder, target);
  return path && [holder, ...path].map(key => keyed.get(key)?.title ?? key);
}

export function link(items: readonly ProtoRequirement[], from: string, to: string, direction: Direction): ProtoRequirement[] {
  const { holder, target } = edge(from, to, direction);
  return items.map(item => item.key === holder && !item.requires.includes(target) ? { ...item, requires: [...item.requires, target] } : item);
}

/**
 * A typed name no requirement has (the tag-like freedom): a new planned requirement with that title at the end of the same section,
 * linked at once. Its key is the title's slug, made unique.
 */
export function linkNew(items: readonly ProtoRequirement[], from: string, title: string, direction: Direction): ProtoRequirement[] {
  const owner = items.find(item => item.key === from)!;
  const key = uniqueKey(title, new Set(items.map(item => item.key))) || `novy-${items.length + 1}`;
  const created = r(key, title.trim(), owner.section, "planned", "internal", "", [], { created: true });
  const last = items.map(item => item.section).lastIndexOf(owner.section);
  return link([...items.slice(0, last + 1), created, ...items.slice(last + 1)], from, key, direction);
}

export function unlink(items: readonly ProtoRequirement[], holder: string, target: string): ProtoRequirement[] {
  return items.map(item => item.key === holder ? { ...item, requires: item.requires.filter(key => key !== target) } : item);
}

/**
 * Variant A: blocked with who, why and since; the state before it is kept for „Odblokovat“. The blocker goes through its text record
 * (R3), so the line shows what the page reads back (a „ — “ typed into the name splits it there).
 */
export function block(items: readonly ProtoRequirement[], key: string, blocker: Blocker): ProtoRequirement[] {
  const stored = readBlocker(blockerRecord(blocker), blocker.whoContactId) ?? blocker;
  return items.map(item => item.key !== key ? item
    : { ...item, state: "blocked", blocker: stored, previousState: item.state === "blocked" ? item.previousState : item.state });
}

export function unblock(items: readonly ProtoRequirement[], key: string): ProtoRequirement[] {
  return items.map(item => {
    if (item.key !== key) return item;
    const { blocker: _blocker, previousState, ...rest } = item;
    return { ...rest, state: previousState ?? "planned" };
  });
}

/**
 * Variant B: the obstacle is a requirement of its own (its party is who resolves it), nested under the blocked one, which depends on it.
 * Checked off, the obstacle releases the requirement by the ordinary dependency rule.
 */
export function addObstacle(items: readonly ProtoRequirement[], key: string, title: string, who: string, whoContactId: string): ProtoRequirement[] {
  const taken = new Set(items.map(item => item.key));
  let obstacleKey = `${key}.prekazka`;
  for (let n = 2; taken.has(obstacleKey); n++) obstacleKey = `${key}.prekazka-${n}`;
  const at = items.findIndex(item => item.key === key), owner = items[at]!;
  const obstacle = r(obstacleKey, title, owner.section, "waiting_for_input", "inbound", who, [], { partyContactId: whoContactId, obstacle: true });
  const next = link(items, key, obstacleKey, "requires");
  return [...next.slice(0, at + 1), obstacle, ...next.slice(at + 1)];
}

/** Variant B's blocked state is derived: an unfinished obstacle among its dependencies. */
export const obstaclesOf = (items: readonly ProtoRequirement[], item: ProtoRequirement) => awaitedOf(items, item).filter(other => other.obstacle);

/** The summary's „Kdo blokuje“: blocked requirements grouped by who blocks them, most first; no one named („Bez určení“) last. */
export function blockersByWho(items: readonly ProtoRequirement[]): { who: string; items: ProtoRequirement[] }[] {
  const groups = new Map<string, ProtoRequirement[]>();
  for (const item of items) {
    const who = item.state === "blocked" ? item.blocker?.who ?? "" : obstaclesOf(items, item)[0]?.party;
    if (who === undefined) continue;
    groups.set(who, [...groups.get(who) ?? [], item]);
  }
  return [...groups].map(([who, list]) => ({ who, items: list })).sort((a, b) => (a.who ? 0 : 1) - (b.who ? 0 : 1) || b.items.length - a.items.length);
}
