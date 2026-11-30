<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import "@atlas/markdown/styles/base.css";
import "../../../../projector/requirements.css";
import "../../../../projector/requirementHeading.css";
import AtlasIcon from "../../../AtlasIcon.vue";
import FilterMenu from "../../../settings/FilterMenu.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import { Switch } from "../../../ui/switch";
import OverviewLevelSlider from "../../../../overview/OverviewLevelSlider.vue";
import { overviewLevel, registerOverviewKind, setOverviewLevel } from "../../../../overview/overviewKinds";
import { animateAtlas, motionMs, prefersReducedMotion, travelTiming } from "../../../../motion/aiMotion";
import ProtoRequirementRow from "../projector53/ProtoRequirementRow.vue";
import RequirementKanban from "./RequirementKanban.vue";
import { columnStates, progressOf, sampleBoard, sections, type Grouping, type KanbanRequirement } from "./data";
import "../../../settings/settings.css";

/**
 * Prototype 5.3: Kanban as a fourth step of the requirements' Detail (NONE · S · M · K), the same slider in the same place, kept as the
 * level is (overviewKinds.ts, per page in this browser). The requirements stay headings of the document; the Kanban is a view of them.
 * Switching moves every requirement from its row to its card (FLIP over the motion tokens, a fade under reduced motion), a change of
 * state moves the card to its column the same way. A card opens in the page's dock (WorkspaceSidePanel) as the heading it is.
 * Development only: local sample data, nothing is saved.
 */
const kind = "proto-requirements-kanban", scope = "proto-kanban-page";
const levels = [
  { id: "none", label: "NONE · bez požadavků", short: "Bez" },
  { id: "s", label: "S · jen nadpisy" },
  { id: "m", label: "M · s poznámkami" },
  { id: "kanban", label: "K · kanban", short: "K" },
];
// The slider reads its levels from the kind; the prototype's kind is the product's requirements with one step more.
registerOverviewKind({ kind, label: "Požadavky (prototyp)", collect: () => [], card: {}, readCard: {}, levels, defaultLevel: "m" });
const level = overviewLevel(kind, scope);

const today = "2026-11-30";
const items = ref<KanbanRequirement[]>(sampleBoard());
const editable = ref(true);
const grouping = ref<Grouping>("");
const groupings = [
  { value: "", label: "Bez seskupení", icon: "columns-3" },
  { value: "section", label: "Podle sekcí", icon: "list-tree" },
  { value: "party", label: "Podle strany", icon: "users" },
];
const progress = computed(() => progressOf(items.value));
const docSections = computed(() => sections.map(name => ({ name, items: items.value.filter(item => item.section === name) })).filter(section => section.items.length));

