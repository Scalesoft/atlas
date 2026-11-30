<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ActionDisclosure from "../../../ActionDisclosure.vue";
import ActionDisclosureItem from "../../../ActionDisclosureItem.vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import AtlasBrandLogo from "../../../AtlasBrandLogo.vue";
import AppDialog from "../../../AppDialog.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import AiAnswer from "../../../ai/AiAnswer.vue";
import AiGlyph from "../../../ai/AiGlyph.vue";
import EmptyState from "../../../settings/EmptyState.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import SearchField from "../../../settings/SearchField.vue";
import SettingsTabs from "../../../settings/SettingsTabs.vue";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { useToast } from "../../../../composables/useToast";
import type { AiSentenceView, AiSourceView } from "../../../../ai/assistantApi";
import { CATEGORIES, LEVELS, LEVEL_HINTS, MAYBE, PAGES, PEOPLE, RELATED, SPACES, candidates, fold, neighbours, page as findPage, pagesOf, person, space, topic, understand, type Candidate, type CategoryId } from "./data";
import { toneOf } from "./tones";
import PersonDock from "./PersonDock.vue";
import WhoKnowsRow from "./WhoKnowsRow.vue";

/**
 * Prototyp 5.3 „Lidé a znalosti“ (docs/atlas-5.3-plan.md § 0a, § 3): find and reach a person who knows a topic — a situational task.
 * It is easy to reach on purpose and never shows up uninvited: the palette's own „Kdo umí“ mode (or `@`), a topic tag's menu
 * „Kdo to umí“, a space's menu, Knihovna → Lidé and the assistant when asked about people. The general search stays about content.
 * The shell is drawn with the application's classes (shell.css); the dock, the palette dialog, the contact card, the skill bars,
 * the AI answer and the menus are the real components over local data; nothing is fetched or stored. Development only.
 */
type Scene = "home" | "page" | "space" | "people";
const scene = ref<Scene>("home");
const scenes = [{ value: "home", label: "Domů", icon: "home" }, { value: "page", label: "Stránka", icon: "page" }, { value: "space", label: "Prostor", icon: "book-open" }, { value: "people", label: "Knihovna · Lidé", icon: "users" }];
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
const toaster = useToast();

// ---- where the reader stands
const currentPage = ref("p-consent-config");
const currentSpace = ref("orion");
const pg = computed(() => findPage(currentPage.value));
const sp = computed(() => space(scene.value === "page" ? pg.value.spaceId : currentSpace.value));
const spaceTab = ref("content");
const spaceTabs = computed(() => [{ id: "content", label: "Obsah", icon: "page", href: "#", count: pagesOf(sp.value.id).length }, { id: "contacts", label: "Kontakty", icon: "users", href: "#" }, { id: "about", label: "O prostoru", icon: "info", href: "#" }]);
const libraryTabs = [{ id: "spaces", label: "Prostory", icon: "book", href: "#" }, { id: "recent", label: "Nedávné", icon: "clock", href: "#" }, { id: "favorites", label: "Oblíbené", icon: "star", href: "#" }, { id: "people", label: "Lidé", icon: "users", href: "#" }];

// ---- the dock: one panel at a time, opened only on request (a person, the people of one topic, the assistant)
type DockContent = { kind: "person"; personId: string; topicId?: string; back?: DockContent } | { kind: "topic"; topicId: string } | { kind: "assistant" };
const dockOpen = ref(false);
const dock = ref<DockContent>({ kind: "assistant" });
const dockLabel = computed(() => (dock.value.kind === "person" ? "Osoba" : dock.value.kind === "topic" ? `Kdo umí · ${topic(dock.value.topicId).name}` : "Asistent"));
function show(content: DockContent) { dock.value = content; dockOpen.value = true; }
function openPerson(personId: string, topicId?: string) { show({ kind: "person", personId, topicId, back: dock.value.kind !== "person" && dockOpen.value ? dock.value : undefined }); }
const backLabel = (content: DockContent) => (content.kind === "assistant" ? "Zpět k asistentovi" : content.kind === "topic" ? `Zpět: kdo umí ${topic(content.topicId).name}` : "Zpět");

