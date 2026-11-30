// Prototyp 5.3 „Lidé a znalosti“ (docs/atlas-5.3-plan.md): local sample data and the non-AI „Kdo umí…“ logic, development only.
// Nothing here is fetched or stored; the real thing is GET /skills/people on the server (plan § 5). Test data on example.test.
import type { ContactData } from "../../../../contacts/contactData";
import type { ContactSkill } from "../../../../contacts/skillApi";

export const LEVELS = ["Základy", "Pracuje s tím", "Samostatně", "Do hloubky", "Učí ostatní"] as const;
export type CategoryId = "tech" | "domain" | "process" | "product" | "comm";
export const CATEGORIES: Record<CategoryId, string> = { tech: "Technologie", domain: "Obor a legislativa", process: "Procesy a řízení", product: "Produkty a systémy", comm: "Komunikace a jazyky" };

export interface Topic { id: string; name: string; aliases: string[]; category: CategoryId; parent?: string }
export interface Space { id: string; name: string; color: string; icon: string }
export interface Page { id: string; title: string; spaceId: string; tags: string[]; authors: string[]; mentions: string[]; changed: string }
/** One person's skill as the reader may see it: level (5.1 score), colleagues who confirmed it (anonymous ones by band), when it changed. */
export interface Skill { topicId: string; level: number; peers: number; signed?: string; note?: string; months: number }
export interface Person { id: string; contact: ContactData; account: boolean; skills: Skill[] }

const t = (id: string, name: string, category: CategoryId, aliases: string[] = [], parent?: string): Topic => ({ id, name, aliases, category, parent });
export const TOPICS: Topic[] = [
  t("consent", "Informované souhlasy", "domain", ["souhlasy pacientů", "informovaný souhlas"], "docs"),
  t("docs", "Zdravotnická dokumentace", "domain", ["zdravotní dokumentace"]),
  t("erecept", "eRecept", "domain", ["e-recept"]),
  t("gdpr", "GDPR", "domain", ["ochrana osobních údajů"]),
  t("drg", "DRG úhrady", "domain", ["cz-drg"]),
  t("csharp", "C#", "tech", ["c sharp", "csharp"], "dotnet"),
  t("dotnet", ".NET", "tech", ["dotnet"]),
  t("pg", "PostgreSQL", "tech", ["postgres"]),
  t("fhir", "HL7 FHIR", "tech", ["fhir", "hl7"]),
  t("k8s", "Kubernetes", "tech", ["k8s"]),
  t("vue", "Vue", "tech", ["vue.js"]),
  t("pm", "Řízení projektů", "process", ["projektové řízení"]),
  t("analysis", "Analýza požadavků", "process", ["analýza"]),
  t("testing", "Testování", "process", ["qa", "testy"]),
  t("orion", "NIS Orion", "product", ["orion nis"]),
  t("module", "Modul Souhlasy", "product", [], "orion"),
  t("training", "Školení uživatelů", "comm", ["školení"]),
  t("german", "Němčina", "comm", ["deutsch"]),
];
export const topic = (id: string) => TOPICS.find(x => x.id === id)!;

export const SPACES: Space[] = [
  { id: "orion", name: "Orion – implementace", color: "blue", icon: "book-open" },
  { id: "dev", name: "Vývoj", color: "green", icon: "code" },
  { id: "ops", name: "Provoz", color: "amber", icon: "server" },
];
export const space = (id: string) => SPACES.find(x => x.id === id)!;

