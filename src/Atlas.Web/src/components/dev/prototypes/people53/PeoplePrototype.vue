<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import AtlasBrandLogo from "../../../AtlasBrandLogo.vue";
import AppDialog from "../../../AppDialog.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import AiAnswer from "../../../ai/AiAnswer.vue";
import AiGlyph from "../../../ai/AiGlyph.vue";
import SearchModeSwitch from "../../../search/SearchModeSwitch.vue";
import EmptyState from "../../../settings/EmptyState.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import SearchField from "../../../settings/SearchField.vue";
import SettingsTabs from "../../../settings/SettingsTabs.vue";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import type { AiSentenceView, AiSourceView } from "../../../../ai/assistantApi";
import { CATEGORIES, MAYBE, PAGES, PEOPLE, RELATED, SPACES, candidates, neighbours, fold, page as findPage, pagesOf, person, space, topic, understand, type Candidate } from "./data";
import { toneOf } from "./tones";
import PersonDock from "./PersonDock.vue";
import WhoKnowsRow from "./WhoKnowsRow.vue";

/**
 * Prototyp 5.3 „Lidé a znalosti“ (docs/atlas-5.3-plan.md § 0a, § 3): the one goal — from a question („kdo ví něco o informovaných
 * souhlasech?“) to „tohle je ten člověk, takhle ho kontaktuju“ in as few steps as possible, from anywhere. The shell is drawn with
 * the application's own classes (shell.css: sidebar, workspace bar, workspace body) over the gallery; the dock, the palette dialog,
 * the contact card, the skill bars, the AI answer and the search modes are the real components. Local data only, nothing is fetched
 * or stored. Development only: throw it away or grow it into the real thing (plan § 10).
 */
type Scene = "home" | "page" | "space" | "people";
const scene = ref<Scene>("home");
const scenes = [{ value: "home", label: "Domů", icon: "home" }, { value: "page", label: "Stránka", icon: "page" }, { value: "space", label: "Prostor", icon: "book-open" }, { value: "people", label: "Lidé", icon: "users" }];
const ai = ref(true);
/** The installation's embedding index (plan § 3a): off = no embedding provider configured, text and hand-made relations only. */
const embeddings = ref(true);
/** The reader's own AI switch does not turn the index off; it only stops embedding the reader's query (§ 3a.5). */
const meaningOn = computed(() => embeddings.value && ai.value);
const near = (topicId: string) => (embeddings.value ? neighbours(topicId, MAYBE) : []);
const sim = (value: number) => value.toFixed(2).replace(".", ",");
const dark = ref(false);
const sidebarOpen = ref(false);
const controlsOpen = ref(true);

// ---- the page and the space the reader stands in
const currentPage = ref("p-consent-config");
const currentSpace = ref("orion");
const pg = computed(() => findPage(currentPage.value));
const sp = computed(() => space(scene.value === "page" ? pg.value.spaceId : currentSpace.value));
const spaceTab = ref("people");
const spaceTabs = computed(() => [{ id: "content", label: "Obsah", icon: "page", href: "#", count: pagesOf(sp.value.id).length }, { id: "people", label: "Lidé", icon: "users", href: "#" }, { id: "about", label: "O prostoru", icon: "info", href: "#" }]);

// ---- the dock: on a page its tabs (Obsah · Lidé · Asistent); a person opens inside the tab it came from, with Zpět
const dockOpen = ref(false);
const dockTab = ref<"outline" | "people" | "assistant">("people");
const personId = ref<string | null>(null);
const personTopic = ref<string | undefined>();
const dockTabs = computed(() => (scene.value === "page" ? [{ id: "outline", label: "Obsah" }, { id: "people", label: "Lidé" }, { id: "assistant", label: "Asistent", icon: "ai" }] : undefined));
const dockLabel = computed(() => (personId.value ? "Osoba" : dockTab.value === "assistant" ? "Asistent" : "Lidé"));
function openPerson(id: string, topicId?: string) {
  personId.value = id; personTopic.value = topicId; dockOpen.value = true;
  if (scene.value !== "page" && dockTab.value !== "assistant") dockTab.value = "people";
}
function selectTab(id: string) { dockTab.value = id as typeof dockTab.value; personId.value = null; }
function openDock(tab: "outline" | "people" | "assistant") { dockTab.value = tab; personId.value = null; dockOpen.value = true; }
const backLabel = computed(() => (dockTab.value === "assistant" ? "Zpět k asistentovi" : scene.value === "page" ? "Zpět na lidi stránky" : ""));