// ---- the palette (Ctrl K): Vše stays about content; „Kdo umí“ is its own mode (or `@`), like Zeptat se (?) and Příkazy (>)
type Mode = "pages" | "people" | "ask" | "commands";
const paletteOpen = ref(false);
const query = ref("");
const mode = ref<Mode>("pages");
const asked = ref(false);
const active = ref(0);
const modes = computed(() => [{ id: "pages" as const, label: "Vše", icon: "search" }, { id: "people" as const, label: "Kdo umí", icon: "users", key: "@" }, ...(ai.value ? [{ id: "ask" as const, label: "Zeptat se", key: "?" }] : []), { id: "commands" as const, label: "Příkazy", icon: "menu", key: ">" }]);
const found = computed(() => understand(query.value, meaningOn.value));
const paletteTopic = computed(() => found.value.topics[0]);
const palettePeople = computed(() => (mode.value === "people" && paletteTopic.value ? candidates(paletteTopic.value.id, { minLevel: found.value.minLevel, organization: found.value.organization, related: embeddings.value }) : []));
/** Up to three exact people, then up to two through related topics, always labelled (plan § 3a.4). */
const paletteRows = computed(() => [...palettePeople.value.filter(c => c.tier === 1).slice(0, 3), ...palettePeople.value.filter(c => c.tier === 2).slice(0, 2)]);
const byName = computed(() => {
  const q = fold(query.value).trim();
  return mode.value !== "pages" || q.length < 2 ? [] : PEOPLE.filter(p => fold(`${p.contact.name} ${p.contact.organization}`).split(/\s+/).some(w => w.startsWith(q.split(/\s+/)[0]!)));
});
const palettePages = computed(() => {
  const q = fold(query.value).trim();
  if (mode.value !== "pages" || !q) return [];
  const t = paletteTopic.value;
  return PAGES.filter(p => (t && p.tags.includes(t.id)) || fold(p.title).includes(q));
});
const commands = computed(() => [{ id: "people", label: "Kdo umí… (hledat lidi podle znalosti)", icon: "users" }, { id: "library-people", label: "Otevřít Knihovna → Lidé", icon: "book" }, { id: "mine", label: "Moje znalosti", icon: "user" }]
  .filter(c => !query.value.trim() || fold(c.label).includes(fold(query.value.trim()))));
type Option = { kind: "person" | "page" | "command"; id: string };
const options = computed<Option[]>(() => mode.value === "people" ? paletteRows.value.map(c => ({ kind: "person", id: c.person.id }))
  : mode.value === "commands" ? commands.value.map(c => ({ kind: "command", id: c.id }))
  : mode.value === "pages" ? [...byName.value.map(p => ({ kind: "person" as const, id: p.id })), ...palettePages.value.map(p => ({ kind: "page" as const, id: p.id }))] : []);
watch([query, mode], () => { active.value = 0; asked.value = false; });
// `@` at the start of the text is the way in from the keyboard; it switches the mode and goes away, like `?` and `>`.
watch(query, (text) => {
  const prefix = { "@": "people", "?": "ask", ">": "commands" }[text.charAt(0)] as Mode | undefined;
  if (prefix && (prefix !== "ask" || ai.value)) { mode.value = prefix; query.value = text.slice(1); }
});
function openPalette(text = "", start: Mode = "pages") { query.value = text; mode.value = start; paletteOpen.value = true; sidebarOpen.value = false; }
function take(index = active.value) {
  const option = options.value[index];
  if (!option) return;
  if (option.kind === "command") {
    if (option.id === "people") { mode.value = "people"; query.value = ""; return; }
    paletteOpen.value = false;
    if (option.id === "library-people") goPeople();
    else toaster.success("Moje znalosti: editor v HTML prototypu (docs/prototypes/skills-5.3.html#entry)");
    return;
  }
  paletteOpen.value = false;
  if (option.kind === "person") openPerson(option.id, mode.value === "people" ? paletteTopic.value?.id : undefined);
  else goPage(option.id);
}
function paletteKeys(event: KeyboardEvent) {
  const count = Math.max(1, options.value.length);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); active.value = (active.value + (event.key === "ArrowDown" ? 1 : -1) + count) % count; }
  else if (event.key === "Enter") { event.preventDefault(); if (mode.value === "ask") asked.value = true; else take(); }
}
const indexOf = (kind: Option["kind"], id: string) => options.value.findIndex(o => o.kind === kind && o.id === id);