const c = (name: string, title: string, organization: string, phone?: string): ContactData => ({
  name, title, organization,
  emails: [`${name.replace(/^(MUDr\.|Ing\.|JUDr\.)\s*/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, ".")}@example.test`],
  ...(phone ? { phones: [phone] } : {}),
});
const s = (topicId: string, level: number, peers: number, months: number, extra: Partial<Skill> = {}): Skill => ({ topicId, level, peers, months, ...extra });
export const PEOPLE: Person[] = [
  { id: "kolar", account: false, contact: c("Tomáš Kolář", "konzultant", "Kolář Consulting", "+420 601 000 101"), skills: [s("consent", 5, 5, 2, { note: "konfiguračně, Orion", signed: "Eva Procházková" }), s("docs", 5, 3, 6), s("training", 4, 3, 9), s("orion", 4, 3, 4), s("analysis", 4, 0, 14)] },
  { id: "kralova", account: false, contact: c("MUDr. Hana Králová", "garantka zdravotní dokumentace", "Nemocnice Orion", "+420 601 000 102"), skills: [s("consent", 5, 3, 11, { note: "právní garance obsahu" }), s("docs", 5, 3, 11), s("gdpr", 4, 0, 20)] },
  { id: "horak", account: true, contact: c("Pavel Horák", "vývojář", "Medisoft a.s.", "+420 601 000 103"), skills: [s("module", 5, 5, 1, { note: "hlavní vývojář" }), s("consent", 4, 5, 3, { note: "vývoj modulu 2025", signed: "Martin Šimek" }), s("csharp", 5, 5, 8), s("pg", 4, 3, 22), s("fhir", 3, 3, 10)] },
  { id: "mala", account: true, contact: c("Petra Malá", "školitelka", "Medisoft a.s."), skills: [s("training", 5, 5, 3), s("consent", 4, 3, 5, { note: "školení sester" }), s("erecept", 4, 3, 7), s("orion", 4, 3, 5)] },
  { id: "novak", account: true, contact: c("Filip Novák", "produktový vlastník", "Medisoft a.s."), skills: [s("module", 5, 3, 2), s("consent", 4, 0, 2, { note: "produktové vlastnictví" }), s("analysis", 4, 3, 6), s("pm", 3, 3, 12)] },
  { id: "benesova", account: true, contact: c("Lucie Benešová", "analytička", "Medisoft a.s."), skills: [s("analysis", 5, 5, 4), s("consent", 3, 5, 9, { note: "sběr požadavků" }), s("docs", 4, 3, 9), s("german", 4, 0, 30)] },
  { id: "vesela", account: true, contact: c("Klára Veselá", "testerka", "Medisoft a.s."), skills: [s("testing", 5, 5, 2), s("consent", 3, 3, 6, { note: "akceptační testy" }), s("erecept", 3, 0, 15)] },
  { id: "simek", account: true, contact: c("Martin Šimek", "architekt", "Medisoft a.s."), skills: [s("csharp", 5, 5, 3), s("dotnet", 5, 5, 3), s("pg", 5, 5, 3, { note: "výkon a indexy" }), s("fhir", 4, 3, 8), s("k8s", 3, 0, 20)] },
  { id: "novotny", account: true, contact: c("Jiří Novotný", "DevOps", "Medisoft a.s."), skills: [s("k8s", 5, 5, 1), s("pg", 3, 3, 12)] },
  { id: "kucera", account: true, contact: c("David Kučera", "vývojář", "Medisoft a.s."), skills: [s("erecept", 4, 3, 2, { note: "integrace SÚKL" }), s("fhir", 3, 3, 5), s("csharp", 4, 3, 5)] },
  { id: "cerny", account: true, contact: c("Ondřej Černý", "vývojář", "Medisoft a.s."), skills: [s("vue", 5, 5, 1), s("csharp", 3, 0, 9)] },
  { id: "markova", account: true, contact: c("Tereza Marková", "analytička", "Medisoft a.s."), skills: [s("drg", 5, 3, 4), s("analysis", 4, 3, 4)] },
  { id: "prochazkova", account: true, contact: c("Eva Procházková", "projektová manažerka", "Medisoft a.s."), skills: [s("pm", 5, 5, 2), s("consent", 2, 0, 18)] },
  { id: "stastna", account: false, contact: c("JUDr. Alena Šťastná", "advokátka", "AK Šťastná"), skills: [s("gdpr", 5, 3, 7), s("consent", 4, 0, 26, { note: "právní stránka" })] },
];
export const person = (id: string) => PEOPLE.find(x => x.id === id)!;
/** The signed-in reader of the prototype. */
export const ME = { name: "Jana Dvořáková", id: "jana" };

