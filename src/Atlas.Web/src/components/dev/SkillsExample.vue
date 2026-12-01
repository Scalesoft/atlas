<script setup lang="ts">
import { computed, ref } from "vue";
import { MarkdownRenderer } from "@atlas/markdown/vue";
import type { MarkdownRichValue } from "@atlas/markdown/core";
import { createContactsPlugin, type LiveContact } from "@atlas/markdown/plugins/contacts";
import { readerSkills } from "../../contacts/contactLinking";
import { levelLabel, setTopicCategories } from "../../contacts/knowledge";
import type { ContactSkill, ContactSkills, PeopleResult, PersonMatch, SkillApi, SkillCluster, TopicCategory, TopicRef, TopicView } from "../../contacts/skillApi";
import { useEditorTheme } from "../../editor/editorSetup";
import { useToast } from "../../composables/useToast";
import ContactSkillLine from "../contacts/ContactSkillLine.vue";
import PeopleResults from "../contacts/PeopleResults.vue";
import PersonCandidateRow from "../contacts/PersonCandidateRow.vue";
import PersonKnowledge from "../contacts/PersonKnowledge.vue";
import SkillBars from "../contacts/SkillBars.vue";
import SkillClusters from "../contacts/SkillClusters.vue";
import SkillLevelDots from "../contacts/SkillLevelDots.vue";
import SkillListEditor from "../contacts/SkillListEditor.vue";
import TopicDock from "../contacts/TopicDock.vue";
import TopicField from "../contacts/TopicField.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";

/**
 * Znalosti 5.3 in the gallery: the real components over local sample data (example.test people), answered after a short delay as the
 * server would; nothing is fetched or stored. Replaces the 5.3 prototype (people53) and the 5.1 graph, experts and rating examples.
 */
const toaster = useToast();
const categories: TopicCategory[] = [
  { id: "tech", name: "Technologie", tone: "blue", order: 1 }, { id: "domain", name: "Obor a legislativa", tone: "teal", order: 2 },
  { id: "process", name: "Procesy a řízení", tone: "amber", order: 3 }, { id: "product", name: "Produkty a systémy", tone: "violet", order: 4 },
  { id: "comm", name: "Komunikace a jazyky", tone: "rose", order: 5 }];
setTopicCategories(categories);
const ids = { horak: "a1b2c3d4-0000-4000-8000-000000000071", kolar: "a1b2c3d4-0000-4000-8000-000000000072", simek: "a1b2c3d4-0000-4000-8000-000000000073",
  vlcek: "a1b2c3d4-0000-4000-8000-000000000074", kucera: "a1b2c3d4-0000-4000-8000-000000000075" };
const monthsAgo = (months: number) => new Date(Date.now() - months * 30.44 * 24 * 3600 * 1000).toISOString();
const skill = (tagId: string, name: string, level: number | null, categoryId: string, months: number, extra: Partial<ContactSkill> = {}): ContactSkill =>
  ({ tagId, name, score: level, level, self: level, peers: 0, fewPeers: false, raters: [], evidence: 0, categoryId, updatedAt: monthsAgo(months), selfRecorded: true,
    rank: (level ?? 2) * (0.5 + 0.5 * Math.exp(-months / 24)), ...extra });
