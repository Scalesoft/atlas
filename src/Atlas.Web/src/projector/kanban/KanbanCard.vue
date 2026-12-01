<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";
import AtlasIcon from "../../components/AtlasIcon.vue";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/tooltip";
import t from "../../i18n/projector";
import { formatShortDate } from "../../formatDate";
import { directionIcons, stateIcons } from "../requirementLook";
import { requirementName, type PageRequirement } from "../requirementModel";
import { partyName, partyPrefix, requirementStateLabel } from "../requirementSummary";
import RequirementPreview from "./RequirementPreview.vue";

/**
 * A requirement heading as a Kanban card (plan 5.3 § 7c). It wears its state (owner's decision 14: filled with the state's colour,
 * `--solid` of requirements.css, white ink; „neřešeno“ stays neutral), its icon large in the background. The title takes the card's
 * whole width, rendered as the heading's inline Markdown; under it the heading's chips in a compact form, led by the state chip (its
 * menu: the keyboard's and the narrow board's way to move a card). The title's hover or focus shows the requirement's preview; its click
 * opens it in the page's dock. ↑↓←→ walk the cards, Alt+←/→ moves this one a column (the drag's keyboard alternative).
 * No author stays on a card (owner's decision 13): who changed what is the page history's.
 */
const props = defineProps<{
  item: PageRequirement;
  /** The state menu (one who may change the page). */
  editable: boolean;
  /** Draggable: the wide board (one column at a time moves a card by its state menu). */
  movable: boolean;
  today: string;
  /** The page's section, shown when the lanes are not the sections ("" none). */
  section: string;
  /** Its word of „Vlastní…“ when the word has no column of its own: a chip. */
  word: string;
  /** Who blocks, from the record „Blokováno: kdo — co“ (a blocked card). */
  blocker: { who: string; reason: string };
  /** The prerequisites it still waits for. */
  awaited: readonly PageRequirement[];
  /** The requirements waiting for it, for the preview. */
  waitedBy: readonly PageRequirement[];
  /** The heading's title as the page shows it (inline Markdown), else the plain title. */
  render?: (id: string) => DocumentFragment | null;
  /** The notes under the heading, read when the preview opens. */
  notes: () => string[];
  /** The preview on hover or focus of the title (off while a card is carried). */
  peek: boolean;
}>();
const emit = defineEmits<{
  open: []; menu: [chip: HTMLElement]; step: [direction: "up" | "down" | "left" | "right"]; move: [by: -1 | 1];
  dragstart: [event: DragEvent]; dragend: [];
}>();