export const PAGES: Page[] = [
  { id: "p-consent-config", title: "Informované souhlasy – konfigurace", spaceId: "orion", tags: ["consent", "orion"], authors: ["kolar", "horak"], mentions: ["kralova"], changed: "před 2 týdny" },
  { id: "p-consent-training", title: "Školení sester: souhlasy", spaceId: "orion", tags: ["consent", "training"], authors: ["mala"], mentions: ["kolar"], changed: "před měsícem" },
  { id: "p-docs", title: "Zdravotnická dokumentace v Orionu", spaceId: "orion", tags: ["docs"], authors: ["benesova", "kolar"], mentions: ["kralova"], changed: "před 3 měsíci" },
  { id: "p-erecept", title: "eRecept – integrace SÚKL", spaceId: "orion", tags: ["erecept", "fhir"], authors: ["kucera"], mentions: [], changed: "před 2 měsíci" },
  { id: "p-module", title: "Modul Souhlasy – architektura", spaceId: "dev", tags: ["module", "consent", "csharp"], authors: ["horak", "simek"], mentions: ["novak"], changed: "před týdnem" },
  { id: "p-acceptance", title: "Akceptační testy souhlasů", spaceId: "dev", tags: ["consent", "testing"], authors: ["vesela"], mentions: ["horak"], changed: "před 6 měsíci" },
  { id: "p-pg", title: "PostgreSQL – indexy a výkon", spaceId: "dev", tags: ["pg"], authors: ["simek"], mentions: [], changed: "před měsícem" },
  { id: "p-k8s", title: "Nasazení do Kubernetes", spaceId: "ops", tags: ["k8s"], authors: ["novotny"], mentions: ["simek"], changed: "před 3 týdny" },
];
export const pagesOf = (spaceId: string) => PAGES.filter(p => p.spaceId === spaceId);
export const page = (id: string) => PAGES.find(p => p.id === id)!;

