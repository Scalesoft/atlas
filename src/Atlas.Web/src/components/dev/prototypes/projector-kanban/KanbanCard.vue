<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../ui/tooltip";
import RequirementStateMenu from "../../../../projector/RequirementStateMenu.vue";
import { directionIcons, stateIcons } from "../../../../projector/requirementLook";
import { partyName, partyPrefix, requirementStateLabel } from "../../../../projector/requirementSummary";
import t from "../../../../i18n/projector";
import { formatShortDate } from "../../../../formatDate";
import type { RequirementState } from "../../../../projector/requirementTypes";
import { motionMs } from "../../../../motion/aiMotion";
import BlockerLine from "../projector53/BlockerLine.vue";
// The state menu's popover look (`.proto-popover`) is the 5.3 rows' own, defined with them: loaded here for the card's popover too.
import "../projector53/ProtoRequirementRow.vue";
import { awaitedOf, block, suggestContacts, type Blocker } from "../projector53/data";
import { fills, type KanbanRequirement, type Palette } from "./data";
import RequirementPeek from "./RequirementPeek.vue";

/**
 * Prototype 5.3: a requirement as a Kanban card. The heading's own chips in a compact form (who, deadline, what it waits for, who blocks)
 * under its title; the state icon is the heading's state chip (its menu, RequirementStateMenu, the keyboard's way to move a card). A
 * card dropped into „blokováno“ or „čeká na vstup“ asks at the same chip what the state menu asks: who blocks (5.3's blocker line), on
 * whom we wait (the menu's party question). Esc there takes the move back.
 */
const props = defineProps<{
  item: KanbanRequirement; items: readonly KanbanRequirement[]; editable: boolean; today: string; showSection: boolean; selected: boolean;
  /** Draggable (the wide board; with one column shown the state menu moves a card). */
  movable: boolean;
  /** The question a move into the card's column asks, "" none. */
  asking: "" | "blocked" | "waiting_for_input";
  /** How strongly the card wears its state (the prototype's „Barvy“). */
  palette: Palette;
  /** The preview on hover or focus of the title (off while a card is carried or dropped). */
  peek: boolean;
  /** Its word of „Vlastní…“ when the word has no column of its own: a chip („eskalováno“). Who changed a card the page history says, not the card. */
  word: string;
}>();
const emit = defineEmits<{
  change: [items: KanbanRequirement[]]; state: [state: RequirementState, party?: string, partyContactId?: string]; open: []; answered: []; cancel: [];
  step: [direction: "up" | "down" | "left" | "right"]; move: [direction: -1 | 1]; dragstart: [event: DragEvent]; dragend: [];
  /** „Vlastní…“ of the state menu: the heading's own word and the state it counts as ("" goes back to the state's name). */
  label: [word: string, state: RequirementState];
}>();

const open = ref(false);
const mode = ref<"rows" | "waiting" | "blocker">("rows");
const chip = ref<HTMLElement>();
let answered = false;
// The blocker line saves what it holds when it loses the keys, Esc too; after a move Esc means „take the move back“, not „save“.
let escaping = false;
// The question opens once the card has arrived in its column (the travel's time), anchored where the card now is.
watch(() => props.asking, asking => {
  if (!asking) return;
  answered = false; escaping = false;
  mode.value = asking === "blocked" ? "blocker" : "waiting";
  // A card that moved to another column is a new card: its chip (where the tokens, the preview's slow-down too, are read) is there after
  // the mount. The longest travel is base × 1.25 (travelTiming); a question taken back before it opens (Esc, the move undone) stays closed.
  void nextTick(() => setTimeout(() => { if (props.asking === asking) open.value = true; },
    motionMs(chip.value ?? document.documentElement, "--atlas-motion-base") * 1.25));
}, { immediate: true });
function setOpen(value: boolean) {
  open.value = value;
  if (value) { if (!props.asking) mode.value = "rows"; return; }
  if (props.asking) { if (answered) emit("answered"); else emit("cancel"); }
}
const pick = (state: RequirementState, party?: string, partyContactId?: string) => {
  answered = true;
  if (state === "blocked" && !props.asking) { emit("state", state); return; }
  emit("state", state, party, partyContactId);
};
// The menu asks on whom we wait in its own panel; from a move, its „Zpět“ takes the move back.
const back = () => { if (props.asking) setOpen(false); else mode.value = "rows"; };
const unanswer = () => { answered = false; setOpen(false); };
const onKeydown = (event: KeyboardEvent) => { if (event.key === "Escape") escaping = true; };
function onBlock(blocker: Blocker) {
  if (escaping) return;
  answered = true; emit("change", block(props.items, props.item.key, blocker) as KanbanRequirement[]); }

