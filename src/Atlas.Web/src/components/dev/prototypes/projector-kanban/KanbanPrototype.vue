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
import { animateAtlas, FEEDBACK_HOLD_MS, literalMs, motionMs, prefersReducedMotion, travelTiming } from "../../../../motion/aiMotion";
import BoardPresence from "../../../boards/canvas/BoardPresence.vue";
import ChannelBadge from "../../../ChannelBadge.vue";
import CollaboratorAvatars from "../../../CollaboratorAvatars.vue";
import RelativeTime from "../../../RelativeTime.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import type { RemoteDrag } from "../../../../boards/boardSession";
import type { CollaborationPeer } from "../../../../collaborationPresence";
import { userColor } from "../../../../live/collaboratorColors";
import ProtoRequirementRow from "../projector53/ProtoRequirementRow.vue";
import RequirementKanban from "./RequirementKanban.vue";
import {
  agentMoves, applyMoves, columnStates, personMove, progressOf, sampleBoard, sceneAgent, scenePerson, sections, type Author, type Grouping, type KanbanRequirement,
} from "./data";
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
const dockTab = ref("requirement");
const dockTabs = [{ id: "requirement", label: "Požadavek", icon: "list-checks" }, { id: "activity", label: "Historie", icon: "history" }];
function openCard(key: string) { selected.value = key; dockOpen.value = true; dockTab.value = "requirement"; }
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
/** The travels of this view (other animations of a card, a glow, are not touched). */
const FLIP = "kb-flip";
/** Where each card travelled in the last change and how long (the scene's pointers follow them). */
const moves = new Map<string, { from: DOMRect; to: DOMRect; duration: number }>();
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
  moves.clear();
  const elements = [...root.querySelectorAll<HTMLElement>("[data-kb-key]")].filter(element => element.offsetParent);
  elements.forEach(element => element.getAnimations().forEach(animation => { if (animation.id === FLIP) animation.cancel(); }));
  let entering = 0;
  for (const element of elements) {
    const old = was.get(element.dataset.kbKey!), rect = element.getBoundingClientRect();
    if (!old) {
      animateAtlas(element, [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { duration: motionMs(element, "--atlas-motion-slow"), delay: Math.min(entering++, 8) * 40 });
      continue;
    }
    const dx = old.left - rect.left, dy = old.top - rect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    const timing = travelTiming(element, Math.hypot(dx, dy));
    moves.set(element.dataset.kbKey!, { from: old, to: rect, duration: timing.duration });
    // Reduced motion: no travel; the card fades in at its new place.
    const resized = Math.abs(old.width / rect.width - 1) > 0.3;
    const animation = reduced ? animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }])
      : animateAtlas(element, [{ translate: `${dx}px ${dy}px`, opacity: resized ? 0.35 : 1 }, { translate: "0 0", opacity: 1 }], timing);
    if (animation) animation.id = FLIP;
  }
  if (fades) root.querySelectorAll<HTMLElement>("[data-kb-fade]").forEach(element => animateAtlas(element, [{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(element, "--atlas-motion-slow") }));
}
const reset = () => { stopScene(); items.value = sampleBoard(); selected.value = ""; activity.value = []; };

/**
 * The scene „AI přesouvá požadavky“, played by the collaboration layer's own marks: the agent and a colleague among the page's
 * collaborators (CollaboratorAvatars), their pointers with their names (BoardPresence: an agent's arrow in the AI gradient), each changed
 * card in their colour with their name for a moment (the agent's with the AI glow), and the change in the page dock's Historie. The agent's
 * one bulk call (projector_update_requirements) arrives as one update; the view takes it in requirement by requirement, a step apart (as
 * live/agentReveal.ts types an agent's text in word by word), so each card is seen going and its columns grow and shrink with it. The
 * colleague's own move comes in meanwhile.
 */