const text = ref<HTMLElement>();
// The heading's own inline Markdown (bold, code, a mention): what the page shows. shortcut: a change of marks alone keeps the shown
// title until the text changes (the index compares text), redraw on a document version if that ever matters.
watchEffect(() => {
  const element = text.value, fragment = props.render?.(props.item.id);
  if (!element) return;
  if (fragment?.textContent?.trim()) element.replaceChildren(fragment); else element.textContent = requirementName(props.item);
});
const filled = computed(() => ["waiting_for_input", "in_progress", "done", "blocked"].includes(props.item.attrs.state));
const party = computed(() => props.item.attrs.party.trim());
const deadline = computed(() => props.item.attrs.date);
const overdue = computed(() => !!deadline.value && deadline.value < props.today && props.item.attrs.state !== "done");
// A calendar day read at noon, so no time zone moves it; the year shows only outside this one.
const shortDate = (iso: string) => formatShortDate(`${iso}T12:00`, new Date(`${props.today}T12:00`));
const awaitedText = computed(() => {
  const blocked = props.awaited.find(other => other.attrs.state === "blocked");
  return blocked ? t.readiness.waitingForBlocked(requirementName(blocked)) : t.readiness.waitingForPrerequisites(props.awaited.length);
});
const stateWord = computed(() => requirementStateLabel(props.item.attrs.state));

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
  <article class="kb-card" :data-kb-key="item.id" :data-tone="item.attrs.state" :data-filled="filled || undefined" :draggable="movable"
    @dragstart="emit('dragstart', $event)" @dragend="emit('dragend')">
    <span class="kb-mark" aria-hidden="true"><AtlasIcon :name="stateIcons[item.attrs.state]" :size="84" /></span>
    <Tooltip :delay-duration="450" :disabled="!peek">
      <TooltipTrigger as-child>
        <button type="button" class="kb-title" :aria-label="t.kanban.card(requirementName(item))" data-kb-title @click="emit('open')" @keydown="keys">
          <span ref="text" class="kb-title-text" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" align="start" :side-offset="12" :collision-padding="16" class="kb-peek-root">
        <RequirementPreview :item="item" :today="today" :section="section" :blocker="blocker" :awaited="awaited" :waited-by="waitedBy" :notes="notes()" peek />
      </TooltipContent>
    </Tooltip>
    <span class="kb-chips rq-chips">
      <!-- The state chip and the party share the first line: the party's name gives way, the icon never sits alone. -->
      <span class="kb-lead">
        <button type="button" class="kb-state" :data-tone="item.attrs.state" :disabled="!editable" :aria-label="t.kanban.stateChip(stateWord)" :title="stateWord"
          aria-haspopup="menu" data-kb-state @click="emit('menu', $event.currentTarget as HTMLElement)" @keydown="event => event.altKey && keys(event)">
          <AtlasIcon :name="stateIcons[item.attrs.state]" :size="15" />
        </button>
        <span v-if="party" class="md-chip md-chip--tag rq-chip" :title="`${partyPrefix(item.attrs.direction)} ${partyName(party)}`">
          <AtlasIcon class="md-chip-media" :name="item.attrs.direction === 'internal' ? 'users' : directionIcons[item.attrs.direction]" :size="12" />
          <span class="md-chip-label">{{ partyPrefix(item.attrs.direction) }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ partyName(party) }}</span>
        </span>
      </span>
      <span v-if="word" class="md-chip md-chip--tag rq-chip" :title="t.kanban.custom(stateWord)">
        <AtlasIcon class="md-chip-media" name="pencil" :size="12" /><span class="md-chip-label rq-chip-value">{{ word }}</span></span>
      <span v-if="deadline" class="md-chip md-chip--tag rq-chip" :data-late="overdue || undefined" :title="overdue ? t.kanban.overdue : t.kanban.deadline">
        <AtlasIcon class="md-chip-media" name="calendar" :size="12" /><span class="md-chip-label">{{ overdue ? t.kanban.late(shortDate(deadline)) : t.kanban.due(shortDate(deadline)) }}</span></span>
      <span v-if="item.attrs.state === 'blocked'" class="md-chip md-chip--tag rq-chip" :title="[blocker.who, blocker.reason].filter(Boolean).join(' — ') || undefined">
        <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
        <template v-if="blocker.who"><span class="md-chip-label">{{ t.kanban.blockedBy }}</span><span class="md-chip-label rq-chip-value">{{ blocker.who }}</span></template>
        <span v-else class="md-chip-label">{{ t.kanban.blocked }}</span></span>
      <span v-else-if="awaited.length" class="md-chip md-chip--tag rq-chip" :title="awaited.map(requirementName).join(', ')">
        <AtlasIcon class="md-chip-media" name="hourglass" :size="12" /><span class="md-chip-label rq-chip-value">{{ awaitedText }}</span></span>
      <span v-if="section" class="kb-section" :title="section">{{ section }}</span>
    </span>
  </article>
</template>

<style scoped>
/* The card wears its state: neutral for „neřešeno“, filled for the others (owner's decision 14) with the state's colour and a gradient
   towards its neighbour's (--solid, --solid-to: requirements.css, by `data-tone`), light in the corner and a glow under it, white ink. */