const awaited = computed(() => awaitedOf(props.items, props.item));
/** „čeká na blokované: …“ when one of them is blocked, else „čeká na 2 prerekvizity“ (the heading's readiness chip). */
const awaitedText = computed(() => {
  const blocked = awaited.value.find(other => other.state === "blocked");
  return blocked ? t.readiness.waitingForBlocked(blocked.title) : t.readiness.waitingForPrerequisites(awaited.value.length);
});
// A calendar day („2026-12-04“) read at noon, so no time zone moves it; the year shows only outside the prototype's year.
const shortDate = (iso: string) => formatShortDate(`${iso}T12:00`, new Date(`${props.today}T12:00`));
const overdue = computed(() => !!props.item.deadline && props.item.deadline < props.today && props.item.state !== "done");

/** ↑↓←→ walk the cards, Alt+←/→ moves this one a column, Enter opens it; the drag's keyboard alternative. */
function keys(event: KeyboardEvent) {
  const arrows = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as const;
  const direction = arrows[event.key as keyof typeof arrows];
  if (!direction || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (event.altKey) { if (props.editable && (direction === "left" || direction === "right")) emit("move", direction === "left" ? -1 : 1); return; }
  emit("step", direction);
}
</script>

<template>
  <article class="kb-card" :data-kb-key="item.key" :data-state="item.state" :data-tone="item.state" :data-palette="palette" :data-filled="fills[palette].includes(item.state) || undefined" :class="{ 'is-selected': selected, 'is-created': item.created }"
    :draggable="movable" @dragstart="emit('dragstart', $event)" @dragend="emit('dragend')">
    <!-- The state's icon, large, as the card's background (decorative; the state chip below is the control). -->
    <span class="kb-mark" aria-hidden="true"><AtlasIcon :name="stateIcons[item.state]" :size="84" /></span>
    <!-- What the heading holds, at a glance: hover or focus the title (the compact card leaves its texts out). -->
    <Tooltip :delay-duration="450" :disabled="open || !peek">
      <TooltipTrigger as-child>
        <button type="button" class="kb-title" :aria-label="`${item.title}. Otevřít; šipky mezi kartami, Alt+šipka přesune do sousedního sloupce`" @click="emit('open')" @keydown="keys">
          {{ item.title }}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" align="start" :side-offset="12" :collision-padding="16" class="kb-peek-root">
        <RequirementPeek :item="item" :items="items" :today="today" />
      </TooltipContent>
    </Tooltip>
    <!-- The title takes the card's whole width; the state chip (its menu) leads the row of chips under it. -->
    <span class="kb-chips rq-chips">
      <!-- The state chip and the party share the first line: the party's name gives way, the icon never sits alone. -->
      <span class="kb-lead rq-chips">
      <Popover :open="open" @update:open="setOpen">
        <PopoverTrigger as-child>
          <button ref="chip" type="button" class="kb-state" :data-tone="item.state" :disabled="!editable" :aria-label="`Stav: ${requirementStateLabel(item.state)}. Změnit…`"
            :title="requirementStateLabel(item.state)">
            <AtlasIcon :name="stateIcons[item.state]" :size="15" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" class="w-auto p-3 proto-popover overflow-visible">
          <div v-if="mode === 'blocker'" class="kb-blocker-panel" @keydown.capture="onKeydown">
            <p class="kb-ask">Kdo a co blokuje „{{ item.title }}“?</p>
            <BlockerLine :item="item" :today="today" :editable="editable" autofocus @save="onBlock" @unblock="unanswer" @leave="setOpen(false)" />
          </div>
          <div v-else class="md-context-menu proto-state-menu kb-state-menu" role="menu" aria-label="Stav požadavku">
            <RequirementStateMenu :state="item.state" :state-label="item.stateLabel ?? ''" :label="(word, state) => emit('label', word, state)" :party="item.party" :party-contact-id="item.partyContactId" :missing="awaited.length" :focus="item.state"
              :asking="mode === 'waiting'" :ask="() => { mode = 'waiting'; }" :back="back" :suggest="suggestContacts" :pick="pick" :close="() => setOpen(false)" />
          </div>
        </PopoverContent>
      </Popover>
      <span v-if="item.party" class="md-chip md-chip--tag rq-chip" :title="`${partyPrefix(item.direction)} ${partyName(item.party)}`"><AtlasIcon class="md-chip-media" :name="item.direction === 'internal' ? 'users' : directionIcons[item.direction]" :size="12" />
        <span class="md-chip-label">{{ partyPrefix(item.direction) }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ partyName(item.party) }}</span></span>
      </span>
      <span v-if="word" class="md-chip md-chip--tag rq-chip" :data-tone="item.state" :title="`Vlastní stav, počítá se jako ${requirementStateLabel(item.state)}`">
        <AtlasIcon class="md-chip-media" name="pencil" :size="12" /><span class="md-chip-label rq-chip-value">{{ word }}</span></span>
      <span v-if="item.deadline" class="md-chip md-chip--tag rq-chip" :data-tone="overdue ? 'blocked' : undefined" :title="overdue ? 'Po termínu' : 'Termín'">
        <AtlasIcon class="md-chip-media" name="calendar" :size="12" /><span class="md-chip-label">{{ overdue ? 'po ' : 'do ' }}{{ shortDate(item.deadline) }}</span></span>
      <span v-if="item.state === 'blocked'" class="md-chip md-chip--tag rq-chip" data-tone="blocked"
        :title="[item.blocker?.who && `blokováno: ${item.blocker.who}`, item.blocker?.reason].filter(Boolean).join(' — ') || undefined">
        <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
        <template v-if="item.blocker?.who"><span class="md-chip-label">blokováno:&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.blocker.who }}</span></template>
        <span v-else class="md-chip-label">blokováno</span></span>
      <span v-else-if="awaited.length" class="md-chip md-chip--tag rq-chip" data-tone="waiting_for_input" :title="awaited.map(other => other.title).join(', ')">
        <AtlasIcon class="md-chip-media" name="hourglass" :size="12" /><span class="md-chip-label rq-chip-value">{{ awaitedText }}</span></span>
      <span v-if="showSection" class="kb-section" :title="item.section">{{ item.section }}</span>
    </span>
  </article>