// ---- the AI answer: people only when the question is about people (plan § 3.2)
const QUESTIONS = ["Kdo u nás ví něco o informovaných souhlasech?", "Jak se v Orionu konfiguruje informovaný souhlas?"];
const question = ref(QUESTIONS[0]!);
const assistantAsked = ref(false);
const aboutPeople = (text: string) => /\b(kdo|komu|koho|na koho|kter[ýá] kolega|expert)/.test(fold(text));
const aiTopic = computed(() => understand(question.value).topics[0] ?? topic("consent"));
function answerFor(topicId: string, text: string, organization?: string): { sentences: AiSentenceView[]; sources: AiSourceView[]; people: Candidate[] } {
  const pages = PAGES.filter(p => p.tags.includes(topicId)).slice(0, 3);
  const sources = pages.map((p, i): AiSourceView => ({ number: i + 1, type: "page", pageId: p.id, spaceId: p.spaceId, spaceName: space(p.spaceId).name, title: p.title, cited: true, changed: false, excerpt: `${p.title}: postup a kontakty.` }));
  if (!aboutPeople(text)) {
    return { people: [], sources, sentences: [
      { text: "Šablonu souhlasu vyberete v NIS Orion v nastavení modulu **Souhlasy**; pacient podepisuje na tabletu.", sources: [1] },
      { text: "Podepsaný souhlas se archivuje do zdravotnické dokumentace; odvolání se zapíše ke stejnému záznamu.", sources: sources.length > 1 ? [2] : [1] },
    ] };
  }
  const people = candidates(topicId, { organization }).slice(0, 4);
  const [a, b, c] = people;
  const sentences: AiSentenceView[] = [
    a && { text: `Na **${topic(topicId).name}** se obraťte hlavně na **${a.person.contact.name}** (${a.person.contact.title}, ${a.person.contact.organization})${a.skill?.note ? ` – ${a.skill.note}` : ""}.`, sources: [1] },
    b && { text: `Prakticky je zná i **${b.person.contact.name}**${b.skill?.note ? ` (${b.skill.note})` : ""}.`, sources: sources.length > 1 ? [2] : [1] },
    c && { text: `Dále na nich pracuje **${c.person.contact.name}**; kontakty jsou u lidí níže.`, sources: sources.length > 2 ? [3] : [1] },
  ].filter((x): x is AiSentenceView => !!x);
  return { sentences, sources, people };
}
const assistantAnswer = computed(() => answerFor(aiTopic.value.id, question.value));
const paletteAnswer = computed(() => (paletteTopic.value ? answerFor(paletteTopic.value.id, query.value, found.value.organization) : null));

// ---- Knihovna → Lidé: the dedicated screen
const peopleQuery = ref("informované souhlasy");
const peopleSpace = ref<string | null>(null);
const peopleView = ref("search");
const peopleViews = [{ value: "search", label: "Kdo umí…", icon: "search" }, { value: "map", label: "Mapa", icon: "network" }, { value: "matrix", label: "Matice", icon: "table" }, { value: "dir", label: "Adresář", icon: "users" }];
const peopleFound = computed(() => understand(peopleQuery.value, meaningOn.value));
const peopleResults = computed(() => peopleFound.value.topics.map(x => {
  const people = candidates(x.id, { minLevel: peopleFound.value.minLevel, organization: peopleFound.value.organization, related: embeddings.value, spaceId: peopleSpace.value ?? undefined });
  return { topic: x, exact: people.filter(c => c.tier !== 2), related: people.filter(c => c.tier === 2), near: near(x.id) };
}));
/** The topics of a space's pages, most pages first: the way in from the space's menu „Kdo umí témata prostoru“. */
function topicsOf(spaceId: string) {
  const counts = new Map<string, number>();
  for (const p of pagesOf(spaceId)) for (const tag of p.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => topic(id));
}
const mentioned = computed(() => [...new Set(pagesOf(sp.value.id).flatMap(p => p.mentions))].map(person));

