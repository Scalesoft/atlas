<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { MarkdownEditor } from "@atlas/markdown/vue";
import type { MarkdownRichValue } from "@atlas/markdown/core";
import "@atlas/markdown/styles/base.css";
import { createDocumentWidgets } from "../../documentWidgets";
import { createHeadingAnchorsPlugin } from "@atlas/markdown/plugins/heading-anchors";
import { createHeadingFoldPlugin } from "../../editor/headingFoldPlugin";
import { editorChrome, editorOutline, useEditorTheme } from "../../editor/editorSetup";
import { createRequirementsPlugin, type ProjectorHost } from "../../projector/requirementsPlugin";
import { createDependencyLine, type DependencyChip } from "../../projector/dependencyLine";
import { partySuggestions, type PartySuggest } from "../../projector/partySuggestions";
import type { Blocker } from "../../projector/requirementLines";
import RequirementBlockerLine from "../../projector/RequirementBlockerLine.vue";
import RequirementPartyLine from "../../projector/RequirementPartyLine.vue";
import "../../projector/requirementHeading.css";
import OptionPills from "../settings/OptionPills.vue";
import SettingsSection from "../settings/SettingsSection.vue";

/**
 * The lines under a requirement heading (5.3): „Kdo“, „Závisí na“, „Blokuje“, „Blokováno“ and the heading's „+“, in the page editor itself
 * with the product's Detail slider in the summary card (M lines under the heading, S chips that open the same lines in a panel), then the
 * line components on their own in both states. When to use: a requirement's party, dependencies and blocker are written here and nowhere
 * else; the summary card (RequirementSummaryCard) only reads them. Local sample data (example.test), nothing is saved.
 */
const pageId = "00000000-0000-4000-8000-0000000000ab";
const theme = useEditorTheme();
const writing = ref("write");
const empty = async () => ({ definitions: [], warnings: [] });
const host = {
  spaceId: () => "gallery", pageId: () => pageId, parentId: () => null, pageTitle: () => "Ukázkové nasazení", open: () => {}, isCatalog: () => false,
  api: { catalog: empty, definitions: empty, setCatalogPage: async (id: string, isCatalog: boolean) => ({ pageId: id, isCatalog }), createDeployment: async () => ({ id: "x", title: "x" }),
    prerequisites: async () => [], cycle: async () => ({ path: null }), searchRequirements: async () => [],
    // „Blokuje“ of another page reads as the server answers it (R2: read only).
    dependents: async (_page: string, id: string) => ({ key: id, rows: id === "portal.install" ? [{ pageId: "00000000-0000-4000-8000-0000000000ac", pageTitle: "Nemocnice B — nasazení", requirement: { blockId: "b", key: "provoz", title: "Spuštění provozu", state: "planned" } }] : [] }) },
} as unknown as ProjectorHost;
const plugins = [createHeadingAnchorsPlugin(), createHeadingFoldPlugin(() => pageId), ...createDocumentWidgets({ kind: "edit" }).filter(plugin => plugin.id !== "atlas-requirements"),
  createRequirementsPlugin({ host, offered: () => true })];

type Json = Record<string, unknown>;
const text = (value: string): Json => ({ type: "text", text: value });
const p = (value: string): Json => ({ type: "paragraph", ...(value ? { content: [text(value)] } : {}) });
const h = (level: number, id: string, title: string, attrs: Json = {}): Json => ({ type: "heading", attrs: { level, headingId: id, ...attrs }, content: [text(title)] });
const link = (id: string, title: string): Json => ({ type: "pageReference", attrs: { id: pageId, title, url: `#/pages/${pageId}?heading=${id}` } });
const deps = (...links: Json[]): Json => ({ type: "paragraph", attrs: { dependencies: true }, content: links.flatMap((item, index) => index ? [text(", "), item] : [item]) });
const history = (line: string): Json => ({ type: "timedList", content: [{ type: "timedItem", content: [p(line)] }] });
const sample = (): MarkdownRichValue => ({ format: "atlas-rich", version: 1, plugins: [{ id: "heading-anchors", version: 1 }, { id: "atlas-requirements", version: 4 }, { id: "pages", version: 1 }],
  document: { type: "doc", content: [
    h(2, "portal", "Portál pacienta"),
    h(3, "portal.server", "Server pro portál", { state: "done", direction: "inbound", party: "IT nemocnice" }), p("Virtuální server, 8 vCPU, 16 GB RAM."),
    h(3, "portal.ssl", "SSL certifikát pro domény portálu", { state: "in_progress", direction: "inbound", party: "IT nemocnice" }), deps(link("portal.server", "Server pro portál")),
    p("Domény portal.example.test a objednavky.example.test."),
    h(3, "portal.install", "Instalace portálu", { state: "planned", party: "Tým nasazení" }), deps(link("portal.server", "Server pro portál"), link("portal.ssl", "SSL certifikát pro domény portálu")),
    h(2, "dotazniky-oddil", "Strukturované dotazníky"),
    h(3, "dotazniky.sablony", "Šablony požadavků a dotazníků", { state: "blocked", direction: "inbound", party: "nemocnice" }),
    history("25. 11. 2026 — Blokováno: Petr Dvořák — Šablony nejsou schválené, schválení vyřizuje dodavatel NIS."),
    h(3, "dotazniky", "Strukturované dotazníky", { state: "planned" }), deps(link("dotazniky.sablony", "Šablony požadavků a dotazníků"), link("portal.install", "Instalace portálu")),
    p("Kdo: Tým nasazení."), p("Nastavení šablon a import vyplněných dotazníků do NIS."),
  ] } }) as MarkdownRichValue;