.kb-card {
  --card-bg: var(--surface, var(--bg)); --card-image: none; --card-border: color-mix(in srgb, var(--text) 22%, var(--line)); --card-shadow: 0 0 transparent;
  --mark-ink: var(--text); --mark-opacity: .07;
  position: relative; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-items: start; padding: 8px 10px;
  border: 1px solid var(--card-border); border-radius: 10px; background-color: var(--card-bg); background-image: var(--card-image); box-shadow: var(--card-shadow);
  color: var(--text); cursor: grab; overflow: hidden;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out),
    background-color var(--atlas-motion-slow) var(--atlas-ease-out);
}
.kb-card[data-filled] {
  --card-bg: var(--solid); --card-image: radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / .28), transparent 55%), linear-gradient(135deg, transparent 0%, var(--solid-to) 100%);
  --card-border: transparent; --card-shadow: 0 12px 26px -12px var(--solid-to), inset 0 1px 0 rgb(255 255 255 / .35); --mark-ink: #fff; --mark-opacity: .24; color: #fff;
}
.kb-card > :not(.kb-mark) { position: relative; z-index: 1; }
.kb-mark {
  position: absolute; right: -16px; bottom: -20px; z-index: 0; display: grid; color: var(--mark-ink); opacity: var(--mark-opacity); rotate: -14deg; pointer-events: none;
  transition: rotate var(--atlas-motion-slow) var(--atlas-ease-out), scale var(--atlas-motion-slow) var(--atlas-ease-out), opacity var(--atlas-motion-slow) var(--atlas-ease-out);
}
.kb-card[draggable="false"] { cursor: default; }
/* Carried over the board by someone else's change (the AI's stack): its place stays, its copy flies. */
.kb-card.is-held { visibility: hidden; }
.kb-card.is-dragging { opacity: .45; }
@media (hover: hover) and (pointer: fine) {
  .kb-card:hover { border-color: color-mix(in srgb, var(--tone, var(--text)) 70%, var(--line)); box-shadow: var(--card-shadow), var(--refresh-card-shadow-hover, 0 2px 10px rgb(0 0 0 / .08)); }
  .kb-card[data-filled]:hover { border-color: var(--card-border); }
  /* Decorative nudges: the background icon turns and grows a little, the card itself never moves. */
  .kb-card:hover .kb-mark { rotate: -4deg; scale: 1.08; opacity: calc(var(--mark-opacity) + .06); }
  .kb-card:hover .kb-state:not(:disabled) :deep(svg) { rotate: -14deg; }
  .kb-title:hover { color: var(--accent-ink, var(--accent)); }
  .kb-card[data-filled] .kb-title:hover { color: #fff; text-decoration: underline; text-underline-offset: 3px; }
  .kb-state:not(:disabled):hover { background: color-mix(in srgb, var(--tone, var(--text)) 22%, transparent); }
  .kb-card[data-filled] .kb-state:not(:disabled):hover { background: rgb(255 255 255 / .34); }
}
.kb-title {
  min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-size: .9rem; font-weight: 600; line-height: 1.3; text-align: left;
  overflow-wrap: anywhere; cursor: pointer; transition: color var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-title-text :deep(code) { font-size: .85em; }
.kb-state {
  display: grid; flex: none; place-items: center; width: 22px; height: 22px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: transparent;
  color: var(--text-dim, var(--muted)); cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), border-color var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-card[data-filled] .kb-state { border-color: transparent; background: rgb(255 255 255 / .24); color: #fff; }
.kb-state:active:not(:disabled) { scale: var(--atlas-press); }
.kb-state :deep(svg) { transition: rotate var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-state:disabled { cursor: default; }
.kb-state:focus-visible, .kb-title:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.kb-card[data-filled] :is(.kb-title, .kb-state):focus-visible { outline-color: #fff; }
.kb-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-width: 0; }
.kb-chips .rq-chip { margin: 0; max-width: 100%; min-width: 0; }
.kb-lead { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
/* In a narrow card the value gives way („od IT nemoc…“), never the word before it. */
.kb-chips .rq-chip > :not(.rq-chip-value) { flex: none; }
.kb-chips .rq-chip[data-late] { --md-chip-ink: var(--rq-tone-blocked); }
.kb-card[data-filled] .rq-chip { --md-chip-bg: rgb(255 255 255 / .2); --md-chip-hover-bg: rgb(255 255 255 / .28); --md-chip-ink: rgb(255 255 255 / .92); }
.kb-card[data-filled] .rq-chip :deep(.md-chip-media), .kb-card[data-filled] .rq-chip .rq-chip-value { color: #fff; }
.kb-card[data-filled] .rq-chip[data-late] { --md-chip-ink: #fff; font-weight: 650; }
.kb-section { align-self: center; overflow: hidden; color: var(--text-dimmer, var(--muted)); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.kb-card[data-filled] .kb-section { color: rgb(255 255 255 / .82); }
@media (pointer: coarse) { .kb-state { width: 32px; height: 32px; } }
</style>
