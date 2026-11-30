<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../../../AtlasIcon.vue";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../ui/tooltip";
import RequirementStateMenu from "../../../../projector/RequirementStateMenu.vue";
import { directionIcons, stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import type { RequirementState } from "../../../../projector/requirementTypes";
import { motionMs } from "../../../../motion/aiMotion";
import BlockerLine from "../projector53/BlockerLine.vue";
import { awaitedOf, block, suggestContacts, type Blocker } from "../projector53/data";
import type { KanbanRequirement } from "./data";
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
  setTimeout(() => { open.value = true; }, chip.value ? motionMs(chip.value, "--atlas-motion-base") * 1.25 : 0);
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
const kindWord = { internal: "", inbound: "od", outbound: "pro" } as const;
const shortDate = (iso: string) => historyStampText({ date: iso }).replace(/ \d{4}$/, "");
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
  <article class="kb-card" :data-kb-key="item.key" :data-state="item.state" :class="{ 'is-selected': selected, 'is-created': item.created }"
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
            <p class="kb-ask">Kdo a proč blokuje „{{ item.title }}“?</p>
            <BlockerLine :item="item" :today="today" :editable="editable" autofocus @save="onBlock" @unblock="unanswer" @leave="setOpen(false)" />
          </div>
          <div v-else class="md-context-menu proto-state-menu kb-state-menu" role="menu" aria-label="Stav požadavku">
            <RequirementStateMenu :state="item.state" :state-label="item.stateLabel ?? ''" :label="(word, state) => emit('label', word, state)" :party="item.party" :party-contact-id="item.partyContactId" :missing="awaited.length" :focus="item.state"
              :asking="mode === 'waiting'" :ask="() => { mode = 'waiting'; }" :back="back" :suggest="suggestContacts" :pick="pick" :close="() => setOpen(false)" />
          </div>
        </PopoverContent>
      </Popover>
      <span v-if="item.party" class="md-chip md-chip--tag rq-chip"><AtlasIcon class="md-chip-media" :name="item.direction === 'internal' ? 'users' : directionIcons[item.direction]" :size="12" />
        <span v-if="kindWord[item.direction]" class="md-chip-label">{{ kindWord[item.direction] }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.party }}</span></span>
      </span>
      <span v-if="word" class="md-chip md-chip--tag rq-chip" :data-tone="item.state" :title="`Vlastní stav, počítá se jako ${requirementStateLabel(item.state)}`">
        <AtlasIcon class="md-chip-media" name="pencil" :size="12" /><span class="md-chip-label rq-chip-value">{{ word }}</span></span>
      <span v-if="item.deadline" class="md-chip md-chip--tag rq-chip" :data-tone="overdue ? 'blocked' : undefined" :title="overdue ? 'Po termínu' : 'Termín'">
        <AtlasIcon class="md-chip-media" name="calendar" :size="12" /><span class="md-chip-label">{{ overdue ? 'po ' : 'do ' }}{{ shortDate(item.deadline) }}</span></span>
      <span v-if="item.state === 'blocked'" class="md-chip md-chip--tag rq-chip" data-tone="blocked" :title="item.blocker?.reason">
        <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
        <template v-if="item.blocker?.who"><span class="md-chip-label">blokuje&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.blocker.who }}</span></template>
        <span v-else class="md-chip-label">kdo blokuje?</span></span>
      <span v-else-if="awaited.length" class="md-chip md-chip--tag rq-chip" data-tone="waiting_for_input" :title="awaited.map(other => other.title).join(', ')">
        <AtlasIcon class="md-chip-media" name="link" :size="12" /><span class="md-chip-label">čeká na&nbsp;</span><span class="md-chip-label rq-chip-value">{{ awaited.length }}</span></span>
      <span v-if="showSection" class="kb-section">{{ item.section }}</span>
    </span>
  </article>
</template>

<style scoped>
/* The card wears its state: a tint of the tone, its icon large in the background; „blokováno“ fills it red with a white title. The tone is
   the card's own (a flying copy has no column around it). Colours change with the card's travel (KanbanPrototype's play). */
.kb-card {
  --tone: var(--rq-tone-planned, color-mix(in srgb, var(--text) 18%, transparent)); --card-bg: var(--surface, var(--bg));
  position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-items: start; padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--line)); border-radius: 10px; background: var(--card-bg); cursor: grab; overflow: hidden;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out),
    background-color var(--atlas-motion-slow) var(--atlas-ease-out);
}
.kb-card[data-state="planned"] { border-color: color-mix(in srgb, var(--text) 22%, var(--line)); }
/* A warm, bright amber for a wait (the theme's --warning is a brown made for text). */
.kb-card[data-state="waiting_for_input"] { --tone: #e8930c; --card-bg: color-mix(in srgb, var(--tone) 22%, var(--surface, var(--bg)));
  border-color: color-mix(in srgb, var(--tone) 70%, var(--line)); }
