// Prototyp 5.3 „Lidé a znalosti“ (docs/atlas-5.3-plan.md): local sample data and the non-AI „Kdo umí…“ logic, development only.
// Nothing here is fetched or stored; the real thing is GET /skills/people on the server (plan § 5). Test data on example.test.
import type { ContactData } from "../../../../contacts/contactData";
import type { ContactSkill } from "../../../../contacts/skillApi";
import { locale, plural } from "../../../../i18n";
import { foldText } from "../../../../lib/foldText";

/** Plain, neutral steps of one scale: no label names a role or judges the person (owner, round 4). */
export const LEVELS = ["Základy", "Prakticky", "Samostatně", "Pokročile", "Expert"] as const;
export const LEVEL_HINTS = ["zná základy", "používá v praxi", "zvládá běžnou práci samostatně", "řeší i složité případy", "hluboká a široká znalost"] as const;
/** The one label of the level dots (`title` and `aria-label` alike): „Úroveň 4 z 5: Pokročile (řeší i složité případy)“. */
export const levelLabel = (level: number) => `Úroveň ${level} z 5: ${LEVELS[level - 1]} (${LEVEL_HINTS[level - 1]})`;
/** A similarity as the plan writes it, two decimals in the reader's locale („0,90“); formatNumber would drop the trailing zero. */
const similarities = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const similarityText = (value: number) => similarities.format(value);
/** „3 osoby“, „5 osob“. */
export const peopleCount = (count: number) => plural(count, { one: "# osoba", few: "# osoby", other: "# osob" });
export type CategoryId = "tech" | "domain" | "process" | "product" | "comm";
export const CATEGORIES: Record<CategoryId, string> = { tech: "Technologie", domain: "Obor a legislativa", process: "Procesy a řízení", product: "Produkty a systémy", comm: "Komunikace a jazyky" };

export interface Topic { id: string; name: string; aliases: string[]; category: CategoryId; parent?: string }
export interface Space { id: string; name: string; color: string; icon: string }
export interface Page { id: string; title: string; spaceId: string; tags: string[]; authors: string[]; mentions: string[]; changed: string }
/** One person's skill as the reader may see it: level (5.1 score), colleagues who confirmed it (anonymous ones by band), when it changed.
 *  `context`: the product or system the knowledge is in (a topic of „Produkty a systémy“): „Informované souhlasy v Portálu pacienta“
 *  is its own skill with its own level; the same person may know the topic elsewhere at another level (plan § 2.4). */
export interface Skill { topicId: string; level: number; peers: number; signed?: string; note?: string; months: number; context?: string }
export interface Person { id: string; contact: ContactData; account: boolean; skills: Skill[] }

const t = (id: string, name: string, category: CategoryId, aliases: string[] = [], parent?: string): Topic => ({ id, name, aliases, category, parent });
export const TOPICS: Topic[] = [
  t("consent", "Informované souhlasy", "domain", ["souhlasy pacientů", "informovaný souhlas"], "docs"),
  t("docs", "Zdravotnická dokumentace", "domain", ["zdravotní dokumentace"]),
  t("erecept", "eRecept", "domain", ["e-recept"]),
  t("gdpr", "GDPR", "domain", ["ochrana osobních údajů"]),
  t("drg", "DRG úhrady", "domain", ["cz-drg"]),
  // No hand-made alias „csharp“: the folded key reads „sharp“ as „#“, so Csharp, C sharp and C# are one topic (plan § 3a.3).
  t("csharp", "C#", "tech", [], "dotnet"),
  t("dotnet", ".NET", "tech", ["dotnet"]),
  t("aspnet", "ASP.NET Core", "tech", [], "dotnet"),
  t("pg", "PostgreSQL", "tech", ["postgres"]),
  t("fhir", "HL7 FHIR", "tech", ["fhir", "hl7"]),
  t("k8s", "Kubernetes", "tech", ["k8s"]),
  t("vue", "Vue", "tech", ["vue.js"]),
  t("pm", "Řízení projektů", "process", ["projektové řízení"]),
  t("analysis", "Analýza požadavků", "process", ["analýza"]),
  t("testing", "Testování", "process", ["qa", "testy"]),
  t("orion", "NIS Orion", "product", ["orion nis"]),
  t("module", "Modul Souhlasy", "product", [], "orion"),
  // Two products that share most of their topics (plan § 2.4): their embeddings are close, so one finds the other's people next.
  t("portal-pac", "Portál pacienta", "product", ["pacientský portál"]),
  t("portal-ord", "Portál ordinace", "product", ["portál lékaře"]),
  t("training", "Školení uživatelů", "comm", ["školení"]),
  t("german", "Němčina", "comm", ["deutsch"]),
  // Written differently by different people; no hand-made relation to „Informované souhlasy“ — only the embeddings link them.
  t("gdpr-consent", "GDPR souhlasy", "domain", []),
  t("consent-mgmt", "Consent management", "domain", ["správa souhlasů"]),
  t("ethics", "Etická komise", "domain", []),
];