function goPage(id: string) { currentPage.value = id; scene.value = "page"; }
function goSpace(id: string) { currentSpace.value = id; scene.value = "space"; spaceTab.value = "content"; }
function goPeople(text?: string, spaceId: string | null = null) {
  if (text !== undefined) peopleQuery.value = text;
  peopleSpace.value = spaceId; scene.value = "people"; peopleView.value = "search"; paletteOpen.value = false; sidebarOpen.value = false;
}
function tabClick(event: MouseEvent, select: (id: string) => void) { const tab = (event.target as Element).closest<HTMLElement>("[data-tab]"); if (!tab) return; event.preventDefault(); select(tab.dataset.tab!); }
watch(scene, () => { sidebarOpen.value = false; if (dock.value.kind !== "assistant") dockOpen.value = false; });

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
                <li v-if="scene === 'people'"><span class="breadcrumb-separator" aria-hidden="true">/</span><span class="breadcrumb-title" aria-current="page">Knihovna</span></li>
                <li v-if="scene === 'space' || scene === 'page'"><span class="breadcrumb-separator" aria-hidden="true">/</span><a class="breadcrumb-space" href="#" @click.prevent="goSpace(sp.id)">{{ sp.name }}</a></li>
                <li v-if="scene === 'page'"><span class="breadcrumb-separator" aria-hidden="true">/</span><span class="breadcrumb-title" aria-current="page">{{ pg.title }}</span></li>
              </ol></nav>
            </div>
            <div class="p53-bar-actions">
              <Button v-if="ai" variant="ghost" size="sm" :aria-pressed="dockOpen && dock.kind === 'assistant'" data-p53-assistant @click="show({ kind: 'assistant' })"><AiGlyph :size="16" state="ready" />Asistent</Button>
            </div>
          </header>

          <div class="workspace-body">
            <div class="workspace-content p53-content">
              <!-- Domů: nothing about people unless asked; the card only says where the ways in are -->
              <section v-if="scene === 'home'" class="p53-page">
                <h1>Domů</h1>
                <p class="p53-lead">Co se změnilo ve wiki a kde jste naposledy byli. (Prototyp: obsah domovské stránky se nemění; lidé se tu neukazují.)</p>
                <article class="p53-card p53-ways">
                  <h2><AtlasIcon name="users" :size="16" />Když potřebujete člověka, který o tématu něco ví</h2>
                  <ul>
                    <li><kbd>Ctrl K</kbd> a režim <strong>Kdo umí</strong> (nebo napište <kbd>@</kbd>) — <button class="p53-link" @click="openPalette('informované souhlasy', 'people')">vyzkoušet</button> · <button class="p53-link" data-p53-csharp @click="openPalette('Csharp', 'people')">Csharp → .NET</button></li>
                    <li>Na stránce menu štítku tématu → <strong>Kdo to umí</strong> — <button class="p53-link" @click="goPage('p-consent-config')">otevřít stránku</button></li>
                    <li>V menu prostoru → <strong>Kdo umí témata prostoru</strong> — <button class="p53-link" @click="goSpace('orion')">otevřít prostor</button></li>
                    <li><strong>Knihovna → Lidé</strong>: hledání, mapa, matice a adresář — <button class="p53-link" @click="goPeople()">otevřít</button></li>
                    <li v-if="ai">Asistent odpoví i lidmi, když se zeptáte na člověka — <button class="p53-link" @click="show({ kind: 'assistant' })">otevřít</button></li>
                  </ul>
                </article>
              </section>

              <!-- Stránka: one quiet way in, the menu of a topic tag -->
              <article v-else-if="scene === 'page'" class="p53-page p53-article">
                <h1>{{ pg.title }}</h1>
                <div class="p53-meta">Upraveno {{ pg.changed }} ·
                  <ActionDisclosure v-for="tag in pg.tags" :key="tag" :label="`Štítek ${topic(tag).name}`" variant="ghost" size="sm" :trigger-class="`tag-chip p53-tag tone-${toneOf(topic(tag).category)}`" :data-tone="toneOf(topic(tag).category)" :data-p53-tag="tag">
                    <template #trigger><span class="p53-tag-label" :data-tone="toneOf(topic(tag).category)"><AtlasIcon name="hash" :size="12" />{{ topic(tag).name }}</span></template>
                    <ActionDisclosureItem @click="toaster.success(`Stránky se štítkem ${topic(tag).name} (beze změny)`)"><AtlasIcon name="page" />Stránky se štítkem</ActionDisclosureItem>
                    <ActionDisclosureItem data-p53-who @click="show({ kind: 'topic', topicId: tag })"><AtlasIcon name="users" />Kdo to umí</ActionDisclosureItem>
                  </ActionDisclosure>
                </div>
                <p>Postup nastavení informovaných souhlasů v NIS Orion: šablony souhlasů, podpis pacienta na tabletu, archivace do zdravotnické dokumentace a co dělat, když pacient souhlas odvolá.</p>
                <h2>Odvolání souhlasu</h2>
                <p>Odvolání se zapíše ke stejnému záznamu; nový souhlas vzniká jako nová verze. Stránka sama lidi nenabízí — kdo téma zná, je v menu štítku.</p>
              </article>

              <!-- Prostor: no new tab; one item in the space's menu -->
              <section v-else-if="scene === 'space'" class="p53-page">
                <header class="p53-space-head">
                  <span class="space-icon" :data-color="sp.color"><AtlasIcon :name="sp.icon" :size="22" /></span>
                  <div><h1>{{ sp.name }}</h1><p class="p53-muted">{{ pagesOf(sp.id).length }} stránky</p></div>
                  <ActionDisclosure label="Akce prostoru" variant="outline" size="icon" trigger-class="p53-space-menu" data-p53-space-menu>
                    <ActionDisclosureItem><AtlasIcon name="settings" />Nastavení prostoru</ActionDisclosureItem>
                    <ActionDisclosureItem><AtlasIcon name="pin" />Připnout</ActionDisclosureItem>
                    <ActionDisclosureItem data-p53-space-who @click="goPeople('', sp.id)"><AtlasIcon name="users" />Kdo umí témata prostoru</ActionDisclosureItem>
                  </ActionDisclosure>
                </header>
                <div @click="tabClick($event, id => (spaceTab = id))"><SettingsTabs :options="spaceTabs" :model-value="spaceTab" label="Části prostoru" /></div>
                <ul v-if="spaceTab === 'content'" class="p53-plain p53-pages">
                  <li v-for="item in pagesOf(sp.id)" :key="item.id"><AtlasIcon name="page" :size="15" /><button type="button" class="p53-link p53-name" @click="goPage(item.id)">{{ item.title }}</button><span class="p53-muted">{{ item.changed }}</span></li>
                </ul>
                <ul v-else-if="spaceTab === 'contacts'" class="p53-plain p53-pages">
                  <li v-for="m in mentioned" :key="m.id"><SubjectAvatar kind="user" size="sm" :name="m.contact.name" :user-id="m.id" /><button type="button" class="p53-link p53-name" @click="openPerson(m.id)">{{ m.contact.name }}</button><span class="p53-muted">{{ m.contact.organization }}</span></li>
                </ul>
                <EmptyState v-else title="O prostoru" text="V prototypu beze změny." icon="info" compact />
              </section>

              <!-- Knihovna → Lidé -->
              <section v-else class="p53-page">
                <h1>Knihovna</h1>
                <div @click="tabClick($event, id => { if (id !== 'people') toaster.success('Ostatní záložky Knihovny beze změny') })"><SettingsTabs :options="libraryTabs" model-value="people" label="Knihovna" /></div>
                <OptionPills v-model="peopleView" :options="peopleViews" label="Pohled" hide-label />
                <template v-if="peopleView === 'search'">
                  <div ref="peopleSearch" class="p53-people-search"><SearchField v-model="peopleQuery" label="Kdo umí…" placeholder="Kdo umí… téma, věta nebo jméno" wide /></div>
                  <p v-if="peopleSpace" class="p53-understood"><span class="p53-muted">Témata prostoru {{ space(peopleSpace).name }}:</span>
                    <button v-for="x in topicsOf(peopleSpace)" :key="x.id" type="button" class="tag-chip" :data-tone="toneOf(x.category)" :aria-pressed="peopleFound.topics.some(t => t.id === x.id)" @click="peopleQuery = x.name"><AtlasIcon name="hash" :size="12" />{{ x.name }}</button>
                    <button type="button" class="p53-link p53-small" @click="peopleSpace = null">celá wiki</button>
                  </p>
                  <p class="p53-understood" aria-live="polite"><span class="p53-muted">Rozumím:</span>
                    <span v-for="x in peopleFound.topics" :key="x.id" class="tag-chip" :data-tone="toneOf(x.category)"><AtlasIcon name="hash" :size="12" />{{ x.name }}</span>
                    <span v-if="peopleFound.meaning" class="p53-understood-item" title="Žádný název ani alias neseděl; téma našel embedding dotazu">podle významu <strong>{{ sim(peopleFound.meaning.similarity) }}</strong></span>
                    <span v-if="peopleFound.organization" class="p53-understood-item">kontext <strong>{{ peopleFound.organization }}</strong></span>
                    <span v-if="peopleFound.minLevel > 1" class="p53-understood-item">úroveň <strong>{{ peopleFound.minLevel }}+</strong></span>
                    <span v-if="!peopleFound.topics.length" class="p53-muted">{{ peopleSpace ? "vyberte téma prostoru" : "žádné téma Mapy znalostí" }}</span>
                  </p>
                  <section v-for="group in peopleResults" :key="group.topic.id" class="p53-result-group">
                    <h2>{{ group.topic.name }} <span class="p53-muted">{{ group.exact.length }} lidí přesně · {{ categoryName(group.topic.category) }}<template v-if="peopleSpace"> · stránky jako důkaz jen z prostoru {{ space(peopleSpace).name }}</template></span></h2>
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
                  <EmptyState v-if="!peopleResults.length && !peopleSpace" title="Nikoho jsme nenašli" :text="embeddings && !ai ? 'Bez AI se dotaz neposílá do embeddingu: hledá se podle názvů, aliasů a příbuzných témat. Zkuste název tématu.' : 'Zkuste téma jinými slovy, nebo jméno člověka.'" icon="users" />
                  <details class="p53-levels"><summary>Co znamenají úrovně</summary><ol><li v-for="(label, i) in LEVELS" :key="label"><strong>{{ label }}</strong> – {{ LEVEL_HINTS[i] }}</li></ol></details>
                </template>
                <EmptyState v-else :title="peopleViews.find(v => v.value === peopleView)!.label" text="Mapa, Matice a Adresář jsou v HTML prototypu (docs/prototypes/skills-5.3.html); tady jde o hlavní cestu: najít a oslovit člověka." icon="info" />
              </section>
            </div>

            <WorkspaceSidePanel v-model:open="dockOpen" :label="dockLabel" :min-width="340" :default-width="400">
              <template #header><strong>{{ dockLabel }}</strong></template>
              <div class="p53-dock">
                <template v-if="dock.kind === 'person'">
                  <button v-if="dock.back" type="button" class="p53-back" @click="show(dock.back)"><AtlasIcon name="chevron-left" :size="15" />{{ backLabel(dock.back) }}</button>
                  <PersonDock :key="dock.personId + (dock.topicId ?? '')" :person-id="dock.personId" :topic-id="dock.topicId" @page="goPage" @space="goSpace" />
                </template>
                <template v-else-if="dock.kind === 'topic'">
                  <p class="p53-muted p53-small">Kdo zná téma ze štítku stránky — otevřeno z menu štítku, jen na vyžádání.</p>
                  <ul class="p53-rows"><WhoKnowsRow v-for="c in candidates(dock.topicId).filter(x => x.tier === 1).slice(0, 5)" :key="c.person.id" :candidate="c" compact :show-topic="false" @open="openPerson($event, (dock as { topicId: string }).topicId)" @page="goPage" /></ul>
                  <ul v-if="embeddings" class="p53-rows"><WhoKnowsRow v-for="c in candidates(dock.topicId).filter(x => x.tier === 2).slice(0, 2)" :key="c.person.id" :candidate="c" compact :show-topic="false" @open="openPerson($event, (dock as { topicId: string }).topicId)" @page="goPage" /></ul>
                  <button type="button" class="p53-link p53-all" @click="goPeople(topic(dock.topicId).name)">Všichni v Knihovna → Lidé →</button>
                </template>
                <template v-else>
                  <div v-if="ai" class="p53-assistant">
                    <div class="p53-try"><button v-for="text in QUESTIONS" :key="text" type="button" class="p53-chip-button" @click="question = text; assistantAsked = true">{{ text }}</button></div>
                    <form class="p53-ask" @submit.prevent="assistantAsked = true">
                      <label class="sr-only" for="p53-question">Otázka pro asistenta</label>
                      <textarea id="p53-question" v-model="question" rows="2" data-autofocus @keydown.enter.exact.prevent="assistantAsked = true" />
                      <Button type="submit" size="sm"><AtlasIcon name="arrow-up" :size="15" />Zeptat se</Button>
                    </form>
                    <template v-if="assistantAsked">
                      <p class="p53-question">{{ question }}</p>
                      <AiAnswer state="done" :sentences="assistantAnswer.sentences" :sources="assistantAnswer.sources" />
                      <!-- Only for a question about people: who, to whom, an expert -->
                      <template v-if="assistantAnswer.people.length">
                        <h3 class="p53-dock-heading">Lidé z odpovědi</h3>
                        <ul class="p53-rows"><WhoKnowsRow v-for="c in assistantAnswer.people" :key="c.person.id" :candidate="c" compact @open="openPerson($event, aiTopic.id)" @page="goPage" /></ul>
                      </template>
                    </template>
                  </div>
                  <EmptyState v-else title="Asistent je vypnutý" text="Bez AI najde lidi režim Kdo umí v Ctrl K a Knihovna → Lidé." icon="lock" />
                </template>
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
          <Button size="sm" variant="outline" @click="openPalette('kdo ví něco o informovaných souhlasech', 'people')"><AtlasIcon name="arrow-right" :size="14" />Hlavní cesta</Button>
          <Button size="sm" variant="outline" @click="openPalette('Csharp', 'people')">C# → .NET</Button>
          <a class="p53-link" href="#/gallery/controls">Zpět do galerie</a>
        </div>
      </aside>
    </div>
  </Teleport>

  <!-- Hledání (Ctrl K): the application's palette dialog. Vše is about content (and a person by name, as today); Kdo umí is a mode. -->
  <AppDialog class="search-dialog tags-ui" title="Hledat ve wiki" size="wide" header-class="search-top" :open="paletteOpen" @close="paletteOpen = false">
    <template #header-extra>
      <div class="search-query-controls">
        <div class="omnisearch-input">
          <AtlasIcon :name="mode === 'people' ? 'users' : 'search'" :size="20" />
          <input v-model="query" class="p53-palette-input" autofocus :placeholder="mode === 'people' ? 'Kdo umí… téma nebo věta (např. informované souhlasy, Csharp)' : mode === 'ask' ? 'Zeptejte se wiki…' : mode === 'commands' ? 'Napište příkaz…' : 'Hledat ve wiki'"
            aria-label="Hledat ve wiki" role="combobox" aria-controls="p53-results" :aria-expanded="options.length > 0" @keydown="paletteKeys" />
        </div>
      </div>
      <!-- The real SearchModeSwitch gets a fourth mode „Kdo umí“ with `@` (plan § 3.2); drawn here with its own classes. -->
      <div class="search-modes" role="group" aria-label="Režim hledání">
        <button v-for="m in modes" :key="m.id" type="button" :aria-pressed="mode === m.id" :data-p53-mode="m.id" @click="mode = m.id"><AiGlyph v-if="m.id === 'ask'" :size="15" state="ready" /><AtlasIcon v-else :name="m.icon!" :size="15" />{{ m.label }}<kbd v-if="m.key">{{ m.key }}</kbd></button>
      </div>
    </template>
    <div id="p53-results" class="p53-palette" role="listbox" aria-label="Výsledky">
      <template v-if="mode === 'ask'">
        <AiAnswer v-if="asked && paletteAnswer" state="done" :sentences="paletteAnswer.sentences" :sources="paletteAnswer.sources" />
        <EmptyState v-else-if="asked" title="Bez podkladů" text="K tomu wiki nic nemá." icon="search" compact />
        <p v-else class="p53-muted p53-small">Enter položí otázku. Na otázku po člověku („kdo…“) odpověď jmenuje lidi; jinak odpovídá obsahem.</p>
        <template v-if="asked && paletteAnswer?.people.length">
          <h3 class="search-group-title">Lidé z odpovědi<span>{{ paletteAnswer.people.length }}</span></h3>
          <ul class="p53-rows"><WhoKnowsRow v-for="c in paletteAnswer.people.slice(0, 3)" :key="c.person.id" :candidate="c" compact @open="paletteOpen = false; openPerson($event, paletteTopic?.id)" @page="paletteOpen = false; goPage($event)" /></ul>
        </template>
      </template>

      <template v-else-if="mode === 'people'">
        <p v-if="found.organization || found.minLevel > 1 || found.meaning" class="p53-understood p53-small"><span class="p53-muted">Rozumím:</span>
          <span v-if="found.meaning" class="p53-understood-item">{{ found.meaning.topic.name }} podle významu <strong>{{ sim(found.meaning.similarity) }}</strong></span>
          <span v-if="found.organization" class="p53-understood-item">kontext <strong>{{ found.organization }}</strong></span><span v-if="found.minLevel > 1" class="p53-understood-item">úroveň <strong>{{ found.minLevel }}+</strong></span></p>
        <section v-if="paletteRows.length" class="search-group" role="group" :aria-label="`Kdo umí ${paletteTopic!.name}`">
          <h3 class="search-group-title">Kdo umí · {{ paletteTopic!.name }}<span>{{ palettePeople.length }}</span></h3>
          <ul class="p53-rows">
            <WhoKnowsRow v-for="c in paletteRows" :key="c.person.id" :candidate="c" :active="indexOf('person', c.person.id) === active" role="option" :aria-selected="indexOf('person', c.person.id) === active" @open="take(indexOf('person', $event))" @page="paletteOpen = false; goPage($event)" />
          </ul>
          <p v-if="near(paletteTopic!.id).length" class="p53-understood p53-small"><span class="p53-muted">Včetně příbuzných:</span>
            <span v-for="n in near(paletteTopic!.id)" :key="n.topic.id" class="p53-near" :class="{ 'is-maybe': n.similarity < RELATED }">{{ n.topic.name }} {{ sim(n.similarity) }}</span></p>
          <button type="button" class="p53-link p53-all" @click="goPeople(query)">Všichni ({{ palettePeople.length }}) v Knihovna → Lidé →</button>
        </section>
        <EmptyState v-else-if="query.trim()" title="Nikdo neumí téma s tímto názvem" :text="meaningOn ? 'Zkuste jiná slova.' : 'Bez AI se dotaz neposílá do embeddingu; zkuste název tématu.'" icon="users" compact />
        <p v-else class="p53-muted p53-small">Napište téma („informované souhlasy“) nebo větu („kdo ví něco o eReceptu“). Najde i příbuzná témata. ↑ ↓ výběr · Enter otevře člověka · Esc zavře.</p>
      </template>

      <template v-else-if="mode === 'commands'">
        <button v-for="c in commands" :key="c.id" type="button" class="command-result" :class="{ active: indexOf('command', c.id) === active }" role="option" :aria-selected="indexOf('command', c.id) === active" @click="take(indexOf('command', c.id))"><AtlasIcon :name="c.icon" :size="16" />{{ c.label }}</button>
      </template>

      <template v-else>
        <section v-if="byName.length" class="search-group" role="group" aria-label="Kontakty">
          <h3 class="search-group-title">Kontakty<span>{{ byName.length }}</span></h3>
          <ul class="p53-rows">
            <li v-for="p in byName" :key="p.id" class="p53-name-row" :class="{ 'is-active': indexOf('person', p.id) === active }" role="option" :aria-selected="indexOf('person', p.id) === active">
              <SubjectAvatar kind="user" size="sm" :name="p.contact.name" :user-id="p.id" /><button type="button" class="p53-link p53-name" @click="take(indexOf('person', p.id))">{{ p.contact.name }}</button><span class="p53-muted">{{ p.contact.title }} · {{ p.contact.organization }}</span>
            </li>
          </ul>
        </section>
        <section v-if="palettePages.length" class="search-group" role="group" aria-label="Stránky">
          <h3 class="search-group-title">Stránky<span>{{ palettePages.length }}</span></h3>
          <a v-for="item in palettePages" :key="item.id" href="#" class="search-result" :class="{ active: indexOf('page', item.id) === active }" role="option" :aria-selected="indexOf('page', item.id) === active" @click.prevent="take(indexOf('page', item.id))">
            <span class="space-icon" data-color="slate"><AtlasIcon name="page" :size="18" /></span>
            <span class="search-result-main"><span class="search-result-head"><strong class="search-result-title">{{ item.title }}</strong><span class="search-result-when">{{ item.changed }}</span></span>
              <small class="search-result-meta"><span class="search-result-context"><i class="search-space-dot" :data-color="space(item.spaceId).color" aria-hidden="true" />{{ space(item.spaceId).name }}</span></small></span>
          </a>
        </section>
        <EmptyState v-if="query.trim() && !options.length" title="Nic jsme nenašli" text="Zkuste jiné slovo." icon="search" compact />
        <p v-if="!query.trim()" class="p53-muted p53-small">Hledá stránky, tabule a kontakty podle jména. Lidi podle znalosti hledá režim <strong>Kdo umí</strong> (<kbd>@</kbd>).</p>
      </template>
    </div>
  </AppDialog>
