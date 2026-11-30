<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../../../AtlasIcon.vue";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import RequirementStateMenu from "../../../../projector/RequirementStateMenu.vue";
import { directionIcons, stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import type { RequirementState } from "../../../../projector/requirementTypes";
import { glow, motionMs } from "../../../../motion/aiMotion";
import { themedUserColor } from "../../../../live/collaboratorColors";
import AiGlyph from "../../../ai/AiGlyph.vue";
import ChannelBadge from "../../../ChannelBadge.vue";
import BlockerLine from "../projector53/BlockerLine.vue";
import { awaitedOf, block, suggestContacts, type Blocker } from "../projector53/data";
import type { Author, KanbanRequirement } from "./data";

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
  /** Who just changed it (another person or an agent): their name pill and their colour on the card for a moment, the AI glow for an agent. */
  changedBy?: Author;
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

const card = ref<HTMLElement>();
const byColor = computed(() => props.changedBy ? themedUserColor(props.changedBy.id.replace(/^ai:/, "")) : undefined);
const byName = computed(() => props.changedBy?.name.split(" · ")[0] ?? "");
// The agent's change lands with the editor's AI glow (aiMotion.glow, as an agent's text arrives in a page).
watch(() => props.changedBy, by => { if (by?.agent && card.value) glow(card.value); });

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
  <article ref="card" class="kb-card" :data-kb-key="item.key" :data-state="item.state" :class="{ 'is-selected': selected, 'is-created': item.created, 'is-changed': !!changedBy }"
    :style="byColor ? { '--collaboration-color': byColor } : undefined"
    :draggable="movable" @dragstart="emit('dragstart', $event)" @dragend="emit('dragend')">
    <!-- Who changed it, as the pointer's name pill (AI: its stars and the channel with its client, as ChannelBadge names it in history). -->
    <Transition name="kb-by">
      <span v-if="changedBy" class="kb-by" :data-agent="changedBy.agent || undefined" role="status">
        <AiGlyph v-if="changedBy.agent" :size="12" state="writing" working /><span class="kb-by-name">{{ byName }}</span>
        <span v-if="changedBy.agent" class="kb-by-ai">AI</span>
        <ChannelBadge v-if="changedBy.channel" :channel="changedBy.channel" :token="changedBy.client ? { id: changedBy.client, name: changedBy.client, revoked: false } : null" client />
      </span>
    </Transition>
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
    <button type="button" class="kb-title" :aria-label="`${item.title}. Otevřít; šipky mezi kartami, Alt+šipka přesune do sousedního sloupce`" @click="emit('open')" @keydown="keys">
      {{ item.title }}
    </button>
    <span class="kb-chips rq-chips">
      <span v-if="item.party" class="md-chip md-chip--tag rq-chip"><AtlasIcon class="md-chip-media" :name="item.direction === 'internal' ? 'users' : directionIcons[item.direction]" :size="12" />
        <span v-if="kindWord[item.direction]" class="md-chip-label">{{ kindWord[item.direction] }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.party }}</span></span>
      <span v-if="item.deadline" class="md-chip md-chip--tag rq-chip" :data-tone="overdue ? 'blocked' : undefined" :title="overdue ? 'Po termínu' : 'Termín'">
        <AtlasIcon class="md-chip-media" name="calendar" :size="12" /><span class="md-chip-label">{{ overdue ? 'po termínu ' : 'do ' }}{{ shortDate(item.deadline) }}</span></span>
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
.kb-card {
  position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 8px; align-items: start; padding: 10px 12px 10px 10px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--surface, var(--bg)); cursor: grab;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-card[draggable="false"] { cursor: default; }