// ---- the search palette (Ctrl K): „Kdo umí“ people first when the text names a topic
const paletteOpen = ref(false);
const query = ref("");
const paletteMode = ref<"pages" | "ask" | "commands">("pages");
const asked = ref(false);
const active = ref(0);
const found = computed(() => understand(query.value, meaningOn.value));
const paletteTopic = computed(() => found.value.topics[0]);
const palettePeople = computed(() => (paletteTopic.value ? candidates(paletteTopic.value.id, { minLevel: found.value.minLevel, organization: found.value.organization, related: embeddings.value }) : []));
/** The palette's rows: up to three exact people, then up to two through related topics, always labelled (plan § 3a.4). */
const paletteRows = computed(() => [...palettePeople.value.filter(c => c.tier === 1).slice(0, 3), ...palettePeople.value.filter(c => c.tier === 2).slice(0, 2)]);
const byName = computed(() => {
  const q = fold(query.value).trim();
  return q.length < 2 || paletteTopic.value ? [] : PEOPLE.filter(p => fold(`${p.contact.name} ${p.contact.title} ${p.contact.organization}`).split(/\s+/).some(w => w.startsWith(q.split(/\s+/)[0]!)));
});
const palettePages = computed(() => {
  const q = fold(query.value).trim();
  if (!q) return [];
  return PAGES.filter(p => (paletteTopic.value && p.tags.includes(paletteTopic.value.id)) || fold(p.title).includes(q));
});
const options = computed(() => [...paletteRows.value.map(c => ({ kind: "person" as const, id: c.person.id })), ...byName.value.map(p => ({ kind: "person" as const, id: p.id })), ...palettePages.value.map(p => ({ kind: "page" as const, id: p.id }))]);
watch(query, () => { active.value = 0; asked.value = false; });
function openPalette(text = "") { query.value = text; paletteMode.value = "pages"; paletteOpen.value = true; sidebarOpen.value = false; }
function take(index = active.value) {
  const option = options.value[index];
  if (!option) return;
  paletteOpen.value = false;
  if (option.kind === "person") openPerson(option.id, paletteTopic.value?.id);
  else goPage(option.id);
}
function paletteKeys(event: KeyboardEvent) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); active.value = (active.value + (event.key === "ArrowDown" ? 1 : -1) + options.value.length) % Math.max(1, options.value.length); }
  else if (event.key === "Enter") { event.preventDefault(); if (paletteMode.value === "ask") asked.value = true; else take(); }
}
const indexOfPerson = (id: string) => options.value.findIndex(o => o.kind === "person" && o.id === id);
const indexOfPage = (id: string) => options.value.findIndex(o => o.kind === "page" && o.id === id);

// ---- the AI answer (assistant and the palette's Zeptat se): cites pages, lists the people under it
const question = ref("Kdo u nás ví něco o informovaných souhlasech?");
const assistantAsked = ref(false);
const aiTopic = computed(() => understand(question.value).topics[0] ?? topic("consent"));
function answerFor(topicId: string, organization?: string): { sentences: AiSentenceView[]; sources: AiSourceView[]; people: Candidate[] } {
  const people = candidates(topicId, { organization }).slice(0, 4);
  const pages = PAGES.filter(p => p.tags.includes(topicId)).slice(0, 3);
  const sources = pages.map((p, i): AiSourceView => ({ number: i + 1, type: "page", pageId: p.id, spaceId: p.spaceId, spaceName: space(p.spaceId).name, title: p.title, cited: true, changed: false, excerpt: `${p.title}: postup a kontakty.` }));
  const [a, b, c] = people;
  const sentences: AiSentenceView[] = [
    a && { text: `Na **${topic(topicId).name}** se obraťte hlavně na **${a.person.contact.name}** (${a.person.contact.title}, ${a.person.contact.organization})${a.skill?.note ? ` – ${a.skill.note}` : ""}.`, sources: [1] },
    b && { text: `Prakticky je umí i **${b.person.contact.name}**${b.skill?.note ? ` (${b.skill.note})` : ""}.`, sources: sources.length > 1 ? [2] : [1] },
    c && { text: `Dále se na nich podílí **${c.person.contact.name}**; kontakty jsou u lidí níže.`, sources: sources.length > 2 ? [3] : [1] },
  ].filter((x): x is AiSentenceView => !!x);
  return { sentences, sources, people };
}
const assistantAnswer = computed(() => answerFor(aiTopic.value.id));
const paletteAnswer = computed(() => (paletteTopic.value ? answerFor(paletteTopic.value.id, found.value.organization) : null));

// ---- the people screen (sidebar Lidé): the same search with what it understood, the views of plan § 3
const peopleQuery = ref("informované souhlasy");
const peopleView = ref("search");
const peopleViews = [{ value: "search", label: "Kdo umí…", icon: "search" }, { value: "map", label: "Mapa", icon: "network" }, { value: "matrix", label: "Matice", icon: "table" }, { value: "dir", label: "Adresář", icon: "users" }];
const peopleFound = computed(() => understand(peopleQuery.value, meaningOn.value));
const peopleResults = computed(() => peopleFound.value.topics.map(x => {
  const people = candidates(x.id, { minLevel: peopleFound.value.minLevel, organization: peopleFound.value.organization, related: embeddings.value });
  return { topic: x, exact: people.filter(c => c.tier !== 2), related: people.filter(c => c.tier === 2), near: near(x.id) };
}));

// ---- people of a page (dock tab Lidé) and of a space (tab Lidé)
const pagePeople = computed(() => pg.value.tags.map(tag => ({ topic: topic(tag), people: candidates(tag) })));
const spaceTopics = computed(() => {
  const counts = new Map<string, number>();
  for (const p of pagesOf(sp.value.id)) for (const tag of p.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, pages]) => ({ topic: topic(id), pages, people: candidates(id) }));
});
const writers = (pages: typeof PAGES) => {
  const counts = new Map<string, number>();
  for (const p of pages) for (const a of p.authors) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ person: person(id), pages: n }));
};
const mentioned = computed(() => [...new Set(pagesOf(sp.value.id).flatMap(p => p.mentions))].map(person));

