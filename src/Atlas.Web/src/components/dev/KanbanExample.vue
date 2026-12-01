<script setup lang="ts">
import { onMounted, ref } from "vue";
import { MarkdownEditor } from "@atlas/markdown/vue";
import type { MarkdownPlugin, MarkdownRichValue } from "@atlas/markdown/core";
import type { Editor } from "@tiptap/core";
import "@atlas/markdown/styles/base.css";
import { createDocumentWidgets } from "../../documentWidgets";
import { createHeadingAnchorsPlugin } from "@atlas/markdown/plugins/heading-anchors";
import { createHeadingFoldPlugin } from "../../editor/headingFoldPlugin";
import { editorChrome, useEditorTheme } from "../../editor/editorSetup";
import { createRequirementsPlugin, type ProjectorHost } from "../../projector/requirementsPlugin";
import type { RequirementState } from "../../projector/requirementTypes";
import { setOverviewLevel } from "../../overview/overviewKinds";
import SettingsSection from "../settings/SettingsSection.vue";
import { Button } from "../ui/button";
import AiGlyph from "../ai/AiGlyph.vue";

/**
 * The requirements Kanban (Atlas 5.3, plan § 7c) as it is in the product: a deployment page in the real editor with its overview at the
 * level K (RequirementSummaryCard → kanban/RequirementKanban.vue). Local sample data (example.test), nothing is saved. A colleague and an
 * agent are played by remote transactions, the way the collaboration layer delivers them (y-sync's meta): one card moves on its own, a
 * bulk change of five or ten cards gathers into a stack and is dealt out. Why not „Požadavky: model v jednom editoru“: that one is the
 * whole biggest page for the model and its speed; this one is the Kanban's columns, words, lanes, questions and motion on a page of
 * seventeen requirements.
 */
const pageId = "00000000-0000-4000-8000-000000000053";
const theme = useEditorTheme();
const text = (value: string) => ({ type: "text", text: value });
const p = (value: string) => ({ type: "paragraph", content: [text(value)] });
const section = (title: string) => ({ type: "heading", attrs: { level: 2 }, content: [text(title)] });
const rq = (id: string, title: string, state: RequirementState, attrs: Record<string, string> = {}, ...lines: string[]) =>
  [{ type: "heading", attrs: { level: 3, headingId: id, direction: "internal", state, ...attrs }, content: [text(title)] }, ...lines.map(p)];
const value = ref({ format: "atlas-rich", version: 1, plugins: [{ id: "atlas-requirements", version: 4 }, { id: "heading-anchors", version: 1 }], document: { type: "doc", content: [
  p("Nasazení portálu pacienta (ukázková data, example.test)."),
  section("Portál pacienta"),
  ...rq("portal-ssl", "SSL certifikát pro domény portálu", "waiting_for_input", { direction: "inbound", party: "IT nemocnice" }, "do 4. 12. 2026", "Certifikát pro portal.example.test vystaví IT nemocnice."),
  ...rq("portal-install", "Instalace portálu na server", "planned", { party: "Tým nasazení" }, "do 11. 12. 2026"),
  ...rq("portal-dns", "DNS záznamy pro portál", "done", { direction: "inbound", party: "IT nemocnice", stateLabel: "předáno" }),
  ...rq("portal-sso", "Přihlášení přes AD nemocnice", "waiting_for_input", { direction: "inbound", party: "IT nemocnice" }),
  ...rq("portal-proxy", "Reverzní proxy", "in_progress", { party: "Tým nasazení" }),
  section("Strukturované dotazníky"),
  ...rq("forms-templates", "Šablony dotazníků", "blocked", { direction: "inbound", party: "Lékařský úsek", stateLabel: "eskalováno" }, "Blokováno: Lékařský úsek — chybí schválení primáře"),
  ...rq("forms-connector", "Konektor do NIS", "waiting_for_input", { direction: "inbound", party: "Dodavatel NIS", stateLabel: "u dodavatele" }, "do 27. 11. 2026"),
  ...rq("forms-training", "Školení sester pro dotazníky", "planned", { direction: "outbound", party: "Staniční sestry" }),
  ...rq("forms-test", "Testovací provoz dotazníků", "in_progress", { party: "Tým nasazení" }),
  ...rq("forms-pilot", "Pilotní provoz na interně", "in_progress", { party: "Tým nasazení", stateLabel: "k ověření" }),
  section("Informované souhlasy"),
  ...rq("consent-texts", "Texty souhlasů od právního oddělení", "waiting_for_input", { direction: "inbound", party: "Právní oddělení" }),
  ...rq("consent-sign", "Elektronický podpis souhlasů", "planned", { party: "Tým nasazení" }),
  ...rq("consent-template", "Šablona souhlasu v NIS", "in_progress", { direction: "inbound", party: "Právní oddělení", stateLabel: "k ověření" }),
  ...rq("consent-archive", "Archivace v NIS", "not_applicable", { direction: "inbound", party: "Dodavatel NIS" }),
  ...rq("consent-docs", "Předání dokumentace", "planned", { direction: "outbound", party: "IT nemocnice" }),
] } } as unknown as MarkdownRichValue);
const empty = async () => ({ definitions: [], warnings: [] });
const host = {
  spaceId: () => "gallery", pageId: () => pageId, parentId: () => null, pageTitle: () => "Nemocnice Horní Lhota — zakázka 2026", open: () => {}, isCatalog: () => false,
  api: { catalog: empty, definitions: empty, setCatalogPage: async (id: string, isCatalog: boolean) => ({ pageId: id, isCatalog }),
    createDeployment: async () => ({ id: "x", title: "x" }), pageRequirements: async () => ({ blocks: [] }), prerequisites: async () => [],
    dependents: async () => ({ key: "", rows: [] }), cycle: async () => ({ path: null }), searchRequirements: async () => [] },
} as unknown as ProjectorHost;
let editor: Editor | undefined;
const probe: MarkdownPlugin = { id: "kanban-example-probe", apiVersion: 1, create: () => ({ onCreate: context => { editor = context.editor; } }) };
const plugins = [createHeadingAnchorsPlugin(), createHeadingFoldPlugin(), ...createDocumentWidgets({ kind: "edit" }).filter(plugin => plugin.id !== "atlas-requirements"),
  createRequirementsPlugin({ host, offered: () => true }), probe];