/* Carried over the board by someone else's change (the AI's stack): its place stays, its copy flies. */
.kb-card.is-held { visibility: hidden; }
/* Changed by someone else just now: their colour around the card and their name above it, gone after a moment (motion tokens). */
.kb-card.is-changed { border-color: var(--collaboration-color); box-shadow: 0 0 0 1px var(--collaboration-color); }
.kb-by {
  position: absolute; top: -11px; right: 6px; z-index: 1; display: inline-flex; align-items: center; gap: 5px; max-width: calc(100% - 12px); padding: 1px 7px;
  border-radius: 999px; background: var(--collaboration-color); color: #fff; font-size: 11.5px; font-weight: 600; line-height: 18px; white-space: nowrap;
  box-shadow: 0 2px 6px rgb(0 0 0 / .18);
}
.kb-by-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.kb-card { container: kb-card / inline-size; }
/* A narrow card keeps the person's name and drops the client's name (the channel and „AI“ stay). */
@container kb-card (max-width: 260px) { .kb-by :deep(.channel-badge-token) { display: none; } }
.kb-by-ai { padding: 0 4px; border-radius: 4px; background: rgb(255 255 255 / .22); font-size: 10px; font-weight: 700; }
.kb-by :deep(.channel-badge) { flex: none; gap: 4px; }
.kb-by :deep(.channel-badge-token) { max-width: none; }
.kb-by :deep(.channel-badge-token) { color: inherit; opacity: .85; }
.kb-by :deep(.status-badge) { --status-bg: rgb(255 255 255 / .2); background: rgb(255 255 255 / .2); color: inherit; border-color: transparent; }
.kb-by-enter-active, .kb-by-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), translate var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-by-leave-active { transition-duration: var(--atlas-motion-surface); }
.kb-by-enter-from, .kb-by-leave-to { opacity: 0; translate: 0 4px; }
.kb-card.is-selected { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent); }
.kb-card.is-dragging { opacity: .45; }
@media (hover: hover) and (pointer: fine) { .kb-card:hover { border-color: var(--line-2, var(--input-line)); box-shadow: var(--refresh-card-shadow-hover, 0 2px 10px rgb(0 0 0 / .08)); } }
.kb-state {
  display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 1px solid var(--line); border-radius: 7px; background: transparent;
  color: var(--tone, var(--text-dim)); cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), border-color var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-state:is([data-tone="done"], [data-tone="in_progress"], [data-tone="waiting_for_input"], [data-tone="blocked"]) { border-color: transparent; background: color-mix(in srgb, var(--tone) 14%, transparent); }
.kb-state[data-tone="in_progress"] { color: var(--accent-ink, var(--accent)); }
@media (hover: hover) and (pointer: fine) { .kb-state:not(:disabled):hover { background: color-mix(in srgb, var(--tone, var(--text)) 22%, transparent); } }
.kb-state:active:not(:disabled) { scale: var(--atlas-press); }
.kb-state:disabled { cursor: default; }
.kb-title {
  min-width: 0; padding: 3px 0 0; border: 0; background: none; color: var(--text); font: inherit; font-size: .9375rem; font-weight: 600; line-height: 1.35; text-align: left;
  overflow-wrap: anywhere; cursor: pointer;
}
.kb-card[data-state="done"] .kb-title { color: var(--text-dim, var(--muted)); }
.kb-state:focus-visible, .kb-title:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.kb-chips { grid-column: 2; display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.kb-chips > .rq-chip { margin: 0; max-width: 100%; min-width: 0; }
/* In a narrow card the value gives way („od IT nemoc…“), never the word before it. */
.kb-chips > .rq-chip > :not(.rq-chip-value) { flex: none; }
.kb-section { align-self: center; overflow: hidden; color: var(--text-dimmer, var(--muted)); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.kb-blocker-panel { display: grid; gap: 6px; width: min(36rem, calc(100vw - 48px)); }
.kb-blocker-panel :deep(.proto-blocker-line) { margin-left: 0; }
.kb-blocker-panel :deep(.proto-blocker-reason) { flex: 1 1 8rem; min-width: 8rem; }
.kb-ask { margin: 0; font-size: 13px; font-weight: 600; color: var(--text); }
.kb-state-menu { min-width: 14rem; }
@media (pointer: coarse) { .kb-state { width: 32px; height: 32px; } }
</style>
