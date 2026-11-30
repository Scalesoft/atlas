<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { foldText } from "../../../../lib/foldText";
import { useGalleryMotion } from "../../galleryMotion";
import AtlasIcon from "../../../AtlasIcon.vue";
import AtlasBrandLogo from "../../../AtlasBrandLogo.vue";
import AppDialog from "../../../AppDialog.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import SearchModeSwitch from "../../../search/SearchModeSwitch.vue";
import EmptyState from "../../../settings/EmptyState.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import SearchField from "../../../settings/SearchField.vue";
import SettingsTabs from "../../../settings/SettingsTabs.vue";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { useToast } from "../../../../composables/useToast";
import { orderSearchGroups } from "../../../../searchGroupOrder";
import { CATEGORIES, LEVELS, LEVEL_HINTS, MAYBE, PAGES, PEOPLE, RELATED, SPACES, candidates, clusters, neighbours, page, peopleByName, peopleCount as people, similarityText as sim, space, understand, type Candidate, type CategoryId, type Page } from "./data";
import { toneOf } from "./tones";
import PersonDock from "./PersonDock.vue";
import WhoKnowsRow from "./WhoKnowsRow.vue";

/**
 * Prototyp 5.3 „Lidé a znalosti“ (docs/atlas-5.3-plan.md): record who knows what, find them, contact them — the smallest version.
 * People who know a topic are one more result group of the ordinary search (Ctrl K), ordered like the other groups; the screen is
 * Knihovna → Lidé; a person opens in the dock. The shell is drawn with the application's classes (shell.css); the dock, the palette
 * dialog and its modes, the contact card and the skill bars are the real components over local data; nothing is fetched or stored.
 */
type Scene = "home" | "people";
const scene = ref<Scene>("home");
const scenes = [{ value: "home", label: "Domů", icon: "home" }, { value: "people", label: "Knihovna · Lidé", icon: "users" }];
const ai = ref(true);
/** The installation's embedding index (plan § 3): off = no embedding provider configured, text and hand-made relations only. */
const embeddings = ref(true);
/** Related topics are an installation property and stay on with the reader's AI off; only embedding the reader's query needs AI on. */
const meaningOn = computed(() => embeddings.value && ai.value);
const near = (topicId: string) => (embeddings.value ? neighbours(topicId, MAYBE) : []);
const dark = ref(false);
const sidebarOpen = ref(false);
const controlsOpen = ref(true);
const toaster = useToast();
/** The gallery's „Zpomalit 3×“ and „Omezený pohyb“: the prototype covers the gallery header, so its own controls carry them too (same state). */
const { slow: motionSlow, reduced: motionReduced, systemReduced } = useGalleryMotion();
const libraryTabs = [{ id: "spaces", label: "Prostory", icon: "book", href: "#" }, { id: "recent", label: "Nedávné", icon: "clock", href: "#" }, { id: "favorites", label: "Oblíbené", icon: "star", href: "#" }, { id: "people", label: "Lidé", icon: "users", href: "#" }];

// ---- the person dock
const dockOpen = ref(false);
const dockPerson = ref<{ personId: string; topicId?: string; contextId?: string } | null>(null);
function openPerson(personId: string, topicId?: string, contextId?: string) { dockPerson.value = { personId, topicId, contextId }; dockOpen.value = true; }
const dock = ref<InstanceType<typeof WorkspaceSidePanel>>();
/** The dock leaves focus to a modal that is still closing; once the palette has restored its opener, the person taken there gets it. */
let personFromPalette = false;
function paletteClosed() {
  if (!personFromPalette || !dockOpen.value) return;
  personFromPalette = false;
  dock.value?.rememberOpener();
  document.querySelector<HTMLElement>(".p53-person [data-autofocus]")?.focus({ preventScroll: true });
}