const value = ref(sample());
const version = ref(0);
function reset() { value.value = sample(); version.value++; }
const writeOptions = [{ value: "write", label: "Úpravy" }, { value: "read", label: "Čtení" }];

// The lines on their own, with local values: the party field, the blocker, a dependency line with its own chips.
const names = ["IT nemocnice", "Tým nasazení", "Dodavatel NIS", "Petr Dvořák"];
const suggest: PartySuggest = Object.assign(async (typed: string) => partySuggestions(typed, { page: names, space: [], people: [] }), { cached: (typed: string) => partySuggestions(typed, { page: names, space: [], people: [] }) });
const party = ref("IT nemocnice"), partyLeft = ref("");
const blocker = ref<Blocker>({ who: "Petr Dvořák", reason: "Šablony nejsou schválené", since: "2026-11-25" }), blockerLeft = ref("");
const linked = ref<string[]>(["Server pro portál"]);
const all = ["Server pro portál", "SSL certifikát pro domény portálu", "Instalace portálu", "Konektor pro import do NIS"];
const depsHost = ref<HTMLElement>(), depsRead = ref<HTMLElement>();
let lines: ReturnType<typeof createDependencyLine>[] = [];
const chips = (): DependencyChip[] => linked.value.map(title => ({ key: title, title, state: title === "Server pro portál" ? "done" : "planned", open: () => {}, remove: () => { linked.value = linked.value.filter(item => item !== title); lines.forEach(line => line.refresh()); } }));
onMounted(() => {
  lines = [true, false].map(editable => createDependencyLine({ document, label: "Závisí na", editable, chips,
    candidates: () => all.filter(title => !linked.value.includes(title)).map(title => ({ id: title, title, description: "Portál pacienta · neřešeno", state: "planned" as const })),
    take: candidate => { linked.value = [...linked.value, candidate.title]; lines.forEach(line => line.refresh()); },
    create: title => { linked.value = [...linked.value, title]; lines.forEach(line => line.refresh()); } }));
  lines.forEach((line, index) => (index ? depsRead : depsHost).value?.append(line.element));
});
onBeforeUnmount(() => lines.forEach(line => line.destroy()));
</script>