// The page's dock: a card opens its requirement there; the switch opens and closes it to try the room it takes.
const dockOpen = ref(false);
const selected = ref("");
const selectedItem = computed(() => items.value.find(item => item.key === selected.value));
function openCard(key: string) { selected.value = key; dockOpen.value = true; }
function showInDocument(key: string) {
  setOverviewLevel(kind, scope, "m");
  void nextTick(() => setTimeout(() => document.getElementById(`proto-rq-${key}`)?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" }), 50));
}

// The gallery has no app shell to set the theme on <html> (App.vue does): the prototype sets it itself and gives it back on leaving.
const html = document.documentElement, modeBefore = html.dataset.mode;
const dark = ref(modeBefore === "dark");
watch(dark, value => { html.dataset.mode = value ? "dark" : "light"; });
onBeforeUnmount(() => { if (modeBefore === undefined) delete html.dataset.mode; else html.dataset.mode = modeBefore; });

/**
 * The rearrangement: every requirement (`data-kb-key`, a row or a card) is measured before the change and travels from there to its new
 * place (translate only: a row and a card differ too much in size to scale text between them; a big change of size fades a little). What
 * is new rises in with the list stagger, the columns and section titles fade in. A running travel is measured where it is, so a quick
 * second change goes on from there. Reduced motion: a fade.
 */
const stage = ref<HTMLElement>();
let before: Map<string, DOMRect> | undefined;
let framesChanged = false;
watch([level, items, grouping], ([next], [previous]) => {
  if (next !== "kanban" && previous !== "kanban") return;
  if (!stage.value) return;
  framesChanged ||= next !== previous;
  // A hidden copy (the column of a folded „hotovo“) has no box: only what is shown is measured.
  before ??= new Map([...stage.value.querySelectorAll<HTMLElement>("[data-kb-key]")].map(element => [element.dataset.kbKey!, element.getBoundingClientRect()] as const)
    .filter(([, rect]) => rect.width > 0));
  void nextTick(play);
}, { flush: "pre" });
function play() {
  const was = before, root = stage.value, fades = framesChanged;
  before = undefined; framesChanged = false;
  if (!was || !root) return;
  const reduced = prefersReducedMotion(root);
  const elements = [...root.querySelectorAll<HTMLElement>("[data-kb-key]")].filter(element => element.offsetParent);
  elements.forEach(element => element.getAnimations().forEach(animation => animation.cancel()));
  let entering = 0;
  for (const element of elements) {
    const old = was.get(element.dataset.kbKey!), rect = element.getBoundingClientRect();
    if (!old) {
      animateAtlas(element, [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { duration: motionMs(element, "--atlas-motion-slow"), delay: Math.min(entering++, 8) * 40 });
      continue;
    }
    const dx = old.left - rect.left, dy = old.top - rect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    if (reduced) { animateAtlas(element, [{ opacity: 0.25 }, { opacity: 1 }]); continue; }
    const resized = Math.abs(old.width / rect.width - 1) > 0.3;
    animateAtlas(element, [{ translate: `${dx}px ${dy}px`, opacity: resized ? 0.35 : 1 }, { translate: "0 0", opacity: 1 }], travelTiming(element, Math.hypot(dx, dy)));
  }
  if (fades) root.querySelectorAll<HTMLElement>("[data-kb-fade]").forEach(element => animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(element, "--atlas-motion-slow") }));
}
const reset = () => { items.value = sampleBoard(); selected.value = ""; };
</script>

<template>
  <div class="kbp">
    <header class="kbp-intro">
      <p class="kbp-eyebrow">Prototyp Atlas 5.3 · jen ve vývoji, nic se neukládá</p>
      <h2>Požadavky jako Kanban</h2>
      <p class="st-muted">Kanban je další krok přepínače Detail v přehledu požadavků: NONE · S · M · K. Požadavky zůstávají nadpisy stránky; Kanban je jen jiný pohled na ně. Sloupce jsou stavy, přesun karty mění stav.</p>
      <div class="kbp-controls">
        <label class="kbp-switch"><Switch v-model="editable" />Úpravy</label>
        <label class="kbp-switch"><Switch v-model="dockOpen" />Panel stránky</label>
        <label class="kbp-switch"><Switch v-model="dark" />Tmavý vzhled</label>
        <button type="button" class="md-btn kbp-reset" @click="reset"><AtlasIcon name="refresh-cw" :size="14" />Obnovit ukázku</button>
      </div>
    </header>

    <div class="kbp-stage">
      <article ref="stage" class="kbp-paper" aria-label="Ukázková stránka nasazení" :data-level="level">
        <div class="kbp-title-row">
          <h1 class="kbp-title">Nemocnice Horní Lhota — zakázka 2026</h1>
          <!-- The progress next to the title: done of all that apply, the bar split by state as the summary's. -->
          <span class="kbp-progress atlas-requirement-summary-view" role="progressbar" aria-label="Hotovo" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progress.percent">
            <span>{{ progress.done }} z {{ progress.all }} hotovo · {{ progress.percent }} %</span>
            <span class="kbp-progress-bar" aria-hidden="true">
              <i v-for="state in [...columnStates].reverse()" :key="state" :data-tone="state" :style="{ flexGrow: progress.counts[state] }" />
            </span>
          </span>
        </div>

        <!-- The overview card's head as on a deployment page: its name, the Detail slider (one step more), and in Kanban its grouping. -->
        <div class="kbp-card-head">
          <span class="kbp-card-name"><AtlasIcon name="list-checks" :size="16" />Požadavky</span>
          <FilterMenu v-if="level === 'kanban'" v-model="grouping" :options="groupings" label="Seskupit" icon="rows-3" class="settings-ui" />
          <span class="kbp-level settings-ui"><OverviewLevelSlider :kind="kind" :scope="scope" /></span>
        </div>

        <p v-if="level === 'none'" class="st-muted kbp-none">Požadavky jsou skryté (Detail NONE); stránka ukazuje jen přehled.</p>
        <RequirementKanban v-else-if="level === 'kanban'" :items="items" :editable="editable" :today="today" :grouping="grouping" :selected="dockOpen ? selected : ''"
          @change="items = $event" @open="openCard" />
        <template v-else>
          <section v-for="section in docSections" :key="section.name" class="kbp-section">
            <h3 data-kb-fade>{{ section.name }}</h3>
            <div class="kbp-rows">
              <div v-for="item in section.items" :key="item.key" :data-kb-key="item.key">
                <ProtoRequirementRow :item="item" :items="items" :editable="editable" :today="today" interaction="blocker" variant="line" :detail="level as 's' | 'm'"
                  @change="items = $event as KanbanRequirement[]" @jump="showInDocument" />
              </div>
            </div>
          </section>
        </template>
      </article>

      <WorkspaceSidePanel v-model:open="dockOpen" label="Panel stránky" :min-width="360" :default-width="400" :auto-focus="false">
        <div class="kbp-dock">
          <template v-if="selectedItem">
            <p class="kbp-dock-where"><AtlasIcon name="file-text" :size="14" />{{ selectedItem.section }}</p>
            <ProtoRequirementRow :key="selectedItem.key" :item="selectedItem" :items="items" :editable="editable" :today="today" interaction="blocker" variant="line" detail="m"
              @change="items = $event as KanbanRequirement[]" @jump="openCard" />
            <p class="st-muted kbp-dock-note">Totéž, co nadpis požadavku ve stránce: stav, strana, závislosti, blokace a poznámky se upravují tady i tam.</p>
            <button type="button" class="md-btn kbp-reset" @click="showInDocument(selectedItem.key)"><AtlasIcon name="arrow-up-right" :size="14" />Ukázat ve stránce (M)</button>
          </template>
          <p v-else class="st-muted">Klikněte na kartu v Kanbanu: otevře se tady jako nadpis požadavku.</p>
        </div>
      </WorkspaceSidePanel>
    </div>

    <div class="kbp-notes">
      <section>
        <h3>Vyzkoušejte</h3>
        <ol>
          <li>Posuňte Detail na K (nebo klávesa K na posuvníku): řádky se přesunou do sloupců. Zpět na M se vrátí.</li>
          <li>Přetáhněte „Instalaci portálu“ do sloupce Blokováno: karta se zeptá, kdo a proč blokuje. Esc přesun vrátí.</li>
          <li>Přetáhněte kartu do Čeká na vstup: zeptá se, na koho čekáme (adresář nebo text).</li>
          <li>Klávesnice: Tab na kartu, šipky mezi kartami, Alt+←/→ přesune kartu do sousedního sloupce; ikona stavu otevře nabídku stavů.</li>
          <li>„+ Požadavek“ dole ve sloupci: napište název a Enter, pole zůstane pro další.</li>
          <li>Klikněte na název karty: požadavek se otevře v panelu stránky. Zkuste šířku s panelem i bez něj.</li>
          <li>Seskupit podle sekcí nebo podle strany: každá sekce (strana) je pruh se stejnými sloupci.</li>
        </ol>
      </section>
      <section>
        <h3>Jak to funguje</h3>
        <p>Sloupce jsou stavy: Blokováno (první, jako v souhrnu), Neřešeno → Čeká na vstup → Rozpracováno → Hotovo. Netýká se je sbalené pod tabulí; když se pět sloupců nevejde (panel stránky, postranní panel), sbalí se tam i Hotovo a čtyři rozpracované sloupce zůstanou v jedné řadě. Pořadí karet ve sloupci je pořadí ve stránce (a „Řadit“ přehledu). Karta nese čipy nadpisu: strana, termín, na co čeká, kdo blokuje, sekce. Sloupce se řadí podle místa, ne podle obrazovky: při užší ploše se zalomí, na telefonu jsou pod sebou.</p>
      </section>
      <section>
        <h3>Data a migrace</h3>
        <ul>
          <li>Datový model beze změny: Kanban čte nadpisy požadavků, přesun zapíše stav nadpisu (jako čip stavu).</li>
          <li>Úroveň „kanban“ přibude do úrovní přehledu požadavků (requirementLevels), ukládá se jako dnešní úroveň.</li>
          <li>Seskupení je volba pohledu v prohlížeči (jako Řadit a Stav).</li>
          <li>Migrace: žádná.</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.kbp { display: grid; gap: 20px; min-width: 0; }
.kbp-intro h2 { margin: 2px 0 4px; }
.kbp-intro p { margin: 0; }
.kbp-eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--accent-ink, var(--accent)); }
.kbp-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 14px; }
.kbp-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; }
.kbp-reset { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px; border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer; justify-self: start; }
.kbp-reset:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.kbp-reset:active { scale: var(--atlas-press); }
.kbp-stage { display: flex; min-width: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--paper, var(--bg)); }
/* Kanban takes the workspace's width, not the reading measure: the stage leaves the gallery's 1168 px column on a wide screen. */
@media (min-width: 1240px) { .kbp-stage { width: min(100vw - 64px, 1856px); margin-left: calc(50% - min(50vw - 32px, 928px)); } }
/* The demo dock sits in the box instead of the viewport (in the app it is sticky at 100dvh). */
.kbp-stage :deep(.workspace-panel:not(.is-overlay)) { position: relative; height: auto; align-self: stretch; }
.kbp-paper { container: workspace-content / inline-size; flex: 1; min-width: 0; padding: 22px 28px 28px; }
.kbp-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-bottom: 14px; }
.kbp-title { margin: 0; min-width: 0; font-size: 1.625rem; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
.kbp-progress { display: inline-flex; align-items: center; gap: 10px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; font-weight: 600;
  color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.kbp-progress-bar { display: flex; gap: 2px; width: 6rem; height: 6px; overflow: hidden; border-radius: 999px; background: color-mix(in srgb, var(--text) 7%, transparent); }
.kbp-progress-bar i { flex-basis: 0; background: var(--tone); transition: flex-grow var(--atlas-motion-slow) var(--atlas-ease-out); }
.kbp-progress-bar i[data-tone="done"] { --tone: var(--rq-tone-done); }
.kbp-progress-bar i[data-tone="in_progress"] { --tone: var(--rq-tone-in_progress); }
.kbp-progress-bar i[data-tone="waiting_for_input"] { --tone: var(--rq-tone-waiting_for_input); }
.kbp-progress-bar i[data-tone="blocked"] { --tone: var(--rq-tone-blocked); }
.kbp-progress-bar i[data-tone="planned"] { --tone: transparent; }
.kbp-card-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-bottom: 16px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; }
.kbp-card-name { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; font-weight: 650; }
/* Four steps need a little more track than three (the product's slider is 9.5rem for NONE · S · M). */
.kbp-level :deep(.overview-level-scale) { width: 12rem; }
.kbp-none { margin: 8px 0 0; }
.kbp-section h3 { margin: 18px 0 6px; font-size: 1.125rem; }
.kbp-rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.kbp-dock { display: grid; gap: 12px; padding: 4px 16px 16px; }
.kbp-dock :deep(.proto-rq) { margin: 0; }
.kbp-dock-where { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; color: var(--text-dim, var(--muted)); }
.kbp-dock-note { margin: 0; font-size: 12.5px; }
.kbp-notes { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 14px 24px; font-size: 13.5px; }
.kbp-notes h3 { margin: 0 0 4px; font-size: 13px; }
.kbp-notes p { margin: 0; }
.kbp-notes ul, .kbp-notes ol { display: grid; gap: 4px; margin: 0; padding-left: 18px; }
@media (max-width: 760px) { .kbp-paper { padding: 14px 14px 20px; } }
</style>