/**
 * Cosine similarity of the topic embeddings (plan § 3a), mocked: the installation embeds each topic once (name, aliases, the titles
 * of pages tagged with it) and keeps the nearest neighbours. Symmetric; only pairs above 0.70 are kept.
 */
const NEIGHBOURS: [string, string, number][] = [
  ["consent", "consent-mgmt", 0.91], ["consent", "gdpr-consent", 0.88], ["consent", "module", 0.84], ["consent", "ethics", 0.81], ["consent", "docs", 0.78], ["consent", "gdpr", 0.74],
  ["gdpr-consent", "gdpr", 0.89], ["gdpr-consent", "consent-mgmt", 0.86],
  ["csharp", "dotnet", 0.9], ["csharp", "aspnet", 0.86], ["dotnet", "aspnet", 0.92], ["csharp", "vue", 0.71],
  ["fhir", "erecept", 0.83], ["portal-pac", "portal-ord", 0.88], ["portal-pac", "module", 0.72], ["k8s", "pg", 0.72], ["analysis", "testing", 0.74], ["pm", "analysis", 0.76],
];
export function similarity(a: string, b: string) {
  if (a === b) return 1;
  return NEIGHBOURS.find(([x, y]) => (x === a && y === b) || (x === b && y === a))?.[2] ?? 0;
}
/** At or above: „příbuzné“ — the topic's people are found too, ranked after the exact ones. Below, down to MAYBE: only „Možná také“. */
export const RELATED = 0.8, MAYBE = 0.7;
export function neighbours(topicId: string, from = RELATED) {
  return TOPICS.filter(x => x.id !== topicId).map(x => ({ topic: x, similarity: similarity(topicId, x.id) })).filter(x => x.similarity >= from).sort((a, b) => b.similarity - a.similarity);
}
export const topic = (id: string) => TOPICS.find(x => x.id === id)!;

export const SPACES: Space[] = [
  { id: "orion", name: "Orion – implementace", color: "blue", icon: "book-open" },
  { id: "dev", name: "Vývoj", color: "green", icon: "code" },
  { id: "ops", name: "Provoz", color: "amber", icon: "server" },
];
export const space = (id: string) => SPACES.find(x => x.id === id)!;