</template>

<style scoped>
/* The card wears its state: its tone, its icon large in the background. How strongly is the palette's (the prototype's „Barvy“, from Jemná
   to Barevná): a tint of the tone, or the card filled with the state's colour and white ink (`data-filled`), with a sheen (S leskem) or a
   gradient and a glow (Barevná, the owner's choice, decision 14). Colours change with the card's travel (KanbanPrototype's play).
   The colours are the product's tone map (--rq-tone-*, requirements.css, by `data-tone`), defined once here: --solid is the tone deep
   enough for white ink (4.5:1; the dark schemes' tones are light, so there it is mixed deeper), --to the far end of the gradient. */
.kb-card {
  --depth: 100%;
  --solid-done: color-mix(in oklab, var(--rq-tone-done) var(--depth), #000);
  --solid-in_progress: color-mix(in oklab, var(--rq-tone-in_progress) var(--depth), #000);
  --solid-waiting_for_input: color-mix(in oklab, var(--rq-tone-waiting_for_input) var(--depth), #000);
  --solid-blocked: color-mix(in oklab, var(--rq-tone-blocked) var(--depth), #000);
  --card-bg: var(--surface, var(--bg)); --card-image: none; --card-border: color-mix(in srgb, var(--text) 22%, var(--line)); --card-shadow: 0 0 transparent;
  --card-ink: var(--text); --mark-ink: var(--tone); --mark-opacity: .2;
  position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-items: start; padding: 8px 10px;
  border: 1px solid var(--card-border); border-radius: 10px; background-color: var(--card-bg); background-image: var(--card-image); box-shadow: var(--card-shadow);
  cursor: grab; overflow: hidden;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out),
    background-color var(--atlas-motion-slow) var(--atlas-ease-out);
}
:global([data-mode="dark"] .kb-card) { --depth: 55%; }
/* Amber to orange, blue to violet, green to teal, red to purple: each state's fill leans towards its neighbour's. */
.kb-card[data-state="waiting_for_input"] { --solid: var(--solid-waiting_for_input); --to: color-mix(in oklab, var(--solid-waiting_for_input) 55%, var(--solid-blocked)); }
.kb-card[data-state="in_progress"] { --solid: var(--solid-in_progress); --to: color-mix(in oklab, var(--solid-in_progress) 65%, var(--solid-blocked)); }
.kb-card[data-state="done"] { --solid: var(--solid-done); --to: color-mix(in oklab, var(--solid-done) 55%, var(--solid-in_progress)); }
.kb-card[data-state="blocked"] { --solid: var(--solid-blocked); --to: color-mix(in oklab, var(--solid-blocked) 65%, var(--solid-in_progress)); }
/* Tinted: Jemná a little, Sytá clearly (work in progress a little more, its accent is quiet). */
.kb-card:not([data-filled]):is([data-state="waiting_for_input"], [data-state="in_progress"], [data-state="done"]) {
  --card-bg: color-mix(in srgb, var(--tone) var(--tint, 22%), var(--surface, var(--bg))); --card-border: color-mix(in srgb, var(--tone) var(--edge, 70%), var(--line)); }
.kb-card[data-palette="jemna"] { --tint: 11%; --edge: 45%; }
.kb-card[data-palette="syta"][data-state="in_progress"] { --tint: 28%; }
.kb-card:not([data-filled])[data-state="in_progress"] { --mark-ink: var(--accent-ink, var(--accent)); }
.kb-card[data-state="planned"] { --mark-ink: var(--text); --mark-opacity: .07; }
/* Filled: the state's colour, white ink. */
.kb-card[data-filled] { --card-bg: var(--solid); --card-border: color-mix(in srgb, var(--solid) 78%, #000); --card-ink: #fff; --mark-ink: #fff; --mark-opacity: .24; color: #fff; }
/* S leskem: light falls on the card from above (a glassy band over its upper part, a bright top edge, a soft shadow of its colour). */
.kb-card[data-filled][data-palette="lesk"] {
  --card-image: linear-gradient(170deg, rgb(255 255 255 / .42) 0%, rgb(255 255 255 / .12) 46%, transparent 47%, transparent 70%, rgb(0 0 0 / .16) 100%);
  --card-shadow: inset 0 1px 0 rgb(255 255 255 / .55), inset 0 -1px 0 rgb(0 0 0 / .18), 0 8px 18px -10px var(--solid);
}
.kb-card[data-palette="lesk"][data-state="planned"] { --card-image: linear-gradient(170deg, color-mix(in srgb, var(--text) 4%, transparent), transparent 60%);
  --card-shadow: inset 0 1px 0 rgb(255 255 255 / .6), 0 4px 12px -8px rgb(0 0 0 / .3); }
/* Barevná: a gradient across the card (its base colour animates, the gradient lies over it) and a glow of its colour under it. */
.kb-card[data-filled][data-palette="barevna"] {
  --card-bg: var(--solid); --card-image: radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / .28), transparent 55%), linear-gradient(135deg, transparent 0%, var(--to) 100%);
  --card-border: transparent; --card-shadow: 0 12px 26px -12px var(--to), inset 0 1px 0 rgb(255 255 255 / .35);
}
.kb-card > :not(.kb-mark) { position: relative; z-index: 1; }
.kb-mark {
  position: absolute; right: -16px; bottom: -20px; z-index: 0; display: grid; color: var(--mark-ink); opacity: var(--mark-opacity); rotate: -14deg; pointer-events: none;
  transition: rotate var(--atlas-motion-slow) var(--atlas-ease-out), scale var(--atlas-motion-slow) var(--atlas-ease-out), opacity var(--atlas-motion-slow) var(--atlas-ease-out);
}
.kb-card[draggable="false"] { cursor: default; }
/* Carried over the board by someone else's change (the AI's stack): its place stays, its copy flies. */
.kb-card.is-held { visibility: hidden; }
.kb-card.is-selected { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent), var(--card-shadow); }
.kb-card.is-dragging { opacity: .45; }
@media (hover: hover) and (pointer: fine) {
  .kb-card:hover { border-color: color-mix(in srgb, var(--tone, var(--text)) 70%, var(--line)); box-shadow: var(--card-shadow), var(--refresh-card-shadow-hover, 0 2px 10px rgb(0 0 0 / .08)); }
  .kb-card[data-filled]:hover { border-color: var(--card-border); }
  /* Decorative nudges: the background icon turns and grows a little, the card itself never moves. */
  .kb-card:hover .kb-mark { rotate: -4deg; scale: 1.08; opacity: calc(var(--mark-opacity) + .06); }
  .kb-card:hover .kb-state:not(:disabled) :deep(svg) { rotate: -14deg; }
  .kb-title:hover { color: var(--accent-ink, var(--accent)); }
  .kb-card[data-filled] .kb-title:hover { color: #fff; text-decoration: underline; text-underline-offset: 3px; }
}
/* White ink on a filled card: the title, the chips and the state chip. */
.kb-card[data-filled] .kb-title { color: #fff; }
.kb-card[data-filled] .rq-chip { --md-chip-bg: rgb(255 255 255 / .2); --md-chip-hover-bg: rgb(255 255 255 / .28); --md-chip-ink: rgb(255 255 255 / .92); }
.kb-card[data-filled] .rq-chip :deep(.md-chip-media), .kb-card[data-filled] .rq-chip .rq-chip-value { color: #fff; }
.kb-card[data-filled] .kb-state { border-color: transparent; background: rgb(255 255 255 / .24); color: #fff; }
.kb-card[data-filled] .kb-section { color: rgb(255 255 255 / .82); }
.kb-card[data-filled] :is(.kb-title, .kb-state):focus-visible { outline-color: #fff; }
.kb-state {
  display: grid; flex: none; place-items: center; width: 22px; height: 22px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: transparent;
  color: var(--tone, var(--text-dim)); cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), border-color var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-state:is([data-tone="done"], [data-tone="in_progress"], [data-tone="waiting_for_input"], [data-tone="blocked"]) { border-color: transparent; background: color-mix(in srgb, var(--tone) 14%, transparent); }
.kb-state[data-tone="in_progress"] { color: var(--accent-ink, var(--accent)); }
@media (hover: hover) and (pointer: fine) { .kb-state:not(:disabled):hover { background: color-mix(in srgb, var(--tone, var(--text)) 22%, transparent); } }
.kb-state:active:not(:disabled) { scale: var(--atlas-press); }
.kb-state :deep(svg) { transition: rotate var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-state:disabled { cursor: default; }
.kb-title {
  min-width: 0; padding: 0; border: 0; background: none; color: var(--text); font: inherit; font-size: .9rem; font-weight: 600; line-height: 1.3; text-align: left;
  overflow-wrap: anywhere; cursor: pointer; transition: color var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-state:focus-visible, .kb-title:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.kb-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-width: 0; }
.kb-chips .rq-chip { margin: 0; max-width: 100%; min-width: 0; }
.kb-lead { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
/* In a narrow card the value gives way („od IT nemoc…“), never the word before it. */
.kb-chips .rq-chip > :not(.rq-chip-value) { flex: none; }
.kb-section { align-self: center; overflow: hidden; color: var(--text-dimmer, var(--muted)); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.kb-blocker-panel { display: grid; gap: 6px; width: min(36rem, calc(100vw - 48px)); }
.kb-blocker-panel :deep(.proto-blocker-line) { margin-left: 0; }
.kb-blocker-panel :deep(.proto-blocker-reason) { flex: 1 1 8rem; min-width: 8rem; }
.kb-ask { margin: 0; font-size: 13px; font-weight: 600; color: var(--text); }
.kb-state-menu { min-width: 14rem; }
@media (pointer: coarse) { .kb-state { width: 32px; height: 32px; } }
</style>