/* ---------- Kdo umí… bez AI: what the sentence names (plan § 3.2) ---------- */
export const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (text: string) => fold(text).split(/[^a-z0-9#+.]+/).map(w => w.replace(/\.+$/, "")).filter(Boolean);
/** Czech endings change: a word matches by its stem (all but the last three letters, at least four). */
const stem = (w: string) => (w.length <= 4 ? w : w.slice(0, Math.max(4, w.length - 3)));
const EXPERT = new Set(["expert", "experta", "odbornik", "odbornika", "specialista", "zkuseny", "senior"]);
export interface Understood { topics: Topic[]; minLevel: number; organization?: string }
export function understand(query: string): Understood {
  const qs = words(query), key = fold(query).replace(/[^a-z0-9#+]+/g, "");
  const topics = TOPICS.filter(x => [x.name, ...x.aliases].some(name => {
    const ws = words(name), whole = fold(name).replace(/[^a-z0-9#+]+/g, "");
    return ws.every(w => qs.some(q => q === w || (w.length > 3 && q.startsWith(stem(w))))) || (/[#+.]/.test(name) && whole.length >= 2 && key.includes(whole));
  }));
  const organization = PEOPLE.map(p => p.contact.organization!).find(o => words(o).some(w => w.length >= 5 && qs.some(q => q.startsWith(stem(w)))));
  return { topics, minLevel: qs.some(q => EXPERT.has(q)) ? 4 : 1, organization };
}

/* ---------- Pořadí: úroveň × potvrzení × čerstvost (plan § 4.1) ---------- */
export const confirmers = (x: Skill) => (x.peers >= 5 ? 5 : x.peers >= 3 ? 3 : 0) + (x.signed ? 1 : 0);
export const score = (x: Skill) => x.level * (1 + 0.25 * Math.log2(1 + confirmers(x))) * (0.5 + 0.5 * Math.exp(-x.months / 24));
export const ago = (months: number) => (months < 1 ? "tento měsíc" : months < 12 ? `před ${months} ${months === 1 ? "měsícem" : "měsíci"}` : `před ${Math.floor(months / 12)} ${months < 24 ? "rokem" : "lety"}`);

export interface Candidate { person: Person; topic: Topic; skill?: Skill; via?: Topic; pages: Page[]; spaces: Space[]; score: number; inContext: boolean }
/** People for a topic (with its narrower topics, „přes …“), best first; someone who only wrote about it comes last as „pracoval/a na tom“. */
export function candidates(topicId: string, options: { minLevel?: number; organization?: string; spaceId?: string } = {}): Candidate[] {
  const main = topic(topicId);
  const family = [main, ...TOPICS.filter(x => x.parent === main.id)];
  return PEOPLE.flatMap((p): Candidate[] => {
    const own = family.map(x => p.skills.find(k => k.topicId === x.id)).filter((k): k is Skill => !!k).sort((a, b) => score(b) - score(a))[0];
    const pages = PAGES.filter(pg => pg.tags.some(tag => family.some(f => f.id === tag)) && (pg.authors.includes(p.id) || pg.mentions.includes(p.id)) && (!options.spaceId || pg.spaceId === options.spaceId));
    if (own && own.level < (options.minLevel ?? 1)) return [];
    if (!own && !pages.length) return [];
    const via = own && own.topicId !== main.id ? topic(own.topicId) : undefined;
    const inContext = !!options.organization && p.contact.organization === options.organization;
    return [{ person: p, topic: main, skill: own, via, pages, spaces: [...new Set(pages.map(pg => pg.spaceId))].map(space), score: (own ? score(own) * (via ? 0.8 : 1) : 1) + pages.length * 0.1, inContext }];
  }).sort((a, b) => Number(b.inContext) - Number(a.inContext) || b.score - a.score);
}

/** Where a person works: the spaces of the pages they wrote or are mentioned on, most pages first. */
export function workplaces(personId: string) {
  const mine = PAGES.filter(pg => pg.authors.includes(personId) || pg.mentions.includes(personId));
  return SPACES.map(sp => ({ space: sp, pages: mine.filter(pg => pg.spaceId === sp.id) })).filter(x => x.pages.length).sort((a, b) => b.pages.length - a.pages.length);
}

/** The person's skills in the shape SkillBars draws (grouped by category instead of „je součástí“, plan § 3.6). */
export function contactSkills(p: Person): ContactSkill[] {
  return [...p.skills].sort((a, b) => score(b) - score(a)).map(k => ({
    tagId: k.topicId, name: topic(k.topicId).name, score: k.level, self: p.account ? k.level : null, selfNote: k.note ?? null, peers: confirmers(k), fewPeers: false,
    peersAtLeast: k.peers >= 3, raters: k.signed ? [{ name: k.signed, level: k.level, visibility: "signed" as const }] : [], evidence: 0, group: CATEGORIES[topic(k.topicId).category],
  }));
}

/** „Proč on/ona“ in one line: level, confirmations, note, age; the pages and spaces come as links beside it. */
export function why(x: Candidate) {
  const k = x.skill;
  if (!k) return `pracoval/a na tom · ${x.pages.length} ${x.pages.length === 1 ? "stránka" : x.pages.length < 5 ? "stránky" : "stránek"}`;
  const n = confirmers(k);
  return [n ? `potvrdilo ${k.peers >= 3 ? "nejméně " : ""}${n} ${n === 1 ? "kolega" : n < 5 ? "kolegové" : "kolegů"}` : "zatím nikdo nepotvrdil", k.signed && `doporučuje ${k.signed}`, k.note && `„${k.note}“`, `aktualizováno ${ago(k.months)}`].filter(Boolean).join(" · ");
}