.kb-card[data-state="in_progress"] { --tone: var(--rq-tone-in_progress, var(--accent)); --card-bg: color-mix(in srgb, var(--tone) 28%, var(--surface, var(--bg)));
  border-color: color-mix(in srgb, var(--tone) 75%, var(--line)); }
/* Done is a joy: a fresh, full green with white ink (a green of its own, brighter than the theme's quiet --success; white keeps 4.5:1). */
.kb-card[data-state="done"] { --tone: #138a44; --card-bg: #138a44; border-color: #0e6e36; color: #fff; }
.kb-card[data-state="not_applicable"] { --tone: var(--rq-tone-not_applicable, color-mix(in srgb, var(--text) 10%, transparent)); }
.kb-card[data-state="blocked"] { --tone: var(--rq-tone-blocked, var(--error, #c53030)); --card-bg: var(--tone); border-color: color-mix(in srgb, var(--tone) 80%, #000); color: #fff; }
/* The dark theme's red is light (for text on dark): the card takes it deep, so the white title keeps its contrast. */
:global([data-mode="dark"] .kb-card[data-state="blocked"]) { --card-bg: color-mix(in srgb, var(--tone) 40%, #6b0f1a); border-color: color-mix(in srgb, var(--tone) 55%, #6b0f1a); }
.kb-card > :not(.kb-mark) { position: relative; z-index: 1; }
.kb-mark {
  position: absolute; right: -16px; bottom: -20px; z-index: 0; display: grid; color: var(--tone); opacity: .2; rotate: -14deg; pointer-events: none;
  transition: rotate var(--atlas-motion-slow) var(--atlas-ease-out), scale var(--atlas-motion-slow) var(--atlas-ease-out), opacity var(--atlas-motion-slow) var(--atlas-ease-out);
}
.kb-card[data-state="in_progress"] .kb-mark { color: var(--accent-ink, var(--accent)); }
.kb-card[data-state="planned"] .kb-mark { color: var(--text); opacity: .07; }
.kb-card:is([data-state="blocked"], [data-state="done"]) .kb-mark { color: #fff; opacity: .24; }
.kb-card[draggable="false"] { cursor: default; }
/* Carried over the board by someone else's change (the AI's stack): its place stays, its copy flies. */
.kb-card.is-held { visibility: hidden; }
.kb-card.is-selected { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent); }
.kb-card.is-dragging { opacity: .45; }
@media (hover: hover) and (pointer: fine) {
  .kb-card:hover { border-color: color-mix(in srgb, var(--tone, var(--text)) 70%, var(--line)); box-shadow: var(--refresh-card-shadow-hover, 0 2px 10px rgb(0 0 0 / .08)); }
  /* Decorative nudges: the background icon turns and grows a little, the card itself never moves. */
  .kb-card:hover .kb-mark { rotate: -4deg; scale: 1.08; opacity: .28; }
  .kb-card[data-state="planned"]:hover .kb-mark { opacity: .11; }
  .kb-card:hover .kb-state:not(:disabled) :deep(svg) { rotate: -14deg; }
  .kb-title:hover { color: var(--accent-ink, var(--accent)); }
  .kb-card:is([data-state="blocked"], [data-state="done"]) .kb-title:hover { color: #fff; text-decoration: underline; text-underline-offset: 3px; }
}
/* Red (blocked) and green (done) cards, white ink: the title, the chips and the state chip in white. */
.kb-card:is([data-state="blocked"], [data-state="done"]) .kb-title { color: #fff; }
.kb-card:is([data-state="blocked"], [data-state="done"]) .rq-chip { --md-chip-bg: rgb(255 255 255 / .18); --md-chip-hover-bg: rgb(255 255 255 / .26); --md-chip-ink: rgb(255 255 255 / .9); }
.kb-card:is([data-state="blocked"], [data-state="done"]) .rq-chip :deep(.md-chip-media), .kb-card:is([data-state="blocked"], [data-state="done"]) .rq-chip .rq-chip-value { color: #fff; }
.kb-card:is([data-state="blocked"], [data-state="done"]) .kb-state { border-color: transparent; background: rgb(255 255 255 / .22); color: #fff; }
.kb-card:is([data-state="blocked"], [data-state="done"]) .kb-section { color: rgb(255 255 255 / .8); }
.kb-card:is([data-state="blocked"], [data-state="done"]) :is(.kb-title, .kb-state):focus-visible { outline-color: #fff; }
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