const remote = ref<RemoteDrag[]>([]);
const peers = ref<CollaborationPeer[]>([]);
const changedBy = ref<Record<string, Author>>({});
const activity = ref<{ id: number; author: Author; text: string; at: string }[]>([]);
const scene = ref(false);
const timers = new Set<ReturnType<typeof setTimeout>>();
const later = (ms: number, run: () => void) => { const timer = setTimeout(() => { timers.delete(timer); run(); }, ms); timers.add(timer); };
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function stopScene() { timers.forEach(clearTimeout); timers.clear(); remote.value = []; peers.value = []; changedBy.value = {}; scene.value = false; }
onBeforeUnmount(() => timers.forEach(clearTimeout));
const person = (author: Author) => author.id.replace(/^ai:/, "");
const colorOf = (author: Author) => userColor(person(author));
const peerOf = (author: Author, clientId: number): CollaborationPeer => ({ clientId, id: author.id, name: author.name, color: colorOf(author), cursorAvailable: false, writing: author.agent });
function pointer(author: Author, at?: { x: number; y: number }) {
  remote.value = [...remote.value.filter(user => user.userId !== author.id), ...(at ? [{ userId: author.id, displayName: author.name, color: colorOf(author), dragging: [], cursor: at }] : [])];
}
function mark(author: Author, key: string, ms: number) {
  changedBy.value = { ...changedBy.value, [key]: author };
  later(ms, () => { const { [key]: _gone, ...rest } = changedBy.value; changedBy.value = rest; });
}
const log = (author: Author, text: string) => { activity.value = [{ id: activity.value.length + 1, author, text, at: new Date().toISOString() }, ...activity.value]; };
/** A card's place in the page's coordinates (the presence layer lies over the page), the pointer on its state icon. */
function at(rect: DOMRect) { const page = stage.value!.getBoundingClientRect(); return { x: rect.left - page.left + 22, y: rect.top - page.top + 22 }; }
const shownCard = (key: string) => [...stage.value?.querySelectorAll<HTMLElement>(`[data-kb-key="${key}"]`) ?? []].find(element => element.offsetParent);