function goPage(id: string) { currentPage.value = id; scene.value = "page"; dockOpen.value = true; dockTab.value = "people"; personId.value = null; }
function goSpace(id: string) { currentSpace.value = id; scene.value = "space"; spaceTab.value = "people"; dockOpen.value = false; }
function goPeople(text?: string) { if (text) peopleQuery.value = text; scene.value = "people"; peopleView.value = "search"; paletteOpen.value = false; sidebarOpen.value = false; }
function tabClick(event: MouseEvent) { const tab = (event.target as Element).closest<HTMLElement>("[data-tab]"); if (!tab) return; event.preventDefault(); spaceTab.value = tab.dataset.tab!; }
// A page opens with its dock on Lidé; elsewhere a people list of the page makes no sense and closes.
watch(scene, (next) => {
  personId.value = null; sidebarOpen.value = false;
  if (next === "page") { dockTab.value = dockTab.value === "assistant" ? "assistant" : "people"; dockOpen.value = true; }
  else if (dockTab.value !== "assistant") { dockTab.value = "people"; dockOpen.value = false; }
});

function keys(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openPalette(); }
}
// The reader's theme for the whole document while the prototype is open (dialogs live in the top layer, outside the shell).
const previousMode = document.documentElement.dataset.mode;
watch(dark, (on) => { document.documentElement.dataset.mode = on ? "dark" : previousMode ?? "light"; });
onMounted(() => { window.addEventListener("keydown", keys); if (location.hash.includes("dark")) dark.value = true; });
onBeforeUnmount(() => { window.removeEventListener("keydown", keys); if (previousMode) document.documentElement.dataset.mode = previousMode; else delete document.documentElement.dataset.mode; });
const peopleSearch = ref<HTMLElement>();
watch(scene, async (next) => { if (next === "people") { await nextTick(); peopleSearch.value?.querySelector("input")?.focus({ preventScroll: true }); } });
const categoryName = (id: keyof typeof CATEGORIES) => CATEGORIES[id];
</script>