onMounted(() => setOverviewLevel("requirements", pageId, "kanban"));

/** Someone else's change: one update moving these headings, as the collaboration layer applies it (not in this reader's undo). */
function remote(moves: readonly [id: string, state: RequirementState][]) {
  if (!editor) return;
  const tr = editor.state.tr;
  editor.state.doc.forEach((node, pos) => {
    const move = moves.find(([id]) => node.type.name === "heading" && node.attrs.headingId === id);
    if (move) { tr.setNodeAttribute(pos, "state", move[1]); tr.setNodeAttribute(pos, "stateLabel", ""); }
  });
  editor.view.dispatch(tr.setMeta("y-sync$", { isChangeOrigin: true }).setMeta("addToHistory", false));
}
const colleague = () => remote([["consent-texts", "done"]]);
const agent = () => remote([["portal-ssl", "done"], ["forms-test", "done"], ["portal-install", "in_progress"], ["forms-training", "in_progress"], ["consent-sign", "in_progress"]]);
const bigAgent = () => remote([["portal-ssl", "done"], ["forms-test", "done"], ["forms-pilot", "done"], ["consent-template", "done"],
  ["portal-install", "in_progress"], ["portal-sso", "in_progress"], ["forms-training", "in_progress"], ["consent-texts", "in_progress"], ["consent-sign", "in_progress"], ["consent-docs", "in_progress"]]);
const reset = () => { editor?.commands.setContent(value.value.document as never); setOverviewLevel("requirements", pageId, "kanban"); };
</script>

<template>
  <SettingsSection title="Kanban požadavků"
    description="Úroveň K posuvníku Detail v přehledu požadavků (NONE · S · M · K): dokument skryje sekce požadavků jako NONE a karta přehledu je nakreslí jako tabuli přes celou šířku pracovní plochy. Sloupce jsou stavy (Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo), za stavem nejvýš tři nejčastější vlastní stavy (čárkovaně), Netýká se je sbalené pod tabulí; pruhy jsou sekce stránky, Seskupit nabízí i stranu nebo nic. Karta se přesouvá tažením, Alt+←/→ nebo nabídkou čipu stavu a zapíše jen stav nadpisu (a slovo); do Blokováno a Čeká na vstup se zeptá, Esc přesun vrátí, tažení nabídne Zpět. Když se nevejde pět sloupců, ukáže jeden a přepínač s počty. Kdy ho použít: přehled a přesouvání požadavků jedné stránky podle stavu. Kdy ne: souhrn a čekání na strany je karta přehledu na S/M, požadavky napříč nasazeními jsou Přehled nasazení prostoru; tabule nasazení je samostatná tabule produktů a služeb jedné stránky.">
    <div class="kanban-example-bar">
      <Button variant="outline" size="sm" data-kanban-colleague @click="colleague">Kolega přesune kartu</Button>
      <Button variant="outline" size="sm" data-kanban-agent @click="agent"><AiGlyph :size="14" />AI přesune 5 karet</Button>
      <Button variant="outline" size="sm" data-kanban-big @click="bigAgent"><AiGlyph :size="14" />AI přesune 10 karet</Button>
      <Button variant="outline" size="sm" @click="reset">Obnovit ukázku</Button>
    </div>
    <p class="st-muted">Bez spolupráce v galerii nejsou vidět ukazatele ostatních; ve stránce je kreslí BoardPresence jako na tabuli a agent jede na svém balíčku. Omezený pohyb přepíná galerie nahoře: karty se jen prolnou.</p>
    <!-- The workspace of a page (the room the Kanban takes at K), wider than the gallery's column on a wide screen. -->
    <div class="workspace-content kanban-example-room">
      <!-- @vue-generic {'rich'} --><MarkdownEditor v-model="value" profile="rich" ariaLabel="Ukázková stránka nasazení" :plugins="plugins" v-bind="editorChrome" :fullscreenable="false"
        :class="[theme, 'atlas-document-editor', 'kanban-example-page']" />
    </div>
  </SettingsSection>
</template>

<style scoped>
.kanban-example-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.kanban-example-room { container: workspace-content / inline-size; min-width: 0; }
@media (min-width: 1240px) { .kanban-example-room { width: min(100vw - 64px, 1856px); margin-left: calc(50% - min(50vw - 32px, 928px)); } }
</style>