const people: Record<string, ContactSkills> = {
  [ids.horak]: { contactId: ids.horak, name: "Pavel Horák", self: false, suggested: [], skills: [
    skill("csharp", "C#", 5, "tech", 8), skill("consent", "Informované souhlasy", 4, "domain", 3, { selfNote: "vývoj modulu 2025" }),
    skill("consent", "Informované souhlasy", 3, "domain", 6, { contextId: "portal-ord", contextName: "Portál ordinace" }),
    skill("pg", "PostgreSQL", 4, "tech", 22), skill("module", "Modul Souhlasy", 5, "product", 1), skill("fhir", "HL7 FHIR", null, "tech", 10)] },
  [ids.kolar]: { contactId: ids.kolar, name: "Tomáš Kolář", self: true, moderate: true,
    suggested: [{ id: "orion", name: "NIS Orion", people: 4, categoryId: "product" }, { id: "gdpr", name: "GDPR", people: 4, categoryId: "domain" }],
    related: [{ id: "consent-mgmt", name: "Consent management", people: 1, categoryId: "domain" }],
    skills: [skill("consent", "Informované souhlasy", 5, "domain", 2, { mine: 5, mineRecorded: true, myVisibility: "shared", myNote: "konfiguračně, Orion" }),
      skill("training", "Školení uživatelů", null, "comm", 9, { mine: null, mineRecorded: true, myVisibility: "shared" })] },
};
const delay = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(structuredClone(value)), 350));
const contactOf = (id: string) => ({
  [ids.horak]: { name: "Pavel Horák", title: "vývojář", organization: "Medisoft a.s.", emails: ["pavel.horak@example.test"], phones: ["+420 601 000 103"], directoryId: "acc-horak" },
  [ids.kolar]: { name: "Tomáš Kolář", title: "konzultant", organization: "Kolář Consulting", emails: ["tomas.kolar@example.test"] },
  [ids.simek]: { name: "Martin Šimek", title: "architekt", organization: "Medisoft a.s.", emails: ["martin.simek@example.test"], directoryId: "acc-simek" },
  [ids.vlcek]: { name: "Petr Vlček", title: "senior vývojář", organization: "Medisoft a.s.", emails: ["petr.vlcek@example.test"], directoryId: "acc-vlcek" },
  [ids.kucera]: { name: "David Kučera", title: "vývojář", organization: "Medisoft a.s.", emails: ["david.kucera@example.test"], directoryId: "acc-kucera" },
}[id]!);
const match = (id: string, relation: PersonMatch["relation"], s: ContactSkill, extra: Partial<PersonMatch> = {}): PersonMatch =>
  ({ contactId: id, contact: contactOf(id), account: !!contactOf(id).directoryId, skill: s, relation, score: s.rank ?? 0, inContext: false, pages: [], ...extra });
const csharp: TopicView = { id: "csharp", name: "C#", aliases: [], parents: [{ id: "dotnet", name: ".NET", people: 1, categoryId: "tech" }], children: [], categoryId: "tech",
  near: [{ id: "dotnet", name: ".NET", people: 1, similarity: 0.9, categoryId: "tech" }, { id: "aspnet", name: "ASP.NET Core", people: 1, similarity: 0.86, categoryId: "tech" },
    { id: "vue", name: "Vue", people: 1, similarity: 0.71, categoryId: "tech" }] };
const result: PeopleResult = { topic: csharp, minLevel: 0, near: csharp.near!, byName: [], total: 3, organizations: [{ value: "Medisoft a.s.", count: 3 }],
  exact: [match(ids.simek, "exact", skill("csharp", "C#", 5, "tech", 3), { pages: [{ pageId: "p-1", title: "Modul Souhlasy – architektura", spaceName: "Vývoj" }] }),
    match(ids.kucera, "exact", skill("csharp", "C#", null, "tech", 5))],
  related: [match(ids.vlcek, "related", skill("dotnet", ".NET", 5, "tech", 2, { selfNote: "runtime a výkon" }), { similarity: 0.9 })] };
const inProduct = match(ids.horak, "exact", skill("consent", "Informované souhlasy", 3, "domain", 6, { contextId: "portal-ord", contextName: "Portál ordinace" }), { contextSimilarity: 0.88 });
const clusters: SkillCluster[] = [
  { categoryId: "domain", people: 9, topics: [{ id: "consent", name: "Informované souhlasy", people: 9 }, { id: "docs", name: "Zdravotnická dokumentace", people: 4 }, { id: "gdpr", name: "GDPR", people: 3 }, { id: "ethics", name: "Etická komise", people: 1 }] },
  { categoryId: "tech", people: 7, topics: [{ id: "csharp", name: "C#", people: 4 }, { id: "pg", name: "PostgreSQL", people: 3 }, { id: "fhir", name: "HL7 FHIR", people: 3 }, { id: "k8s", name: "Kubernetes", people: 2 }, { id: "vue", name: "Vue", people: 1 }] },
  { categoryId: "product", people: 5, topics: [{ id: "orion", name: "NIS Orion", people: 3 }, { id: "portal-pac", name: "Portál pacienta", people: 3 }, { id: "portal-ord", name: "Portál ordinace", people: 2 }] },
  { categoryId: "process", people: 4, topics: [{ id: "analysis", name: "Analýza požadavků", people: 3 }, { id: "pm", name: "Řízení projektů", people: 2 }] },
  { categoryId: null, people: 1, topics: [{ id: "x", name: "Nezařazené téma s velmi dlouhým názvem, který se v kartě musí zkrátit", people: 1 }] },
];
const topics: TopicRef[] = [{ id: "csharp", name: "C#", people: 4, matched: "csharp", categoryId: "tech" }, { id: "consent", name: "Informované souhlasy", people: 9, categoryId: "domain" },
  { id: "dotnet", name: ".NET", people: 1, categoryId: "tech" }];