<template>
  <div class="requirement-lines-example" data-requirement-lines-example>
    <SettingsSection title="Požadavky: Kdo, závislosti, blokace"
      description="Pod nadpisem požadavku jsou řádky s kresleným popiskem v jednom sloupci: Kdo (strana nadpisu), Závisí na (řádek závislostí stránky), Blokuje (opačný směr, z řádků ostatních) a Blokováno (nejnovější záznam „Blokováno: kdo — co“ v historii). Data ani schéma se nemění. Detail M v kartě souhrnu ukáže řádky, Detail S sbalí požadavky a řádky nesou čipy, které otevřou tytéž řádky v panelu. Jedno „+“ na konci nadpisu (při najetí) nabídne jen to, co chybí. Každá změna je krok editoru (Ctrl+Z).">
      <div class="requirement-lines-bar">
        <OptionPills v-model="writing" :options="writeOptions" label="Režim" />
        <button type="button" class="requirement-lines-reset" @click="reset">Obnovit ukázku</button>
      </div>
      <ul class="requirement-lines-tasks">
        <li>V „Instalaci portálu“ klikněte za poslední štítek řádku Závisí na, napište „dotaz“ a Enter; název, který nikdo nemá, založí nový požadavek na konci sekce.</li>
        <li>Backspace v prázdném poli vybere poslední štítek, druhý Backspace ho odebere; Ctrl+Z ho vrátí.</li>
        <li>U „Strukturovaných dotazníků“ dejte „+“ → Kdo a napište jméno (adresář nabízí, přijme se cokoli), Enter uloží.</li>
        <li>Stav „SSL certifikátu“ → blokováno: řádek Blokováno dostane kurzor; Tab přejde na důvod, Enter uloží, × odblokuje.</li>
        <li>V kartě souhrnu posuňte Detail na S: místo řádků čipy „od …“, „závisí na N · blokuje N“, „blokováno: …“, které otevřou tytéž řádky.</li>
      </ul>
      <div class="requirements-example">
        <!-- @vue-generic {'rich'} --><MarkdownEditor :key="version" v-model="value" profile="rich" ariaLabel="Stránka nasazení s řádky požadavků" :plugins="plugins"
          :outline="editorOutline" :readonly="writing === 'read'" v-bind="editorChrome" :fullscreenable="false" :class="[theme, 'atlas-document-editor']" />
      </div>
    </SettingsSection>
    <SettingsSection title="Řádky samostatně" description="Tytéž komponenty, jak je editor vykreslí pod nadpisem (úpravy) a jak je vidí čtenář. Řádek strany a blokace jsou formuláře s Enter = uložit a Esc = vrátit; řádek závislostí je bez frameworku, editor ho drží jako widget. Kdy použít RequirementPartyLine: strana požadavku (Kdo, Od koho), uložená v atributu nadpisu; kdy ne: text „Kdo: …“ pod nadpisem, který šlo smazat a nešel vrátit, zůstává jen poznámkou ze starších stránek. Kdy použít RequirementBlockerLine: kdo a proč požadavek blokuje, jako řádek pod nadpisem; stejný řádek klade i otázka na blokaci v Kanbanu. Kdy ne: změnu stavu dělá nabídka stavu (RequirementStateMenu); Čeká na vstup se v jejím panelu doptá na stranu, Blokováno otevře tento řádek s kurzorem.">
      <div class="ProseMirror requirement-lines-standalone">
        <div class="rq-line"><RequirementPartyLine label="Od koho" :party="party" contact-id="" :suggest="suggest" editable @save="value => (party = value)" @leave="how => (partyLeft = how)" /></div>
        <div class="rq-line"><RequirementPartyLine label="Od koho" :party="party" contact-id="" :suggest="suggest" :editable="false" /></div>
        <p class="st-muted" aria-live="polite">Strana: {{ party }}{{ partyLeft ? ` · odchod: ${partyLeft}` : "" }}</p>
        <div class="rq-line"><RequirementBlockerLine :blocker="blocker" today="2026-12-01" :suggest="suggest" editable @save="value => (blocker = value)" @leave="how => (blockerLeft = how)" @unblock="blockerLeft = 'odblokováno'" /></div>
        <div class="rq-line"><RequirementBlockerLine :blocker="blocker" today="2026-12-01" :suggest="suggest" :editable="false" /></div>
        <p class="st-muted" aria-live="polite">Záznam: {{ blocker.who }} — {{ blocker.reason }} · {{ blocker.since }}{{ blockerLeft ? ` · ${blockerLeft}` : "" }}</p>
        <div ref="depsHost" class="rq-line" />
        <div ref="depsRead" class="rq-line" />
      </div>
    </SettingsSection>
  </div>
</template>

<style scoped>
.requirement-lines-bar { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1rem; margin-bottom: .75rem; }
.requirement-lines-reset { min-height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--text); font: inherit; font-size: 13px; cursor: pointer;
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .requirement-lines-reset:hover { background: color-mix(in srgb, var(--text) 6%, transparent); } }
.requirement-lines-reset:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.requirement-lines-reset:active { scale: var(--atlas-press); }
.requirement-lines-tasks { margin: 0 0 .75rem; padding-left: 1.25rem; font-size: .875rem; color: var(--text-dim, var(--muted)); }
.requirement-lines-standalone { display: grid; gap: .25rem; max-width: 46rem; }
</style>