// ---- Ctrl K: people who know the topic are one more group of the ordinary results, ordered like the others (searchGroupOrder)
const paletteOpen = ref(false);
const query = ref("");
const mode = ref<"pages" | "ask" | "commands">("pages");
const active = ref(0);
const found = computed(() => understand(query.value, meaningOn.value));
const paletteTopic = computed(() => found.value.topics[0]);
const palettePeople = computed(() => (paletteTopic.value ? candidates(paletteTopic.value.id, { minLevel: found.value.minLevel, organization: found.value.organization, related: embeddings.value, context: found.value.context?.id }) : []));
type Row = { kind: "person"; candidate: Candidate; title: string } | { kind: "contact"; id: string; title: string; detail: string } | { kind: "page"; page: Page; title: string };
interface Group { kind: string; title: string; items: Row[]; total: number }
const groups = computed<Group[]>(() => {
  const q = foldText(query.value).trim();
  if (!q || mode.value !== "pages") return [];
  const list: Group[] = [];
  // Three rows like any group: the best exact ones, a related one only when fewer than three know the topic itself.
  if (paletteTopic.value && palettePeople.value.length) {
    const exact = palettePeople.value.filter(c => c.tier === 1), rows = [...exact, ...palettePeople.value.filter(c => c.tier === 2)].slice(0, 3);
    list.push({ kind: "skills", title: `Znalosti · ${paletteTopic.value.name}${found.value.context ? ` · ${found.value.context.name}` : ""}`, total: palettePeople.value.length, items: rows.map(c => ({ kind: "person", candidate: c, title: paletteTopic.value!.name })) });
  }
  const pages = PAGES.filter(p => (paletteTopic.value && p.tags.includes(paletteTopic.value.id)) || foldText(p.title).includes(q));
  if (pages.length) list.push({ kind: "pages", title: "Stránky", total: pages.length, items: pages.map(p => ({ kind: "page", page: p, title: p.title })) });
  const contacts = PEOPLE.filter(p => foldText(`${p.contact.name} ${p.contact.organization}`).split(/\s+/).some(w => w.startsWith(q.split(/\s+/)[0]!)));
  if (contacts.length) list.push({ kind: "contacts", title: "Kontakty", total: contacts.length, items: contacts.map(p => ({ kind: "contact", id: p.id, title: p.contact.name, detail: `${p.contact.title} · ${p.contact.organization}` })) });
  return orderSearchGroups(list, query.value);
});
/** „Příbuzná témata“ under the group: only neighbours whose people are found (≥ 0,80); a mere topic suggestion is not listed here. */
const paletteNear = computed(() => (paletteTopic.value ? near(paletteTopic.value.id).filter(n => n.similarity >= RELATED) : []));
const rows = computed(() => groups.value.flatMap(g => g.items));
watch([query, mode], () => { active.value = 0; });
const optionId = (index: number) => `p53-option-${index}`;
watch(active, async (index) => { await nextTick(); document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" }); });
function openPalette(text = "") { query.value = text; mode.value = "pages"; paletteOpen.value = true; sidebarOpen.value = false; }
function take(row: Row | undefined = rows.value[active.value]) {
  if (!row) return;
  paletteOpen.value = false;
  personFromPalette = row.kind !== "page";
  if (row.kind === "person") openPerson(row.candidate.person.id, paletteTopic.value?.id, found.value.context?.id);
  else if (row.kind === "contact") openPerson(row.id);
  else openPage(row.page.id);
}
const openPage = (pageId: string) => toaster.success(`Otevře stránku „${page(pageId).title}“ (beze změny)`);
function paletteKeys(event: KeyboardEvent) {
  const count = Math.max(1, rows.value.length);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); active.value = (active.value + (event.key === "ArrowDown" ? 1 : -1) + count) % count; }
  else if (event.key === "Enter" && mode.value === "pages") { event.preventDefault(); take(); }
}
const indexOf = (row: Row) => rows.value.indexOf(row);