const api: Pick<SkillApi, "contact" | "save" | "rate" | "topics" | "categories" | "topic" | "people" | "categorize" | "merge"> = {
  rate: async id => delay(people[id] ?? people[ids.horak]!),
  contact: async id => delay(people[id] ?? people[ids.horak]!),
  save: async (id, items) => { toaster.success(`Ukázka: ${items.length} změn by se uložilo jedním požadavkem.`); return delay(people[id]!); },
  topics: async q => delay({ items: topics.filter(topic => topic.name.toLowerCase().includes(q.toLowerCase()) || topic.matched?.includes(q.toLowerCase())) }),
  categories: async () => delay(categories),
  topic: async () => delay({ ...csharp, aliases: ["c sharp"], near: [...csharp.near!, { id: "csharp2", name: "C Sharp", people: 1, similarity: 0.96, categoryId: null }] }),
  people: async () => delay(result),
  categorize: async (_tag, categoryId) => delay({ ...csharp, categoryId, categoryInherited: false }),
  merge: async () => delay(csharp),
};
const opened = ref("");
const editorKey = ref(0);
const levels = computed(() => [1, 2, 3, 4, 5].map(level => ({ level, label: levelLabel(level) })));

// The reader card in a page (the contacts plugin): its „Znalosti“ row and „Upravit znalosti“ opening the person dock.
const theme = useEditorTheme();
const live = async (objectId: string): Promise<LiveContact> => ({ state: "ok", contact: { ...contactOf(objectId), objectId } });
const plugins = [createContactsPlugin({ live, readerSkills: (objectId, { signal }) => readerSkills(objectId, signal, api),
  rateSkills: objectId => { opened.value = `Upravit znalosti: ${contactOf(objectId).name} (otevře dok osoby s editorem)`; } })];
const mention = (name: string, objectId: string) => ({ type: "contactInline", attrs: { data: { version: 1, contacts: [{ name, objectId }] } } });
const page: MarkdownRichValue = { format: "atlas-rich", version: 1, plugins: [{ id: "contacts", version: 2 }], document: { type: "doc", content: [
  { type: "paragraph", content: [{ type: "text", text: "Informované souhlasy v projektu Orion vyvíjí " }, mention("Pavel Horák", ids.horak),
    { type: "text", text: ", konfiguraci má na starosti " }, mention("Tomáš Kolář", ids.kolar), { type: "text", text: "." }] },
] } } as unknown as MarkdownRichValue;
const topicText = ref(""), takenTopic = ref("");
</script>