<template>
  <Teleport to="body">
    <div class="p53-root" data-prototype="people-5.3">
      <div class="atlas p53-shell">
        <Transition name="sidebar-backdrop"><button v-if="sidebarOpen" class="sidebar-backdrop" aria-label="Zavřít menu" @click="sidebarOpen = false" /></Transition>
        <aside id="p53-navigation" class="sidebar" :class="{ 'mobile-open': sidebarOpen }" aria-label="Navigace wiki">
          <div class="sidebar-top">
            <a class="brand" href="#" @click.prevent="scene = 'home'"><span class="brand-mark"><AtlasBrandLogo motion="static" /></span><span class="brand-name">Atlas ukázka</span></a>
            <Button variant="ghost" size="icon-sm" class="sidebar-close text-muted-foreground" aria-label="Zavřít menu" @click="sidebarOpen = false"><AtlasIcon name="close" :size="18" /></Button>
          </div>
          <div class="sidebar-search-row">
            <button class="search-launch" data-p53-search @click="openPalette()"><AtlasIcon name="search" /><span>Hledat ve wiki · kdo umí…</span><kbd>Ctrl K</kbd></button>
          </div>
          <nav class="sidebar-primary" aria-label="Knihovna">
            <button class="nav-link sidebar-library" @click="scene = 'home'"><AtlasIcon name="book" />Knihovna</button>
            <button class="nav-link sidebar-library-tab" :class="{ active: scene === 'people' }" :aria-current="scene === 'people' ? 'page' : undefined" data-p53-people @click="goPeople()"><AtlasIcon name="users" />Lidé<span class="p53-new">nové</span></button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="user" />Můj prostor</button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="megaphone" />Oznámení</button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="clock" />Nedávné</button>
          </nav>
          <nav class="sidebar-spaces" aria-labelledby="p53-spaces">
            <div class="nav-section sidebar-spaces-heading"><h2 id="p53-spaces">Připnuté prostory</h2></div>
            <ul class="p53-space-list">
              <li v-for="item in SPACES" :key="item.id">
                <button class="nav-link" :class="{ active: (scene === 'space' || scene === 'page') && sp.id === item.id }" @click="goSpace(item.id)"><span class="space-icon" :data-color="item.color"><AtlasIcon :name="item.icon" :size="14" /></span>{{ item.name }}</button>
              </li>
            </ul>
          </nav>
          <div class="account"><button class="profile-launch"><SubjectAvatar class="avatar" kind="user" name="Jana Dvořáková" user-id="jana" /><span>Jana Dvořáková<small>Profil a vzhled</small></span></button></div>
        </aside>

        <main class="workspace tags-ui" aria-label="Prototyp: pracovní plocha">
          <header class="workspace-bar">
            <div class="breadcrumbs">
              <Button variant="ghost" size="icon-sm" class="mobile-menu text-muted-foreground" aria-label="Zobrazit menu" aria-controls="p53-navigation" :aria-expanded="sidebarOpen" @click="sidebarOpen = true"><AtlasIcon name="menu" /></Button>
              <nav class="breadcrumb-trail" aria-label="Drobečková navigace"><ol>
                <li><a class="breadcrumb-space breadcrumb-root" href="#" @click.prevent="scene = 'home'">Atlas ukázka</a></li>
                <li v-if="scene === 'people'"><span class="breadcrumb-separator" aria-hidden="true">/</span><span class="breadcrumb-title" aria-current="page">Lidé</span></li>
                <li v-if="scene === 'space' || scene === 'page'"><span class="breadcrumb-separator" aria-hidden="true">/</span><a class="breadcrumb-space" href="#" @click.prevent="goSpace(sp.id)">{{ sp.name }}</a></li>
                <li v-if="scene === 'page'"><span class="breadcrumb-separator" aria-hidden="true">/</span><span class="breadcrumb-title" aria-current="page">{{ pg.title }}</span></li>
              </ol></nav>
            </div>
            <div class="p53-bar-actions">
              <Button v-if="scene === 'page'" variant="ghost" size="sm" :aria-pressed="dockOpen && dockTab === 'people'" data-p53-page-people @click="openDock('people')"><AtlasIcon name="users" :size="16" />Lidé</Button>
              <Button v-if="ai" variant="ghost" size="sm" :aria-pressed="dockOpen && dockTab === 'assistant'" data-p53-assistant @click="openDock('assistant')"><AiGlyph :size="16" state="ready" />Asistent</Button>
            </div>
          </header>

          <div class="workspace-body">
            <div class="workspace-content p53-content">
              <!-- Domů -->
              <section v-if="scene === 'home'" class="p53-page">
                <h1>Domů</h1>
                <p class="p53-lead">Máte otázku, na kterou zná odpověď kolega? Stiskněte <kbd>Ctrl K</kbd> kdekoli v Atlasu a napište téma nebo celou větu.</p>
                <div class="p53-try">
                  <button v-for="text in ['informované souhlasy', 'Csharp', 'souhlas se zpracováním údajů', 'kdo ví něco o eReceptu', 'expert na PostgreSQL', 'Pavel']" :key="text" type="button" class="p53-chip-button" @click="openPalette(text)"><AtlasIcon name="search" :size="13" />{{ text }}</button>
                </div>
                <div class="p53-cards">
                  <article class="p53-card"><h2><AtlasIcon name="search" :size="16" />Odkudkoli: Ctrl K</h2><p>Paleta ukáže nejdřív lidi, kteří téma umí, s tím, proč právě oni. Enter otevře člověka v doku vedle práce, kterou máte otevřenou.</p></article>
                  <article class="p53-card"><h2><AtlasIcon name="page" :size="16" />Ze stránky</h2><p>V doku stránky je záložka Lidé: kdo umí témata stránky a kdo na ní pracoval. <button class="p53-link" @click="goPage('p-consent-config')">Otevřít stránku →</button></p></article>
                  <article class="p53-card"><h2><AtlasIcon name="book-open" :size="16" />Z prostoru</h2><p>Záložka Lidé prostoru: kdo umí jeho témata, kdo do něj píše a kontakty z jeho stránek. <button class="p53-link" @click="goSpace('orion')">Otevřít prostor →</button></p></article>
                  <article class="p53-card"><h2><AiGlyph :size="16" state="ready" />Zeptat se asistenta</h2><p v-if="ai">Odpověď cituje stránky a pod ní jsou lidé, ke kterým vede. <button class="p53-link" @click="openDock('assistant')">Otevřít asistenta →</button></p><p v-else>AI je vypnutá: stejnou otázku zodpoví klasické hledání v paletě i na obrazovce Lidé.</p></article>
                </div>
              </section>

              <!-- Stránka -->
              <article v-else-if="scene === 'page'" class="p53-page p53-article">
                <h1>{{ pg.title }}</h1>
                <div class="p53-meta">Upraveno {{ pg.changed }} · <span v-for="tag in pg.tags" :key="tag"><button type="button" class="tag-chip p53-tag" :data-tone="toneOf(topic(tag).category)" :title="`Kdo umí ${topic(tag).name}`" @click="openDock('people')"><AtlasIcon name="hash" :size="12" />{{ topic(tag).name }}</button> </span></div>
                <p>Postup nastavení informovaných souhlasů v NIS Orion: šablony souhlasů, podpis pacienta na tabletu, archivace do zdravotnické dokumentace a co dělat, když pacient souhlas odvolá.</p>
                <h2>Kdy se obrátit na koho</h2>
                <p>Text stránky říká, co dělat. Kdo to umí, ukazuje dok Lidé vpravo — sestavený z hodnocení, potvrzení kolegů a z toho, kdo stránky k tématu píše.</p>
                <p class="p53-hint"><AtlasIcon name="info" :size="14" />Klik na štítek tématu otevře dok Lidé; v něm klik na jméno otevře člověka.</p>
              </article>

              <!-- Prostor -->
              <section v-else-if="scene === 'space'" class="p53-page">
                <header class="p53-space-head"><span class="space-icon" :data-color="sp.color"><AtlasIcon :name="sp.icon" :size="22" /></span><div><h1>{{ sp.name }}</h1><p class="p53-muted">{{ pagesOf(sp.id).length }} stránky · {{ writers(pagesOf(sp.id)).length }} lidí sem píše</p></div></header>
                <div @click="tabClick"><SettingsTabs :options="spaceTabs" :model-value="spaceTab" label="Části prostoru" /></div>
                <div v-if="spaceTab === 'people'" class="p53-space-people">
                  <section>
                    <h2>Kdo umí témata prostoru</h2>
                    <div v-for="group in spaceTopics" :key="group.topic.id" class="p53-topic-group">
                      <h3><span class="tag-chip" :data-tone="toneOf(group.topic.category)"><AtlasIcon name="hash" :size="12" />{{ group.topic.name }}</span><span class="p53-muted">{{ group.pages }} {{ group.pages === 1 ? 'stránka' : 'stránky' }} v prostoru · {{ categoryName(group.topic.category) }}</span>
                        <button type="button" class="p53-link p53-all" @click="goPeople(group.topic.name)">Všichni ({{ group.people.length }})</button></h3>
                      <ul class="p53-rows"><WhoKnowsRow v-for="c in group.people.slice(0, 3)" :key="c.person.id" :candidate="c" compact :show-topic="false" @open="openPerson($event, group.topic.id)" @page="goPage" /></ul>
                    </div>
                  </section>
                  <aside>
                    <h2>Píší sem</h2>
                    <ul class="p53-plain">
                      <li v-for="w in writers(pagesOf(sp.id))" :key="w.person.id"><SubjectAvatar kind="user" size="sm" :name="w.person.contact.name" :user-id="w.person.id" /><button type="button" class="p53-link p53-name" @click="openPerson(w.person.id)">{{ w.person.contact.name }}</button><span class="p53-muted">{{ w.pages }} str.</span></li>
                    </ul>
                    <h2>Kontakty ve stránkách</h2>
                    <ul class="p53-plain">
                      <li v-for="m in mentioned" :key="m.id"><SubjectAvatar kind="user" size="sm" :name="m.contact.name" :user-id="m.id" /><button type="button" class="p53-link p53-name" @click="openPerson(m.id)">{{ m.contact.name }}</button><span class="p53-muted">{{ m.contact.organization }}</span></li>
                    </ul>
                  </aside>
                </div>
                <ul v-else-if="spaceTab === 'content'" class="p53-plain p53-pages">
                  <li v-for="item in pagesOf(sp.id)" :key="item.id"><AtlasIcon name="page" :size="15" /><button type="button" class="p53-link p53-name" @click="goPage(item.id)">{{ item.title }}</button><span class="p53-muted">{{ item.changed }}</span></li>
                </ul>
                <EmptyState v-else title="O prostoru" text="V prototypu beze změny." icon="info" compact />
              </section>

              <!-- Lidé -->
              <section v-else class="p53-page">
                <h1>Lidé</h1>
                <p class="p53-lead">Kdo co umí, s tím, proč právě on/ona, a jak se mu ozvat. Stejné hledání je v paletě <kbd>Ctrl K</kbd>.</p>
                <OptionPills v-model="peopleView" :options="peopleViews" label="Pohled" hide-label />
                <template v-if="peopleView === 'search'">
                  <div ref="peopleSearch" class="p53-people-search"><SearchField v-model="peopleQuery" label="Kdo umí…" placeholder="Kdo umí… téma, věta nebo jméno" wide /></div>
                  <p class="p53-understood" aria-live="polite"><span class="p53-muted">Rozumím:</span>
                    <span v-for="x in peopleFound.topics" :key="x.id" class="tag-chip" :data-tone="toneOf(x.category)"><AtlasIcon name="hash" :size="12" />{{ x.name }}</span>
                    <span v-if="peopleFound.meaning" class="p53-understood-item" title="Žádný název ani alias neseděl; téma našel embedding dotazu">podle významu <strong>{{ sim(peopleFound.meaning.similarity) }}</strong></span>
                    <span v-if="peopleFound.organization" class="p53-understood-item">kontext <strong>{{ peopleFound.organization }}</strong></span>
                    <span v-if="peopleFound.minLevel > 1" class="p53-understood-item">úroveň <strong>{{ peopleFound.minLevel }}+</strong></span>
                    <span v-if="!peopleFound.topics.length" class="p53-muted">žádné téma Mapy znalostí</span>
                  </p>
                  <section v-for="group in peopleResults" :key="group.topic.id" class="p53-result-group">
                    <h2>{{ group.topic.name }} <span class="p53-muted">{{ group.exact.length }} lidí přesně · {{ categoryName(group.topic.category) }}</span></h2>
                    <ul v-if="group.exact.length" class="p53-rows p53-card-list"><WhoKnowsRow v-for="(c, i) in group.exact" :key="c.person.id" :candidate="c" :active="i === 0" :show-topic="false" @open="openPerson($event, group.topic.id)" @page="goPage" /></ul>
                    <template v-if="group.near.length || group.related.length">
                      <h3 class="p53-related-head">Příbuzná témata <span class="p53-muted">{{ embeddings ? "podle embeddingu a ručních vazeb" : "jen ruční vazby (bez indexu embeddingů)" }}; lidé jsou řazení za přesnými</span></h3>
                      <p class="p53-understood">
                        <span v-for="n in group.near" :key="n.topic.id" class="p53-near" :class="{ 'is-maybe': n.similarity < RELATED }"><span class="tag-chip" :data-tone="toneOf(n.topic.category)"><AtlasIcon name="hash" :size="12" />{{ n.topic.name }}</span>{{ sim(n.similarity) }}<template v-if="n.similarity < RELATED"> · jen „možná také“</template></span>
                      </p>
                      <ul v-if="group.related.length" class="p53-rows p53-card-list"><WhoKnowsRow v-for="c in group.related" :key="c.person.id" :candidate="c" :show-topic="false" @open="openPerson($event, group.topic.id)" @page="goPage" /></ul>
                    </template>
                    <p v-if="!embeddings" class="p53-muted p53-small">Bez indexu embeddingů: jen názvy, aliasy, složený klíč a ruční vazby (je součástí oběma směry, souvisí); „GDPR souhlasy“ ani „Consent management“ se k tématu nedostanou.</p>
                  </section>
                  <EmptyState v-if="!peopleResults.length" :text="embeddings && !ai ? 'Bez AI se dotaz neposílá do embeddingu: hledá se podle názvů, aliasů a příbuzných témat. Zkuste název tématu.' : 'Zkuste téma jinými slovy, nebo jméno člověka.'" title="Nikoho jsme nenašli" icon="users" />
                </template>
                <EmptyState v-else :title="peopleViews.find(v => v.value === peopleView)!.label" text="Mapa, Matice a Adresář jsou v HTML prototypu (docs/prototypes/skills-5.3.html); tady jde o hlavní cestu: najít a oslovit člověka." icon="info" />
              </section>
            </div>

            <WorkspaceSidePanel v-model:open="dockOpen" :label="dockLabel" :tabs="dockTabs" :active-tab="dockTab" :min-width="340" :default-width="400" @update:active-tab="selectTab">
              <template v-if="!dockTabs" #header><strong>{{ dockLabel }}</strong></template>
              <div class="p53-dock">
                <template v-if="personId">
                  <button v-if="backLabel" type="button" class="p53-back" @click="personId = null"><AtlasIcon name="chevron-left" :size="15" />{{ backLabel }}</button>
                  <PersonDock :key="personId + (personTopic ?? '')" :person-id="personId" :topic-id="personTopic" @page="goPage" @space="goSpace" />
                </template>
                <template v-else-if="dockTab === 'assistant'">
                  <div v-if="ai" class="p53-assistant">
                    <form class="p53-ask" @submit.prevent="assistantAsked = true">
                      <label class="sr-only" for="p53-question">Otázka pro asistenta</label>
                      <textarea id="p53-question" v-model="question" rows="2" data-autofocus @keydown.enter.exact.prevent="assistantAsked = true" />
                      <Button type="submit" size="sm"><AtlasIcon name="arrow-up" :size="15" />Zeptat se</Button>
                    </form>
                    <template v-if="assistantAsked">
                      <p class="p53-question">{{ question }}</p>
                      <AiAnswer state="done" :sentences="assistantAnswer.sentences" :sources="assistantAnswer.sources" />
                      <h3 class="p53-dock-heading">Lidé z odpovědi</h3>
                      <ul class="p53-rows"><WhoKnowsRow v-for="c in assistantAnswer.people" :key="c.person.id" :candidate="c" compact @open="openPerson($event, aiTopic.id)" @page="goPage" /></ul>
                      <p class="p53-muted p53-small">Asistent volá atlas_find_experts (zúžené nástroje) a cituje stránky; lidé pod odpovědí jsou tytéž řádky jako bez AI, takže se odpověď dá ověřit.</p>
                    </template>
                  </div>
                  <EmptyState v-else title="Asistent je vypnutý" text="Bez AI odpoví paleta Ctrl K a obrazovka Lidé." icon="lock" />
                </template>
                <template v-else-if="dockTab === 'people' && scene === 'page'">
                  <div v-for="group in pagePeople" :key="group.topic.id" class="p53-topic-group">
                    <h3><span class="tag-chip" :data-tone="toneOf(group.topic.category)"><AtlasIcon name="hash" :size="12" />{{ group.topic.name }}</span><button type="button" class="p53-link p53-all" @click="goPeople(group.topic.name)">Všichni ({{ group.people.length }})</button></h3>
                    <ul class="p53-rows"><WhoKnowsRow v-for="c in group.people.slice(0, 3)" :key="c.person.id" :candidate="c" compact :show-topic="false" @open="openPerson($event, group.topic.id)" @page="goPage" /></ul>
                  </div>
                  <h3 class="p53-dock-heading">Na stránce pracovali</h3>
                  <ul class="p53-plain">
                    <li v-for="w in writers([pg])" :key="w.person.id"><SubjectAvatar kind="user" size="sm" :name="w.person.contact.name" :user-id="w.person.id" /><button type="button" class="p53-link p53-name" @click="openPerson(w.person.id, pg.tags[0])">{{ w.person.contact.name }}</button><span class="p53-muted">{{ w.person.contact.title }}</span></li>
                  </ul>
                </template>
                <EmptyState v-else title="Obsah stránky" text="Osnova a souvislosti beze změny." icon="list" compact />
              </div>
            </WorkspaceSidePanel>
          </div>
        </main>
      </div>

      <!-- Ovládání prototypu (není součást návrhu) -->
      <aside class="p53-controls" :class="{ 'is-closed': !controlsOpen }" aria-label="Ovládání prototypu">
        <button type="button" class="p53-controls-toggle" :aria-expanded="controlsOpen" @click="controlsOpen = !controlsOpen"><AtlasIcon name="settings" :size="14" />Prototyp 5.3</button>
        <div v-if="controlsOpen" class="p53-controls-body">
          <OptionPills v-model="scene" :options="scenes" label="Kde jsem" segmented />
          <label class="p53-switch"><Switch v-model="ai" />AI uživatele</label>
          <label class="p53-switch" title="Vypnuto = instalace nemá poskytovatele embeddingů"><Switch v-model="embeddings" />Index embeddingů</label>
          <label class="p53-switch"><Switch v-model="dark" />Tmavý</label>
          <Button size="sm" variant="outline" @click="openPalette('kdo ví něco o informovaných souhlasech')"><AtlasIcon name="arrow-right" :size="14" />Hlavní cesta</Button>
          <Button size="sm" variant="outline" @click="openPalette('Csharp')">C# → .NET</Button>
          <a class="p53-link" href="#/gallery/controls">Zpět do galerie</a>
        </div>
      </aside>
    </div>
  </Teleport>

  <!-- Hledání (Ctrl K): the application's palette dialog; „Kdo umí“ first when the text names a topic -->
  <AppDialog class="search-dialog tags-ui" title="Hledat ve wiki" size="wide" header-class="search-top" :open="paletteOpen" @close="paletteOpen = false">
    <template #header-extra>
      <div class="search-query-controls">
        <div class="omnisearch-input">
          <AtlasIcon name="search" :size="20" />
          <input v-model="query" class="p53-palette-input" autofocus :placeholder="paletteMode === 'ask' ? 'Zeptejte se wiki…' : 'Hledat ve wiki · kdo umí…'" aria-label="Hledat ve wiki" role="combobox" aria-controls="p53-results" :aria-expanded="options.length > 0" @keydown="paletteKeys" />
        </div>
      </div>
      <SearchModeSwitch :mode="paletteMode" :answer="ai" :count="options.length ? String(options.length) : null" @change="paletteMode = $event; asked = false" />
    </template>
    <div id="p53-results" class="p53-palette" role="listbox" aria-label="Výsledky">
      <template v-if="paletteMode === 'ask'">
        <AiAnswer v-if="asked && paletteAnswer" state="done" :sentences="paletteAnswer.sentences" :sources="paletteAnswer.sources" />
        <EmptyState v-else-if="asked" title="Bez podkladů" text="Na tohle téma Mapa znalostí nikoho nezná." icon="search" compact />
        <p v-else class="p53-muted p53-small">Enter položí otázku. Odpověď cituje stránky a pod ní jsou lidé, ke kterým vede.</p>
      </template>
      <section v-if="palettePeople.length" class="search-group" role="group" :aria-label="`Kdo umí ${paletteTopic!.name}`">
        <h3 class="search-group-title">Kdo umí · {{ paletteTopic!.name }}<span>{{ palettePeople.length }}</span></h3>
        <p v-if="found.organization || found.minLevel > 1" class="p53-understood p53-small"><span class="p53-muted">Rozumím:</span><span v-if="found.organization" class="p53-understood-item">kontext <strong>{{ found.organization }}</strong></span><span v-if="found.minLevel > 1" class="p53-understood-item">úroveň <strong>{{ found.minLevel }}+</strong></span></p>
        <ul class="p53-rows">
          <WhoKnowsRow v-for="c in paletteRows" :key="c.person.id" :candidate="c" :active="indexOfPerson(c.person.id) === active" role="option" :aria-selected="indexOfPerson(c.person.id) === active" @open="take(indexOfPerson($event))" @page="paletteOpen = false; goPage($event)" />
        </ul>
        <p v-if="near(paletteTopic!.id).length" class="p53-understood p53-small"><span class="p53-muted">Včetně příbuzných:</span>
          <span v-for="n in near(paletteTopic!.id)" :key="n.topic.id" class="p53-near" :class="{ 'is-maybe': n.similarity < RELATED }">{{ n.topic.name }} {{ sim(n.similarity) }}</span></p>
        <p v-if="found.meaning" class="p53-understood p53-small"><span class="p53-muted">Téma podle významu dotazu:</span><span class="p53-understood-item">{{ found.meaning.topic.name }} <strong>{{ sim(found.meaning.similarity) }}</strong></span></p>
        <button type="button" class="p53-link p53-all" @click="goPeople(query)">Všichni, kdo umí {{ paletteTopic!.name }} ({{ palettePeople.length }}) na obrazovce Lidé →</button>
      </section>
      <section v-if="byName.length" class="search-group" role="group" aria-label="Kontakty">
        <h3 class="search-group-title">Kontakty<span>{{ byName.length }}</span></h3>
        <ul class="p53-rows">
          <li v-for="p in byName" :key="p.id" class="p53-name-row" :class="{ 'is-active': indexOfPerson(p.id) === active }" role="option" :aria-selected="indexOfPerson(p.id) === active">
            <SubjectAvatar kind="user" size="sm" :name="p.contact.name" :user-id="p.id" /><button type="button" class="p53-link p53-name" @click="take(indexOfPerson(p.id))">{{ p.contact.name }}</button><span class="p53-muted">{{ p.contact.title }} · {{ p.contact.organization }}</span>
          </li>
        </ul>
      </section>
      <section v-if="palettePages.length && paletteMode === 'pages'" class="search-group" role="group" aria-label="Stránky">
        <h3 class="search-group-title">Stránky<span>{{ palettePages.length }}</span></h3>
        <a v-for="item in palettePages" :key="item.id" href="#" class="search-result" :class="{ active: indexOfPage(item.id) === active }" role="option" :aria-selected="indexOfPage(item.id) === active" @click.prevent="take(indexOfPage(item.id))">
          <span class="space-icon" data-color="slate"><AtlasIcon name="page" :size="18" /></span>
          <span class="search-result-main"><span class="search-result-head"><strong class="search-result-title">{{ item.title }}</strong><span class="search-result-when">{{ item.changed }}</span></span>
            <small class="search-result-meta"><span class="search-result-context"><i class="search-space-dot" :data-color="space(item.spaceId).color" aria-hidden="true" />{{ space(item.spaceId).name }}</span></small></span>
        </a>
      </section>
      <EmptyState v-if="query.trim() && !options.length && paletteMode === 'pages'" title="Nic jsme nenašli" text="Zkuste jiné slovo nebo téma." icon="search" compact />
      <p v-if="!query.trim()" class="p53-muted p53-small">Napište téma („informované souhlasy“), větu („kdo ví něco o eReceptu“) nebo jméno. ↑ ↓ výběr · Enter otevře · Esc zavře.</p>
    </div>
  </AppDialog>