const c = (name: string, title: string, organization: string, phone?: string): ContactData => ({
  name, title, organization,
  emails: [`${foldText(name.replace(/^(MUDr\.|Ing\.|JUDr\.)\s*/, "")).replace(/\s+/g, ".")}@example.test`],
  ...(phone ? { phones: [phone] } : {}),
});
const s = (topicId: string, level: number, peers: number, months: number, extra: Partial<Skill> = {}): Skill => ({ topicId, level, peers, months, ...extra });
export const PEOPLE: Person[] = [
  { id: "kolar", account: false, contact: c("Tomáš Kolář", "konzultant", "Kolář Consulting", "+420 601 000 101"), skills: [s("consent", 5, 5, 2, { note: "konfiguračně, Orion", signed: "Eva Procházková" }), s("docs", 5, 3, 6), s("training", 4, 3, 9), s("orion", 4, 3, 4), s("analysis", 4, 0, 14), s("portal-ord", 4, 3, 3), s("consent", 5, 3, 3, { context: "portal-ord" })] },
  { id: "kralova", account: false, contact: c("MUDr. Hana Králová", "garantka zdravotní dokumentace", "Nemocnice Orion", "+420 601 000 102"), skills: [s("consent", 5, 3, 11, { note: "právní garance obsahu" }), s("docs", 5, 3, 11), s("gdpr", 4, 0, 20)] },
  { id: "horak", account: true, contact: c("Pavel Horák", "vývojář", "Medisoft a.s.", "+420 601 000 103"), skills: [s("module", 5, 5, 1, { note: "hlavní vývojář" }), s("consent", 4, 5, 3, { note: "vývoj modulu 2025", signed: "Martin Šimek" }), s("csharp", 5, 5, 8), s("pg", 4, 3, 22), s("fhir", 3, 3, 10), s("consent", 3, 0, 6, { context: "portal-ord" })] },
  { id: "mala", account: true, contact: c("Petra Malá", "školitelka", "Medisoft a.s."), skills: [s("training", 5, 5, 3), s("consent", 4, 3, 5, { note: "školení sester" }), s("erecept", 4, 3, 7), s("orion", 4, 3, 5), s("portal-pac", 4, 3, 2), s("consent", 5, 3, 2, { context: "portal-pac", note: "nastavení šablon" })] },
  { id: "novak", account: true, contact: c("Filip Novák", "produktový vlastník", "Medisoft a.s."), skills: [s("module", 5, 3, 2), s("consent", 4, 0, 2, { note: "produktové vlastnictví" }), s("analysis", 4, 3, 6), s("pm", 3, 3, 12)] },
  { id: "benesova", account: true, contact: c("Lucie Benešová", "analytička", "Medisoft a.s."), skills: [s("analysis", 5, 5, 4), s("consent", 3, 5, 9, { note: "sběr požadavků" }), s("docs", 4, 3, 9), s("german", 4, 0, 30)] },
  { id: "vesela", account: true, contact: c("Klára Veselá", "testerka", "Medisoft a.s."), skills: [s("testing", 5, 5, 2), s("consent", 3, 3, 6, { note: "akceptační testy" }), s("erecept", 3, 0, 15), s("portal-pac", 4, 3, 2), s("consent", 4, 3, 2, { context: "portal-pac" })] },
  { id: "simek", account: true, contact: c("Martin Šimek", "architekt", "Medisoft a.s."), skills: [s("csharp", 5, 5, 3), s("dotnet", 5, 5, 3), s("pg", 5, 5, 3, { note: "výkon a indexy" }), s("fhir", 4, 3, 8), s("k8s", 3, 0, 20)] },
  { id: "novotny", account: true, contact: c("Jiří Novotný", "DevOps", "Medisoft a.s."), skills: [s("k8s", 5, 5, 1), s("pg", 3, 3, 12)] },
  { id: "kucera", account: true, contact: c("David Kučera", "vývojář", "Medisoft a.s."), skills: [s("erecept", 4, 3, 2, { note: "integrace SÚKL" }), s("fhir", 3, 3, 5), s("csharp", 4, 3, 5)] },
  { id: "cerny", account: true, contact: c("Ondřej Černý", "vývojář", "Medisoft a.s."), skills: [s("vue", 5, 5, 1), s("csharp", 3, 0, 9)] },
  { id: "markova", account: true, contact: c("Tereza Marková", "analytička", "Medisoft a.s."), skills: [s("drg", 5, 3, 4), s("analysis", 4, 3, 4)] },
  { id: "prochazkova", account: true, contact: c("Eva Procházková", "projektová manažerka", "Medisoft a.s."), skills: [s("pm", 5, 5, 2), s("consent", 2, 0, 18)] },
  { id: "vlcek", account: true, contact: c("Petr Vlček", "senior vývojář", "Medisoft a.s.", "+420 601 000 115"), skills: [s("dotnet", 5, 5, 2, { note: "runtime a výkon" }), s("aspnet", 4, 3, 4)] },
  { id: "pokorny", account: true, contact: c("Radek Pokorný", "implementační konzultant", "Medisoft a.s."), skills: [s("portal-ord", 5, 5, 1), s("consent", 5, 3, 1, { context: "portal-ord", note: "nasazení u klientů" })] },
  { id: "hruba", account: false, contact: c("Mgr. Lenka Hrubá", "pověřenkyně pro ochranu osobních údajů", "Nemocnice Orion", "+420 601 000 116"), skills: [s("gdpr-consent", 5, 3, 3, { note: "souhlasy se zpracováním údajů" }), s("gdpr", 5, 3, 3)] },
  { id: "sebek", account: false, contact: c("Karel Šebek", "konzultant", "Datavia s.r.o."), skills: [s("consent-mgmt", 4, 3, 5, { note: "consent management platformy" })] },
  { id: "simova", account: false, contact: c("MUDr. Jitka Šímová", "předsedkyně etické komise", "Nemocnice Orion"), skills: [s("ethics", 5, 3, 6)] },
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
  { id: "p-ethics", title: "Etická komise – schvalování studií", spaceId: "orion", tags: ["ethics"], authors: ["simova"], mentions: ["kralova"], changed: "před 2 měsíci" },
  { id: "p-gdpr-consent", title: "Souhlasy se zpracováním osobních údajů", spaceId: "orion", tags: ["gdpr-consent"], authors: ["hruba"], mentions: [], changed: "před měsícem" },
  { id: "p-k8s", title: "Nasazení do Kubernetes", spaceId: "ops", tags: ["k8s"], authors: ["novotny"], mentions: ["simek"], changed: "před 3 týdny" },
];
export const page = (id: string) => PAGES.find(p => p.id === id)!;