<template>
  <SettingsPage title="Znalosti" description="Znalosti 5.3 (docs/atlas-5.3-plan.md): zaznamenat, kdo na jakých tématech pracoval, a rychle ho najít a oslovit. Téma je štítek, kategorie je barva, úroveň je nepovinná a ukazuje se jen tečkami. Osoby podle znalostí najde hledání Ctrl K (skupina Znalosti · téma) a Knihovna → Lidé; klik na osobu kdekoli otevře týž dok osoby.">
    <SettingsSection title="PersonCandidateRow — osoba nalezená podle znalosti" description="Kdy použít: jako výsledek hledání osob podle tématu (Knihovna → Lidé, dok tématu) a hustě (dense) ve skupině Znalosti · téma v Ctrl K. Jméno, tečky úrovně (slovo jen v popisku), funkce · organizace, téma jen když není to hledané (užší, širší, příbuzné s podobností) nebo produkt, jeden řádek faktů a e-mail. Proč ne ContactCard: ta je celá karta osoby k úpravám; tohle je výsledek mezi výsledky, který vede do doku osoby.">
      <ul class="skills-example-list">
        <PersonCandidateRow :match="result.exact[0]!" active @open="opened = $event.contact.name" />
        <PersonCandidateRow :match="result.exact[1]!" @open="opened = $event.contact.name" />
        <PersonCandidateRow :match="result.related[0]!" @open="opened = $event.contact.name" />
        <PersonCandidateRow :match="inProduct" @open="opened = $event.contact.name" />
      </ul>
      <p class="skills-example-note">Hustý řádek palety (dense, jméno jako text, klik vlastní řádek palety):</p>
      <div class="skills-example-list"><PersonCandidateRow :match="result.exact[0]!" tag="div" dense :interactive="false" /></div>
      <p v-if="opened" class="skills-example-note" role="status">{{ opened }}</p>
    </SettingsSection>
    <SettingsSection title="PeopleResults — výsledky tématu" description="Kdy použít: výsledek hledání podle znalostí, který jmenuje téma (Knihovna → Lidé; v doku tématu bez nadpisu). Štítek tématu v barvě kategorie otevře dok tématu; přesná shoda je vždy nad příbuznými tématy, příbuzná pod 0,80 jen jako návrh. Proč ne seznam kontaktů adresáře: ten hledá podle údajů kontaktu, tohle řadí osoby podle znalosti (úroveň × čerstvost).">
      <PeopleResults :result="result" :active="ids.simek" @open="opened = $event.contact.name" @search="opened = `Hledat: ${$event}`" @topic="opened = `Dok tématu ${$event}`" />
    </SettingsSection>
    <SettingsSection title="SkillClusters — shluky znalostí" description="Kdy použít: přehled znalostí celé wiki, když není co hledat (prázdné pole v Knihovna → Lidé). Karta na kategorii v její barvě, uvnitř témata s počtem osob, sytější s více osobami; klik téma vyhledá. Seznamy tlačítek: celé z klávesnice a čtečky. Proč ne SkillBars: ty jsou témata jedné osoby podle úrovně; tohle témata všech podle kategorie. Proč ne graf: nečte se z klávesnice a od 60 témat je klubko.">
      <SkillClusters :clusters="clusters" @pick="opened = `Hledat: ${$event.name}`" />
    </SettingsSection>
    <SettingsSection title="PersonKnowledge — osoba v doku" description="Kdy použít: jen v doku osoby (ContentDetail kontaktu) pod kartou kontaktu: E-mail · Telefon · Kopírovat e-mail, Shoda s dotazem (když dok otevřelo hledání), pak Znalosti po kategoriích a témata bez úrovně jedním řádkem. Upravit znalosti vymění pruhy za editor. Prázdný profil ukáže jen tlačítko, žádnou výzvu. Proč ne ContactSkillLine: ta je jeden řádek karty mimo dok.">
      <div class="skills-example-panel"><PersonKnowledge :contact-id="ids.horak" :contact="contactOf(ids.horak)" :match="inProduct" :api="api" /></div>
    </SettingsSection>
    <SettingsSection title="SkillListEditor — Upravit znalosti" description="Kdy použít: zápis vlastních znalostí nebo znalostí jiné osoby (typicky externího kontaktu), v doku osoby. Víc témat najednou („C# 4, Docker 3, Scrum“), návrhy jedním klikem, řádky po kategoriích, pět nepovinných tlačítek úrovně (znovu stisk úroveň zruší), v produktu…, Poznámka a Viditelnost u aktivního řádku. Klávesy 1–5, ←/→, ↑/↓, Del, Ctrl+Enter uložit, Esc zavřít. Uloží jen změněné řádky jedním požadavkem, toast Zpět. Proč ne popover u čipu: jedno téma na uložení a ořezávání; seznam s hromadným uložením je jiná odpovědnost.">
      <div class="skills-example-panel"><SkillListEditor :key="editorKey" :skills="people[ids.kolar]!" :api="api" @close="editorKey++" @saved="editorKey++" /></div>
    </SettingsSection>
    <SettingsSection title="TopicDock — dok tématu" description="Kdy použít: správa jednoho tématu, otevřená štítkem tématu ve výsledcích (showTopicDock). Kategorie (zařadí každý, toast Zpět; zděděná ze širšího tématu to řekne), jiné zápisy, širší, užší a související témata, příbuzná podle významu, Možný duplikát → Sloučit od 0,93 a osoby se znalostí tématu. Proč ne stránka tématu: téma nemá vlastní obrazovku; jeho správa je vedle výsledků v doku jako detail objektu.">
      <div class="skills-example-panel"><TopicDock tag-id="csharp" :api="api" /></div>
    </SettingsSection>
    <SettingsSection title="SkillBars — znalosti osoby" description="Kdy použít: přehled znalostí jedné osoby (dok osoby). Pruh na téma, délka je úroveň, po kategoriích v jejich barvě, uvnitř podle skóre (úroveň × čerstvost); téma v produktu je vlastní pruh. Proč ne SkillClusters: ty jsou témata všech lidí.">
      <div class="skills-example-panel"><SkillBars name="Pavel Horák" :skills="people[ids.horak]!.skills.filter(each => each.level)" /></div>
    </SettingsSection>
    <SettingsSection title="Znalosti v kartě osoby ve stránce a ContactSkillLine" description="Klik na osobu ve stránce otevře její čtecí kartu (plugin kontaktů) s řádkem Znalosti; Upravit znalosti otevře dok osoby s editorem. ContactSkillLine je týž řádek pro místa, kde Atlas ukazuje osobu ve Vue mimo dok (panel kontaktu pisatele). Proč ne PersonKnowledge: ten je celá část doku.">
      <div class="skills-example-page"><!-- @vue-generic {'rich'} --><MarkdownRenderer :value="page" profile="rich" ariaLabel="Ukázka stránky s lidmi" :plugins="plugins" :class="[theme, 'atlas-document-editor']" /></div>
      <div class="skills-example-panel"><ContactSkillLine :contact-id="ids.horak" :api="api" @edit="opened = 'Upravit znalosti (dok osoby s editorem)'" /></div>
    </SettingsSection>
    <SettingsSection title="TopicField — jedno téma psaním" description="Kdy použít: výběr jednoho tématu (pole Přidat téma v editoru znalostí). Existující téma a alias první a předvybrané, Enter ho vezme; „Nové téma …“ až pod nimi. Zkuste „csharp“ a Enter. Proč ne PageTags: ty upravují celou sadu štítků stránky v dialogu.">
      <div class="skills-example-panel"><TopicField v-model="topicText" label="Téma" :api="api" @take="name => (takenTopic = name)" /><p v-if="takenTopic" class="skills-example-note">Vybráno: {{ takenTopic }}</p></div>
    </SettingsSection>
    <SettingsSection title="SkillLevelDots — úroveň 1–5" description="Kdy použít: všude, kde se ukazuje úroveň. Jen tečky; slovo je jen v popisku (title a aria-label na obalu), nikdy v řádku: Základy · Prakticky · Samostatně · Pokročile · Expert.">
      <div class="skills-example-dots"><span v-for="item in levels" :key="item.level" role="img" :aria-label="item.label" :title="item.label">{{ item.level }} <SkillLevelDots :level="item.level" :size="7" /></span></div>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.skills-example-page { max-width: 640px; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); }
.skills-example-panel { max-width: 460px; padding: 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.skills-example-list { display: grid; gap: 2px; max-width: 720px; margin: 0; padding: 4px; list-style: none; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
.skills-example-note { margin: 8px 0 0; color: var(--muted); font-size: 12.5px; }
.skills-example-dots { display: flex; flex-wrap: wrap; gap: 16px; --tag-ink: var(--accent); font-size: 12.5px; }
</style>