// ---- Knihovna → Lidé
// One field, no views: empty = knowledge clusters by category (the map), a topic = people who know it, a name = the person (the directory).
const peopleQuery = ref("");
const clusterList = clusters();
const mostPeople = Math.max(...clusterList.flatMap(c => c.topics.map(x => x.people)));
const peopleFound = computed(() => understand(peopleQuery.value, meaningOn.value));
const peopleResults = computed(() => peopleFound.value.topics.map(x => {
  const people = candidates(x.id, { minLevel: peopleFound.value.minLevel, organization: peopleFound.value.organization, related: embeddings.value, context: peopleFound.value.context?.id });
  return { topic: x, exact: people.filter(c => c.tier === 1), related: people.filter(c => c.tier === 2), near: near(x.id) };
}));
const byName = computed(() => (peopleFound.value.topics.length ? [] : peopleByName(peopleQuery.value)));
/** One preselected result for the whole screen (not one per group); Enter in the field opens it (useSearchKeys contract). */
const firstFound = computed(() => peopleResults.value[0]?.exact[0] ?? peopleResults.value[0]?.related[0] ?? byName.value[0]);
function openFirst() {
  const c = firstFound.value;
  if (c) openPerson(c.person.id, byName.value.includes(c) ? undefined : c.topic.id, byName.value.includes(c) ? undefined : peopleFound.value.context?.id);
}
function goPeople(text?: string) {
  if (text !== undefined) peopleQuery.value = text;
  scene.value = "people"; paletteOpen.value = false; sidebarOpen.value = false;
}
function tabClick(event: MouseEvent) { const tab = (event.target as Element).closest<HTMLElement>("[data-tab]"); if (!tab) return; event.preventDefault(); if (tab.dataset.tab !== "people") toaster.success("Ostatní záložky Knihovny beze změny"); }
watch(scene, () => { sidebarOpen.value = false; });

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
const categoryName = (id: CategoryId) => CATEGORIES[id];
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
            <button class="search-launch" data-p53-search @click="openPalette()"><AtlasIcon name="search" /><span>Hledat ve wiki</span><kbd>Ctrl K</kbd></button>
          </div>
          <nav class="sidebar-primary" aria-label="Knihovna">
            <button class="nav-link sidebar-library" :class="{ active: scene === 'people' }" :aria-current="scene === 'people' ? 'page' : undefined" data-p53-library @click="goPeople()"><AtlasIcon name="book" />Knihovna</button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="user" />Můj prostor</button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="megaphone" />Oznámení</button>
            <button class="nav-link sidebar-library-tab"><AtlasIcon name="clock" />Nedávné</button>
          </nav>
          <nav class="sidebar-spaces" aria-labelledby="p53-spaces">
            <div class="nav-section sidebar-spaces-heading"><h2 id="p53-spaces">Připnuté prostory</h2></div>
            <ul class="p53-space-list">
              <li v-for="item in SPACES" :key="item.id"><button class="nav-link"><span class="space-icon" :data-color="item.color"><AtlasIcon :name="item.icon" :size="14" /></span>{{ item.name }}</button></li>
            </ul>
          </nav>
          <div class="account"><button class="profile-launch"><SubjectAvatar class="avatar" kind="user" name="Jana Dvořáková" user-id="jana" /><span>Jana Dvořáková<small>Profil a vzhled</small></span></button></div>
        </aside>

        <main class="workspace tags-ui" aria-label="Prototyp: pracovní plocha" tabindex="-1" :inert="sidebarOpen">
          <header class="workspace-bar">
            <div class="breadcrumbs">
              <Button variant="ghost" size="icon-sm" class="mobile-menu text-muted-foreground" aria-label="Zobrazit menu" aria-controls="p53-navigation" :aria-expanded="sidebarOpen" @click="sidebarOpen = true"><AtlasIcon name="menu" /></Button>
              <nav class="breadcrumb-trail" aria-label="Drobečková navigace"><ol>
                <li><a class="breadcrumb-space breadcrumb-root" href="#" @click.prevent="scene = 'home'">Atlas ukázka</a></li>
                <li v-if="scene === 'people'"><span class="breadcrumb-separator" aria-hidden="true">/</span><span class="breadcrumb-title" aria-current="page">Knihovna</span></li>
              </ol></nav>
            </div>
          </header>

          <div class="workspace-body">
            <div class="workspace-content p53-content">
              <section v-if="scene === 'home'" class="p53-page atlas-view-enter">
                <h1>Domů</h1>
                <p class="p53-lead">Domovská stránka se nemění. Osoby podle znalostí vyhledává hledání <kbd>Ctrl K</kbd>: zadejte téma.</p>
                <p class="p53-muted p53-small">Příklady dotazů:</p>
                <div class="p53-try">
                  <button v-for="text in ['informované souhlasy', 'informované souhlasy v Orionu', 'informované souhlasy v Portálu pacienta', 'Csharp', 'souhlas se zpracováním údajů', 'Pavel']" :key="text" type="button" class="p53-chip-button" @click="openPalette(text)"><AtlasIcon name="search" :size="13" />{{ text }}</button>
                </div>
                <p class="p53-muted p53-small">Úplné výsledky, shluky znalostí a adresář: <button type="button" class="p53-link" @click="goPeople()">Knihovna → Lidé</button>.</p>
              </section>

              <section v-else class="p53-page atlas-view-enter">
                <h1>Knihovna</h1>
                <div @click="tabClick"><SettingsTabs :options="libraryTabs" model-value="people" label="Knihovna" /></div>
                <div ref="peopleSearch" class="p53-people-search"><SearchField v-model="peopleQuery" label="Hledat podle znalostí" placeholder="Téma, jméno nebo organizace" wide @keydown.enter.prevent="openFirst" /></div>
                <Transition name="p53-swap" mode="out-in">
                <div v-if="!peopleQuery.trim()" key="clusters" class="p53-clusters atlas-stagger" aria-label="Znalosti podle kategorií">
                  <section v-for="c in clusterList" :key="c.category" class="p53-cluster" :data-tone="toneOf(c.category)" :aria-labelledby="`p53-cluster-${c.category}`">
                    <h2 :id="`p53-cluster-${c.category}`"><span class="p53-cluster-dot" aria-hidden="true" />{{ categoryName(c.category) }}<span class="p53-muted">{{ people(c.people) }}</span></h2>
                    <ul class="p53-cluster-topics">
                      <li v-for="x in c.topics" :key="x.topic.id"><button type="button" class="p53-cluster-topic" :style="{ '--share': x.people / mostPeople }" :title="`${x.topic.name}: ${people(x.people)}`" @click="peopleQuery = x.topic.name">{{ x.topic.name }}<span class="p53-cluster-count">{{ x.people }}</span></button></li>
                    </ul>
                  </section>
                </div>
                <TransitionGroup v-else key="results" tag="div" name="p53-list" class="p53-results atlas-stagger">
                  <p v-if="peopleResults.length && (peopleFound.meaning || peopleFound.organization || peopleFound.minLevel > 1)" key="understood" class="p53-understood" aria-live="polite"><span class="p53-muted">Hledané téma:</span>
                    <span v-if="peopleFound.meaning" class="p53-understood-item" title="Žádný název ani alias neodpovídá; téma určeno podle významu dotazu">shoda podle významu <strong>{{ sim(peopleFound.meaning.similarity) }}</strong></span>
                    <span v-if="peopleFound.organization" class="p53-understood-item">Organizace: <strong>{{ peopleFound.organization }}</strong></span>
                    <span v-if="peopleFound.minLevel > 1" class="p53-understood-item">Úroveň: <strong>{{ peopleFound.minLevel }}+</strong></span>
                  </p>
                  <section v-for="group in peopleResults" :key="group.topic.id" class="p53-result-group">
                    <h2><span class="tag-chip" :data-tone="toneOf(group.topic.category)"><AtlasIcon name="hash" :size="12" />{{ group.topic.name }}</span><span v-if="peopleFound.context" class="tag-chip" :data-tone="toneOf(peopleFound.context.category)" title="Produkt, ve kterém je znalost hledána">{{ peopleFound.context.name }}</span><span class="p53-muted">{{ people(group.exact.length) }} · {{ categoryName(group.topic.category) }}<template v-if="peopleFound.context"> · v produktu nejdřív</template></span></h2>
                    <TransitionGroup v-if="group.exact.length" tag="ul" name="p53-list" class="p53-rows p53-card-list atlas-stagger"><WhoKnowsRow v-for="c in group.exact" :key="c.person.id" :candidate="c" :active="c === firstFound" :show-topic="false" @open="openPerson($event, group.topic.id, peopleFound.context?.id)" /></TransitionGroup>
                    <template v-if="group.near.length || group.related.length">
                      <h3 class="p53-related-head">Příbuzná témata <span class="p53-muted">{{ embeddings ? "Témata blízká významem a ručně propojená témata." : "Pouze ručně propojená témata; příbuznost podle významu není k dispozici." }} Řazeno za přesnou shodou.</span></h3>
                      <p class="p53-understood">
                        <span v-for="n in group.near" :key="n.topic.id" class="p53-near" :class="{ 'is-maybe': n.similarity < RELATED }"><button type="button" class="tag-chip" :data-tone="toneOf(n.topic.category)" @click="peopleQuery = n.topic.name"><AtlasIcon name="hash" :size="12" />{{ n.topic.name }}</button>{{ sim(n.similarity) }}<template v-if="n.similarity < RELATED"> · pouze návrh tématu</template></span>
                      </p>
                      <TransitionGroup v-if="group.related.length" tag="ul" name="p53-list" class="p53-rows p53-card-list atlas-stagger"><WhoKnowsRow v-for="c in group.related" :key="c.person.id" :candidate="c" :active="c === firstFound" :show-topic="false" @open="openPerson($event, group.topic.id, peopleFound.context?.id)" /></TransitionGroup>
                    </template>
                  </section>
                  <section v-if="byName.length" key="by-name" class="p53-result-group">
                    <h2>Osoby <span class="p53-muted">{{ people(byName.length) }} · podle jména, funkce nebo organizace</span></h2>
                    <TransitionGroup tag="ul" name="p53-list" class="p53-rows p53-card-list atlas-stagger"><WhoKnowsRow v-for="c in byName" :key="c.person.id" :candidate="c" :active="c === firstFound" :show-topic="false" @open="openPerson($event)" /></TransitionGroup>
                  </section>
                  <EmptyState v-if="!peopleResults.length && !byName.length" key="empty" title="Žádné výsledky" :text="embeddings && !ai ? 'Bez AI se dotaz nevyhodnocuje podle významu. Zadejte název tématu nebo jméno.' : 'Zadejte jiný název tématu nebo jméno.'" icon="users" />
                </TransitionGroup>
                </Transition>
                <p class="p53-muted p53-small">Úroveň 1–5 (popisek teček): {{ LEVELS.map((l, i) => `${i + 1} ${l} – ${LEVEL_HINTS[i]}`).join(" · ") }}.</p>
              </section>
            </div>

            <WorkspaceSidePanel ref="dock" v-model:open="dockOpen" label="Osoba" :min-width="340" :default-width="400">
              <template #header><strong>Osoba</strong></template>
              <PersonDock v-if="dockPerson" :key="dockPerson.personId + (dockPerson.topicId ?? '') + (dockPerson.contextId ?? '')" :person-id="dockPerson.personId" :topic-id="dockPerson.topicId" :context-id="dockPerson.contextId" @page="openPage" />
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
          <label class="p53-switch"><Switch v-model="dark" />Tmavý vzhled</label>
          <label class="p53-switch"><Switch v-model="motionSlow" />Zpomalit 3×</label>
          <label class="p53-switch"><Switch v-model="motionReduced" :disabled="systemReduced" />Omezený pohyb</label>
          <Button size="sm" variant="outline" @click="openPalette('informované souhlasy v Orionu')"><AtlasIcon name="arrow-right" :size="14" />Hlavní cesta</Button>
          <Button size="sm" variant="outline" @click="openPalette('Csharp')">C# → .NET</Button>
          <Button size="sm" variant="outline" @click="goPeople('informované souhlasy v Portálu pacienta')">Téma v produktu</Button>
          <a class="p53-link" href="#/gallery/controls">Zpět do galerie</a>
        </div>
      </aside>
    </div>
  </Teleport>

  <!-- Hledání (Ctrl K): the application's palette; people who know the topic are one more compact group -->
  <AppDialog class="search-dialog tags-ui" title="Hledat ve wiki" size="wide" header-class="search-top" :open="paletteOpen" @close="paletteOpen = false" @closed="paletteClosed">
    <template #header-extra>
      <div class="search-query-controls">
        <div class="omnisearch-input">
          <AtlasIcon name="search" :size="20" />
          <input v-model="query" class="p53-palette-input" autofocus placeholder="Hledat ve wiki" aria-label="Hledat ve wiki" role="combobox" aria-controls="p53-results" :aria-expanded="rows.length > 0" :aria-activedescendant="rows.length ? optionId(active) : undefined" @keydown="paletteKeys" />
        </div>
      </div>
      <SearchModeSwitch :mode="mode" :answer="ai" :count="rows.length ? String(rows.length) : null" @change="mode = $event" />
    </template>
    <div id="p53-results" class="p53-palette" role="listbox" aria-label="Výsledky">
      <p v-if="mode !== 'pages'" class="p53-muted p53-small">{{ mode === 'ask' ? 'Režim Zeptat se: beze změny.' : 'Režim Příkazy: beze změny.' }}</p>
      <section v-for="group in groups" :key="group.kind" class="search-group" role="group" :aria-label="group.title" :data-kind="group.kind">
        <h3 class="search-group-title">{{ group.title }}<span>{{ group.total }}</span></h3>
        <template v-if="group.kind === 'skills'">
          <ul class="p53-rows" role="presentation">
            <template v-for="row in group.items" :key="row.kind === 'person' ? row.candidate.person.id : row.title">
              <WhoKnowsRow v-if="row.kind === 'person'" :id="optionId(indexOf(row))" :candidate="row.candidate" dense :show-topic="false"
                :active="indexOf(row) === active" role="option" :aria-selected="indexOf(row) === active" @pointermove="active = indexOf(row)" @open="take(row)" />
            </template>
          </ul>
          <p v-if="found.meaning || paletteNear.length" class="p53-understood p53-small">
            <span v-if="found.meaning" class="p53-understood-item">Téma podle významu dotazu: {{ found.meaning.topic.name }} <strong>{{ sim(found.meaning.similarity) }}</strong></span>
            <span v-if="paletteNear.length" class="p53-muted">Příbuzná témata: {{ paletteNear.map(n => `${n.topic.name} ${sim(n.similarity)}`).join(" · ") }}</span>
          </p>
          <button v-if="group.total > group.items.length" type="button" class="p53-link p53-all" @click="goPeople(query)">Zobrazit všechny výsledky ({{ group.total }})</button>
        </template>
        <template v-else>
          <!-- Contacts and pages are the palette's own result rows (command-palette.css), as in the application. -->
          <a v-for="row in group.items" :id="optionId(indexOf(row))" :key="row.title" href="#" class="search-result" :class="{ active: indexOf(row) === active }" role="option" :aria-selected="indexOf(row) === active" @pointermove="active = indexOf(row)" @click.prevent="take(row)">
            <template v-if="row.kind === 'contact'">
              <span class="space-icon" data-color="green"><AtlasIcon name="users" :size="18" /></span>
              <span class="search-result-main"><span class="search-result-head"><strong class="search-result-title" :title="row.title">{{ row.title }}</strong></span><small class="search-result-meta"><span class="search-result-context" :title="row.detail">{{ row.detail }}</span></small></span>
            </template>
            <template v-else-if="row.kind === 'page'">
              <span class="space-icon" data-color="slate"><AtlasIcon name="page" :size="18" /></span>
              <span class="search-result-main"><span class="search-result-head"><strong class="search-result-title" :title="row.title">{{ row.title }}</strong><span class="search-result-when">{{ row.page.changed }}</span></span>
                <small class="search-result-meta"><span class="search-result-context"><i class="search-space-dot" :data-color="space(row.page.spaceId).color" aria-hidden="true" />{{ space(row.page.spaceId).name }}</span></small></span>
            </template>
          </a>
        </template>
      </section>
      <EmptyState v-if="mode === 'pages' && query.trim() && !rows.length" title="Žádné výsledky" icon="search" compact />
      <p v-if="mode === 'pages' && !query.trim()" class="p53-muted p53-small">Hledá stránky, tabule a kontakty. Dotaz na téma zobrazí také osoby se znalostí tématu.</p>
    </div>
  </AppDialog>