</template>

<style scoped>
/* Full window over the gallery, like the application: the shell's own classes do the rest. */
.p53-root { position: fixed; inset: 0; z-index: 40; overflow: auto; background: var(--canvas); color: var(--text); font-family: "DM Sans", system-ui, sans-serif; font-size: 14px; }
.p53-shell { min-height: 100dvh; }
.p53-new { margin-left: auto; padding: 0 6px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-size: 10.5px; font-weight: 700; }
.p53-space-list { display: grid; gap: 2px; margin: 0; padding: 0 0 8px; list-style: none; }
.p53-space-list .nav-link { width: 100%; justify-content: flex-start; gap: 9px; }
.p53-bar-actions { display: flex; gap: 4px; margin-left: auto; padding-right: 8px; }
.p53-content { padding: 32px clamp(16px, 4cqi, 48px) 96px; }
.p53-page { max-width: var(--atlas-page-max, 1120px); margin: 0 auto; display: grid; gap: 16px; align-content: start; }
.p53-page h1 { margin: 0; font-size: 30px; letter-spacing: -.01em; }
.p53-page h2 { margin: 8px 0 0; font-size: 17px; }
.p53-lead { margin: 0; color: var(--muted); max-width: 70ch; }
.p53-try { display: flex; flex-wrap: wrap; gap: 8px; }
.p53-chip-button { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border: 1px dashed var(--line); border-radius: 999px; background: transparent; color: var(--muted); font-size: 13px; transition: color var(--atlas-motion-fast) var(--atlas-ease-out), border-color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .p53-chip-button:hover { color: var(--text); border-color: var(--accent); } }
.p53-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
.p53-card { padding: 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.p53-card h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; font-size: 15px; }
.p53-card p { margin: 0; color: var(--muted); font-size: 13.5px; }
.p53-article { max-width: 760px; }
.p53-article p { margin: 0; line-height: 1.7; }
.p53-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.p53-tag { cursor: pointer; }
.p53-hint { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-radius: var(--atlas-radius-md); background: var(--accent-soft); color: var(--text); font-size: 13px; }
.p53-space-head { display: flex; align-items: center; gap: 14px; }
.p53-space-head .space-icon { width: 48px; height: 48px; border-radius: 12px; }
.p53-space-head h1 { font-size: 26px; }
.p53-space-head p { margin: 2px 0 0; }
.p53-space-people { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 24px; align-items: start; }
@container workspace-content (max-width: 820px) { .p53-space-people { grid-template-columns: minmax(0, 1fr); } }
.p53-space-people aside { display: grid; gap: 8px; padding: 14px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px); background: var(--surface); }
.p53-space-people aside h2 { margin: 4px 0 0; font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
.p53-topic-group { display: grid; gap: 4px; margin-bottom: 14px; }
.p53-topic-group h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 6px 0 0; font-size: 13px; font-weight: 500; }
.p53-all { margin-left: auto; font-size: 13px; }
.p53-rows { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.p53-card-list { padding: 4px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.p53-plain { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.p53-plain li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; font-size: 13.5px; }
.p53-pages li { grid-template-columns: auto minmax(0, 1fr) auto; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); }
.p53-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--text); }
.p53-people-search { max-width: 760px; }
.p53-understood { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 13px; }
.p53-understood-item { padding: 1px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); }
.p53-result-group { display: grid; gap: 8px; }
.p53-related-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin: 8px 0 0; font-size: 14px; }
.p53-near { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.p53-near.is-maybe { opacity: .7; }
.p53-result-group h2 { display: flex; align-items: baseline; gap: 10px; }
.p53-muted { color: var(--muted); font-size: 12.5px; font-weight: 400; }
.p53-small { font-size: 12.5px; margin: 0; }
.p53-link { padding: 0; border: 0; background: none; color: var(--accent); text-align: left; }
@media (hover: hover) and (pointer: fine) { .p53-link:hover { text-decoration: underline; text-underline-offset: 3px; } }
.p53-dock { display: grid; gap: 10px; padding: 12px 12px 24px; align-content: start; }
.p53-dock-heading { margin: 10px 4px 0; font-size: 12px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.p53-back { display: inline-flex; align-items: center; gap: 4px; justify-self: start; padding: 4px 8px; border: 0; border-radius: 7px; background: none; color: var(--accent); font-size: 13px; font-weight: 600; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .p53-back:hover { background: var(--state-hover-bg); } }
.p53-assistant { display: grid; gap: 12px; }
.p53-ask { display: grid; gap: 8px; }
.p53-ask textarea { width: 100%; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); color: var(--text); resize: vertical; font: inherit; }
.p53-ask [data-slot="button"] { justify-self: end; }
.p53-question { justify-self: end; max-width: 85%; margin: 0; padding: 8px 12px; border-radius: 12px 12px 4px 12px; background: var(--accent-soft); font-size: 13.5px; }
.p53-palette { display: grid; gap: 10px; padding: 4px 16px 16px; }
.p53-palette-input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text); font-size: 17px; }
.p53-name-row { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: center; gap: 10px; padding: 8px 12px; border-radius: var(--atlas-radius-md); }
.p53-name-row.is-active { background: var(--state-active-row-bg); box-shadow: var(--state-active-row-mark); }
.p53-controls { position: fixed; right: 16px; bottom: 16px; z-index: 45; display: grid; gap: 8px; justify-items: end; max-width: calc(100vw - 32px); }
.p53-controls-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 0; border-radius: 999px; background: var(--text); color: var(--canvas); font-size: 12px; font-weight: 700; box-shadow: var(--refresh-card-shadow); }
.p53-controls-body { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); box-shadow: var(--shadow-modal, var(--refresh-card-shadow)); animation: st-rise-in var(--atlas-motion-base) var(--atlas-ease-out); }
.p53-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
@media (max-width: 760px) { .p53-controls-body .p53-link { display: none; } }
</style>