function playScene() {
  stopScene();
  scene.value = true;
  items.value = sampleBoard(); grouping.value = ""; selected.value = "";
  setOverviewLevel(kind, scope, "kanban");
  dockOpen.value = true; dockTab.value = "activity";
  const root = stage.value!, step = motionMs(root, "--atlas-motion-slow") * 3, hold = literalMs(root, FEEDBACK_HOLD_MS * 2);
  later(step * 1.5, () => {
    // Both arrive among the page's collaborators; the agent shows only while it writes (LivePageWrites).
    peers.value = [peerOf(scenePerson, 2), peerOf(sceneAgent, 4)];
    const own = shownCard(personMove.key);
    if (own) { const place = at(own.getBoundingClientRect()); pointer(scenePerson, { x: place.x + 140, y: place.y + 40 }); }
    pointer(sceneAgent, { x: root.clientWidth - 260, y: 70 });
    later(step, () => {
      // The agent's bulk call: one update and one entry of the page's activity, taken in by the view one requirement after another.
      log(sceneAgent, "označil(a) 2 požadavky jako hotové a 3 přesunul(a) do Rozpracováno (projector_update_requirements)");
      agentMoves.forEach((move, index) => {
        later(index * step, () => { const card = shownCard(move.key); if (card) pointer(sceneAgent, at(card.getBoundingClientRect())); });
        later(index * step + step / 2, async () => {
          items.value = applyMoves(items.value, [move]);
          await frame();
          const travel = moves.get(move.key);
          if (travel) pointer(sceneAgent, at(travel.to));
          mark(sceneAgent, move.key, (travel?.duration ?? 0) + hold);
        });
      });
      const last = agentMoves.length * step;
      // The colleague, in her own update, while the agent is at its second card.
      later(step * 1.2, () => { const card = shownCard(personMove.key); if (card) pointer(scenePerson, at(card.getBoundingClientRect())); });
      later(step * 1.8, async () => {
        items.value = applyMoves(items.value, [personMove]);
        log(scenePerson, `přesunul(a) „${items.value.find(item => item.key === personMove.key)?.title}“ do Hotovo`);
        await frame();
        const travel = moves.get(personMove.key);
        if (travel) pointer(scenePerson, at(travel.to));
        mark(scenePerson, personMove.key, (travel?.duration ?? 0) + hold);
        later(step * 1.5, () => pointer(scenePerson));
      });
      later(last + step, () => { pointer(sceneAgent); peers.value = peers.value.filter(peer => peer.id !== sceneAgent.id); });
      later(last + hold + step, () => { peers.value = []; scene.value = false; });
    });
  });
}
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
        <button type="button" class="md-btn kbp-reset" :disabled="scene" @click="playScene"><AtlasIcon name="play" :size="14" />Scéna: AI přesouvá požadavky</button>
        <button type="button" class="md-btn kbp-reset" @click="reset"><AtlasIcon name="refresh-cw" :size="14" />Obnovit ukázku</button>
      </div>
    </header>

    <div class="kbp-stage">
      <article ref="stage" class="kbp-paper" aria-label="Ukázková stránka nasazení" :data-level="level">
        <div class="kbp-title-row">
          <h1 class="kbp-title">Nemocnice Horní Lhota — zakázka 2026</h1>
          <CollaboratorAvatars v-if="peers.length" class="kbp-peers" :peers="peers" />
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
          :changed-by="changedBy" @change="items = $event" @open="openCard" />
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
        <!-- Others on the page: the board's presence layer (pointers with names, an agent's in the AI look), over the page. -->
        <BoardPresence class="kbp-presence" :remote="remote" :viewport="{ x: 0, y: 0, zoom: 1 }" />
      </article>

      <WorkspaceSidePanel v-model:open="dockOpen" label="Panel stránky" :tabs="dockTabs" :active-tab="dockTab" :min-width="360" :default-width="400" :auto-focus="false"
        @update:active-tab="dockTab = $event">
        <!-- Historie (the page dock's tab): what changed on the page and who, as Co se změnilo says it (ChangeRow's parts: avatar, „AI“, the channel, the time). -->
        <div v-if="dockTab === 'activity'" class="kbp-dock">
          <TransitionGroup v-if="activity.length" tag="ul" name="kbp-activity" class="kbp-activity">
            <li v-for="entry in activity" :key="entry.id" class="kbp-activity-row" :data-ai="entry.author.agent || undefined">
              <SubjectAvatar kind="user" :name="entry.author.name.split(' · ')[0]" :user-id="person(entry.author)" size="sm" />
              <span class="kbp-activity-copy">
                <span><strong>{{ entry.author.name.split(' · ')[0] }}</strong> {{ entry.text }}</span>
                <span class="kbp-activity-meta">
                  <span v-if="entry.author.agent" class="kbp-activity-ai" title="Změna s AI">AI</span>
                  <ChannelBadge v-if="entry.author.channel" :channel="entry.author.channel" :token="entry.author.client ? { id: entry.author.client, name: entry.author.client, revoked: false } : null" client />
                  <RelativeTime :value="entry.at" />
                </span>
              </span>
            </li>
          </TransitionGroup>
          <p v-else class="st-muted">Zatím žádné změny. Spusťte „Scéna: AI přesouvá požadavky“.</p>
        </div>
        <div v-else class="kbp-dock">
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
          <li>„Scéna: AI přesouvá požadavky“: agent jedním voláním označí dva požadavky jako hotové a tři přesune do Rozpracováno, kolegyně mezitím přesune jeden sama. Vidět je ukazatel se jménem, karty jedna po druhé, jméno a kanál na kartě a záznam v Historii panelu stránky. S omezeným pohybem (přepínač nahoře v galerii) se karty jen prolnou.</li>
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
.kbp-paper { container: workspace-content / inline-size; position: relative; flex: 1; min-width: 0; padding: 22px 28px 28px; }
.kbp-presence { z-index: 3; }
.kbp-peers { margin-left: auto; }
.kbp-reset:disabled { opacity: .55; cursor: default; }
.kbp-activity { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.kbp-activity-row { display: flex; gap: 10px; align-items: flex-start; padding: 8px 6px; border-radius: 8px; font-size: 13px; line-height: 1.4; }
.kbp-activity-row[data-ai] { background: var(--ai-wash, color-mix(in srgb, var(--accent) 5%, transparent)); }
.kbp-activity-copy { display: grid; gap: 3px; min-width: 0; }
.kbp-activity-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 12px; color: var(--muted); }
/* The word „AI“ of the page history and Co se změnilo (ChangeRow), never the glyph: a fact about the row. */
.kbp-activity-ai { padding: 0 5px; border-radius: 4px; font-size: 10px; font-weight: 700; line-height: 16px; color: var(--ai-ink, var(--accent)); background: var(--ai-wash-strong, var(--hover)); border: 1px solid var(--ai-line, var(--line)); }
.kbp-activity-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out); }
.kbp-activity-enter-from { opacity: 0; translate: 0 calc(var(--atlas-rise) * -1); }
.kbp-activity-move { transition: translate var(--atlas-motion-base) var(--atlas-ease-out); }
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