</template>

<style scoped>
/* Full window over the gallery, like the application: the shell's own classes do the rest. */
.p53-root { position: fixed; inset: 0; z-index: 40; overflow: auto; background: var(--canvas); color: var(--text); font-family: "DM Sans", system-ui, sans-serif; font-size: 14px; }
.p53-shell { min-height: 100dvh; }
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
.p53-card { padding: 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.p53-card h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; font-size: 15px; }
.p53-card p { margin: 0; color: var(--muted); font-size: 13.5px; }
.p53-article { max-width: 760px; }
.p53-article p { margin: 0; line-height: 1.7; }
.p53-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.p53-tag { cursor: pointer; }
.p53-space-head { display: flex; align-items: center; gap: 14px; }
.p53-space-head .space-icon { width: 48px; height: 48px; border-radius: 12px; }
.p53-space-head h1 { font-size: 26px; }
.p53-space-head p { margin: 2px 0 0; }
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
.p53-ways ul { display: grid; gap: 8px; margin: 8px 0 0; padding-left: 18px; color: var(--text); font-size: 13.5px; }
.p53-meta :deep(.p53-tag) { height: auto; padding: 1px 8px 1px 6px; }
.p53-tag-label { display: inline-flex; align-items: center; gap: 4px; color: var(--tag-ink); font-weight: 600; font-size: 12.5px; }
.p53-space-head > [data-slot="button"], .p53-space-head > :last-child { margin-left: auto; }
.p53-levels { font-size: 13px; color: var(--muted); }
.p53-levels summary { cursor: pointer; color: var(--accent); font-weight: 600; }
.p53-levels ol { margin: 6px 0 0; padding-left: 20px; display: grid; gap: 2px; }
.p53-controls { position: fixed; right: 16px; bottom: 16px; z-index: 45; display: grid; gap: 8px; justify-items: end; max-width: calc(100vw - 32px); }
.p53-controls-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 0; border-radius: 999px; background: var(--text); color: var(--canvas); font-size: 12px; font-weight: 700; box-shadow: var(--refresh-card-shadow); }
.p53-controls-body { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); box-shadow: var(--shadow-modal, var(--refresh-card-shadow)); animation: st-rise-in var(--atlas-motion-base) var(--atlas-ease-out); }
.p53-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
@media (max-width: 760px) { .p53-controls-body .p53-link { display: none; } }
</style>