</template>

<style scoped>
/* Full window over the gallery, like the application: the shell's own classes do the rest. */
.p53-root { position: fixed; inset: 0; z-index: 40; overflow: auto; background: var(--canvas); color: var(--text); font-family: "DM Sans", system-ui, sans-serif; font-size: 14px; }
.p53-shell { min-height: 100dvh; }
.p53-space-list { display: grid; gap: 2px; margin: 0; padding: 0 0 8px; list-style: none; }
.p53-space-list .nav-link { width: 100%; justify-content: flex-start; gap: 9px; }
.p53-content { padding: 32px var(--atlas-page-gutter) 96px; }
.p53-page { max-width: var(--atlas-page-max); margin: 0 auto; display: grid; gap: 16px; align-content: start; }
.p53-page h1 { margin: 0; font-size: 30px; letter-spacing: -.01em; }
.p53-page h2 { margin: 8px 0 0; font-size: 17px; }
.p53-lead { margin: 0; color: var(--muted); max-width: 70ch; }
.p53-try { display: flex; flex-wrap: wrap; gap: 8px; }
.p53-chip-button { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border: 1px dashed var(--line); border-radius: 999px; background: transparent; color: var(--muted); font-size: 13px; transition: color var(--atlas-motion-fast) var(--atlas-ease-out), border-color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .p53-chip-button:hover { color: var(--text); border-color: var(--accent); } }
.p53-all { margin-left: auto; font-size: 13px; }
.p53-rows { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.p53-card-list { position: relative; padding: 4px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.p53-people-search { max-width: 760px; }
.p53-understood { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 13px; }
.p53-understood-item { padding: 1px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); }
.p53-results { position: relative; display: grid; gap: 16px; }
/* Results follow the query: entering groups and rows rise and fade (.atlas-stagger, first eight 40 ms apart), leaving ones fade out of the
   flow while the rest glide into place; under reduced motion the tokens leave only the fades. The map and the results cross over the same way. */
.p53-swap-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-out) both; }
.atlas-stagger > .p53-list-leave-active { position: absolute; inset-inline: 0; pointer-events: none; animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-out) both; }
.p53-list-move { transition: transform var(--atlas-motion-base) var(--atlas-ease-out); }
@media (prefers-reduced-motion: reduce) { .p53-list-move { transition-property: opacity; } }
[data-atlas-reduced-motion] .p53-list-move { transition-property: opacity; }
.p53-result-group { display: grid; gap: 8px; }
.p53-related-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin: 8px 0 0; font-size: 14px; }
.p53-near { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.p53-near.is-maybe { opacity: .7; }
.p53-result-group h2 { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
/* Knowledge clusters: one card per category in its tag tone; a topic's tint deepens with the number of people who know it. */
.p53-clusters { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 12px; align-items: start; }
.p53-cluster { display: grid; gap: 10px; padding: 14px 16px 16px; border: 1px solid color-mix(in srgb, var(--tag-ink) 28%, var(--line)); border-top: 3px solid var(--tag-ink); border-radius: var(--atlas-radius-lg, 14px); background: color-mix(in srgb, var(--tag-ink) 5%, var(--surface)); }
.p53-cluster h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; color: var(--tag-ink); }
.p53-cluster h2 .p53-muted { margin-left: auto; }
.p53-cluster-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--tag-ink); }
.p53-cluster-topics { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.p53-cluster-topic { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 4px 3px 10px; border: 1px solid color-mix(in srgb, var(--tag-ink) 30%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--tag-ink) calc(6% + var(--share) * 22%), var(--surface)); color: var(--text); font-size: 13px; font-weight: 550; transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.p53-cluster-topic:active { scale: var(--atlas-press); }
@media (hover: hover) and (pointer: fine) { .p53-cluster-topic:hover { border-color: var(--tag-ink); box-shadow: var(--st-hover-shadow, var(--refresh-card-shadow-hover)); } }
.p53-cluster-count { min-width: 20px; padding: 0 6px; border-radius: 999px; background: var(--tag-ink); color: var(--surface); font-size: 11.5px; font-weight: 700; text-align: center; font-variant-numeric: tabular-nums; }
.p53-near .tag-chip { border: 0; cursor: pointer; }
.p53-muted { color: var(--muted); font-size: 12.5px; font-weight: 400; }
.p53-small { font-size: 12.5px; margin: 0; }
.p53-link { padding: 0; border: 0; background: none; color: var(--accent); text-align: left; }
@media (hover: hover) and (pointer: fine) { .p53-link:hover { text-decoration: underline; text-underline-offset: 3px; } }
.p53-palette { display: grid; gap: 10px; padding: 4px 16px 16px; }
.p53-palette-input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text); font-size: 17px; }
.p53-controls { position: fixed; right: 16px; bottom: 16px; z-index: 45; display: grid; gap: 8px; justify-items: end; max-width: calc(100vw - 32px); }
.p53-controls-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 0; border-radius: 999px; background: var(--text); color: var(--canvas); font-size: 12px; font-weight: 700; box-shadow: var(--refresh-card-shadow); }
.p53-controls-body { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); box-shadow: var(--shadow-modal, var(--refresh-card-shadow)); animation: st-rise-in var(--atlas-motion-base) var(--atlas-ease-out); }
.p53-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
@media (max-width: 760px) { .p53-controls-body .p53-link { display: none; } }
</style>