/* ---------- Search by knowledge without AI: what the query names (plan § 4.1) ---------- */
const words = (text: string) => foldText(text).split(/[^a-z0-9#+.]+/).map(w => w.replace(/\.+$/, "")).filter(Boolean);
/** Czech endings change: a word matches by its stem (all but the last three letters, at least four). */
const stem = (w: string) => (w.length <= 4 ? w : w.slice(0, Math.max(4, w.length - 3)));
const EXPERT = new Set(["expert", "experta", "odbornik", "odbornika", "specialista", "zkuseny", "senior"]);
/** The folded key of 5.1 (lower case, no diacritics, only letters, digits, # and +), and „sharp“ read as „#“: Csharp = C sharp = C#. */
export const topicKey = (text: string) => foldText(text).replace(/[^a-z0-9#+]+/g, "").replace(/sharp/g, "#");
/** A query no topic name or alias contains, matched by its embedding (mocked: the nearest topics of a few phrases). Needs the
 *  embedding provider for the query; without it the search stays with text and relations (plan § 3a.5). */
const MEANING: [RegExp, string, number][] = [[/souhlas.*(zpracov|udaj)|consent/, "gdpr-consent", 0.86], [/etick|studi/, "ethics", 0.84], [/souhlas/, "consent", 0.87]];
export interface Understood { topics: Topic[]; minLevel: number; organization?: string; context?: Topic; meaning?: { topic: Topic; similarity: number } }
export function understand(query: string, embeddings = true): Understood {
  const qs = words(query), key = topicKey(query);
  const topics = TOPICS.filter(x => [x.name, ...x.aliases].some(name => {
    const ws = words(name), whole = foldText(name).replace(/[^a-z0-9#+]+/g, "");
    return ws.every(w => qs.some(q => q === w || (w.length > 3 && q.startsWith(stem(w))))) || (/[#+.]/.test(name) && whole.length >= 2 && key.includes(topicKey(name)));
  }));
  // A product named beside another topic is where the knowledge is: „souhlasy v Portálu pacienta“ = topic + context.
  const context = topics.find(x => x.category === "product" && topics.some(y => y.category !== "product"));
  const organization = PEOPLE.map(p => p.contact.organization!).find(o => words(o).some(w => w.length >= 5 && qs.some(q => q.startsWith(stem(w)))));
  const folded = foldText(query);
  const hit = !topics.length && embeddings ? MEANING.find(([pattern]) => pattern.test(folded)) : undefined;
  const meaning = hit ? { topic: topic(hit[1]), similarity: hit[2] } : undefined;
  return { topics: meaning ? [meaning.topic] : topics.filter(x => x !== context), minLevel: qs.some(q => EXPERT.has(q)) ? 4 : 1, organization, context, meaning };
}

/* ---------- Pořadí: úroveň × potvrzení × čerstvost (plan § 4.1) ---------- */
export const confirmers = (x: Skill) => (x.peers >= 5 ? 5 : x.peers >= 3 ? 3 : 0) + (x.signed ? 1 : 0);
export const score = (x: Skill) => x.level * (1 + 0.25 * Math.log2(1 + confirmers(x))) * (0.5 + 0.5 * Math.exp(-x.months / 24));
export const ago = (months: number) => (months < 1 ? "tento měsíc" : months < 12 ? plural(months, { one: "před # měsícem", other: "před # měsíci" }) : plural(Math.floor(months / 12), { one: "před # rokem", other: "před # lety" }));

/**
 * `tier` 1: the topic itself (name, alias, merge) or a narrower one by hand (`part_of`, „přes …“); 2: a topic related by embedding
 * (`related`, „příbuzné 0,90“). Exact ones always come first (plan § 3). People known only from pages are not candidates in 5.3.
 */
export interface Candidate { person: Person; topic: Topic; skill: Skill; via?: Topic; context?: { topic: Topic; similarity: number }; related?: { topic: Topic; similarity: number; broader?: boolean }; pages: Page[]; spaces: Space[]; score: number; inContext: boolean; tier: 1 | 2 }
/** People for a topic, best first. Relevance weight: 1 exact, 0.9 narrower by hand, similarity² related (0.9 → 0.81, cut-off 0.80 → 0.64). */
/** With a context asked: the same product first (1), an overlapping product by embedding (similarity²), the topic without a product
 *  (0.9: known in general), another product last (0.5). Without one, a person's best skill on the topic wherever it is. */
const contextWeight = (k: Skill, wanted?: string) => (!wanted ? 1 : !k.context ? 0.9 : k.context === wanted ? 1 : Math.max(0.5, similarity(k.context, wanted) ** 2));
export function candidates(topicId: string, options: { minLevel?: number; organization?: string; related?: boolean; context?: string } = {}): Candidate[] {
  const main = topic(topicId);
  const family = [main, ...TOPICS.filter(x => x.parent === main.id)];
  // The broader topic by hand (C# „je součástí“ .NET) counts upward too, at 0.8 ≈ similarity 0.9, so C# finds .NET people even without an
  // embedding provider (5.1 went only downward). With embeddings its similarity is the measured one when that is higher.
  const parent = main.parent ? topic(main.parent) : undefined;
  const measured = options.related === false ? [] : neighbours(main.id).filter(n => !family.includes(n.topic));
  const near = parent && !measured.some(n => n.topic === parent) ? [...measured, { topic: parent, similarity: Math.sqrt(0.8), broader: true }] : measured;
  // The asked product is part of the skill: its people come first, like the exact topic before related ones.
  const same = (x: Candidate) => Number(!!options.context && x.skill.context === options.context);
  return PEOPLE.flatMap((p): Candidate[] => {
    const own = p.skills.filter(k => family.some(x => x.id === k.topicId)).sort((a, b) => score(b) * contextWeight(b, options.context) - score(a) * contextWeight(a, options.context))[0];
    const close = own ? undefined : near.map(n => ({ n, k: p.skills.find(k => k.topicId === n.topic.id) })).filter(x => x.k).sort((a, b) => score(b.k!) * b.n.similarity ** 2 - score(a.k!) * a.n.similarity ** 2)[0];
    const skill = own ?? close?.k;
    const tags = [...family, ...(close ? [close.n.topic] : [])];
    const pages = PAGES.filter(pg => pg.tags.some(tag => tags.some(f => f.id === tag)) && (pg.authors.includes(p.id) || pg.mentions.includes(p.id)));
    if (skill && skill.level < (options.minLevel ?? 1)) return [];
    if (!skill) return [];
    const via = own && own.topicId !== main.id ? topic(own.topicId) : undefined;
    const weight = (own ? (via ? 0.9 : 1) : close ? close.n.similarity ** 2 : 0) * contextWeight(skill, options.context);
    const context = skill.context ? { topic: topic(skill.context), similarity: options.context ? similarity(skill.context, options.context) : 1 } : undefined;
    const inContext = !!options.organization && p.contact.organization === options.organization;
    return [{ person: p, topic: main, skill, via, context, related: close ? { topic: close.n.topic, similarity: close.n.similarity, broader: "broader" in close.n } : undefined, pages, spaces: [...new Set(pages.map(pg => pg.spaceId))].map(space),
      score: score(skill) * weight + pages.length * 0.1, inContext, tier: own ? 1 : 2 }];
  }).sort((a, b) => a.tier - b.tier || same(b) - same(a) || Number(b.inContext) - Number(a.inContext) || b.score - a.score);
}


/** The person's skills in the shape SkillBars draws (grouped by category instead of „je součástí“, plan § 3.6). */
export function contactSkills(p: Person): ContactSkill[] {
  return [...p.skills].sort((a, b) => score(b) - score(a)).map(k => ({
    tagId: k.context ? `${k.topicId}@${k.context}` : k.topicId, name: k.context ? `${topic(k.topicId).name} · ${topic(k.context).name}` : topic(k.topicId).name, score: k.level, self: p.account ? k.level : null, selfNote: k.note ?? null, peers: confirmers(k), fewPeers: false,
    peersAtLeast: k.peers >= 3, raters: k.signed ? [{ name: k.signed, level: k.level, visibility: "signed" as const }] : [], evidence: 0, group: CATEGORIES[topic(k.topicId).category],
  }));
}

/** „Proč on/ona“ in one line: level, confirmations, note, age; the pages and spaces come as links beside it. */
export function why(x: Candidate) {
  const k = x.skill;
  const n = confirmers(k);
  // One sober metadata line: facts only, no first or second person, no judgement (owner, round 6).
  return [n ? `Potvrzení: ${n}${k.peers >= 3 ? "+" : ""}` : "Bez potvrzení", k.signed && `Doporučení: ${k.signed}`, `Aktualizováno ${ago(k.months)}`].filter(Boolean).join(" · ");
}

/** Knowledge clusters for the empty Lidé screen: one per category (its colour), topics by the number of people, then by name. */
export interface Cluster { category: CategoryId; people: number; topics: { topic: Topic; people: number; top: number }[] }
export function clusters(): Cluster[] {
  return (Object.keys(CATEGORIES) as CategoryId[]).map(category => {
    const topics = TOPICS.filter(x => x.category === category).map(x => {
      const skills = PEOPLE.map(p => p.skills.find(k => k.topicId === x.id) ?? p.skills.find(k => k.context === x.id)).filter((k): k is Skill => !!k);
      return { topic: x, people: skills.length, top: Math.max(0, ...skills.map(k => k.level)) };
    }).filter(x => x.people).sort((a, b) => b.people - a.people || a.topic.name.localeCompare(b.topic.name, "cs"));
    const people = new Set(PEOPLE.filter(p => p.skills.some(k => topic(k.topicId).category === category)).map(p => p.id)).size;
    return { category, people, topics };
  }).filter(x => x.topics.length).sort((a, b) => b.people - a.people);
}

/** A name, function or organisation instead of a topic: each person once, shown with their best topic. */
export function peopleByName(query: string): Candidate[] {
  const qs = words(query);
  if (!qs.length) return [];
  return PEOPLE.filter(p => { const ws = words(`${p.contact.name} ${p.contact.title} ${p.contact.organization}`); return qs.every(q => ws.some(w => w.startsWith(q))); })
    .map(p => { const best = [...p.skills].sort((a, b) => score(b) - score(a))[0]!; return candidates(best.topicId).find(c => c.person.id === p.id)!; });
}
