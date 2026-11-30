<script setup lang="ts">
import { computed, nextTick, reactive, ref } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import InlineReveal from "../../../settings/InlineReveal.vue";
import { stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import type { RequirementState } from "../../../../projector/requirementTypes";
import KanbanCard from "./KanbanCard.vue";
import { addTo, columnStates, flowsInto, lanesOf, moveTo, type Author, type Grouping, type KanbanRequirement } from "./data";

/**
 * Prototype 5.3: the page's requirements as a Kanban, a view of the document (its headings), not a board of its own. Columns are the
 * states (columnStates), lanes optional (sections or parties). A card moves by a drag, by Alt+←/→ or by its state menu; every way changes
 * the heading's state only. Into „blokováno“ and „čeká na vstup“ the card asks what the state menu asks; Esc takes the move back.
 * „Netýká se“ folds under the board, „hotovo“ too when the room is short of five columns. Quick add at a column's foot writes a heading at the end of its section.
 */
const props = defineProps<{ items: readonly KanbanRequirement[]; editable: boolean; today: string; grouping: Grouping; selected: string; changedBy?: Readonly<Record<string, Author>> }>();
const emit = defineEmits<{ change: [items: KanbanRequirement[]]; open: [key: string] }>();

const root = ref<HTMLElement>();
const lanes = computed(() => lanesOf(props.items.filter(item => item.state !== "not_applicable"), props.grouping));
// „Hotovo“ has a fold too, shown only when the room is short (CSS); its column is hidden then. Its cards render only while it is open.
const folds = computed(() => (["done", "not_applicable"] as const)
  .filter(state => state === "not_applicable" ? props.items.some(item => item.state === state) : !props.grouping)
  .map(state => ({ state, items: props.items.filter(item => item.state === state) })));
const unfolded = reactive({ done: false, not_applicable: false });
const label = (state: RequirementState) => requirementStateLabel(state).replace(/^./, letter => letter.toUpperCase());

// A move into „blokováno“ or „čeká na vstup“ asks at the card; until it is answered the document before it is kept for Esc.
const pending = ref<{ key: string; state: "blocked" | "waiting_for_input"; before: readonly KanbanRequirement[] }>();
function setState(key: string, state: RequirementState, party?: string, partyContactId?: string) {
  const before = props.items;
  let next = moveTo(before, key, state);
  if (party !== undefined) next = next.map(item => item.key === key ? { ...item, party, partyContactId: partyContactId ?? "" } : item);
  emit("change", next);
  if (!pending.value && (state === "blocked" || (state === "waiting_for_input" && party === undefined))) pending.value = { key, state, before };
}
function cancel() {
  const was = pending.value;
  pending.value = undefined;
  if (was) emit("change", [...was.before]);
  void nextTick(() => focusCard(was?.key));
}
/** The card of a requirement that is shown (a folded „hotovo“ hides its column's copy). */
const cardOf = (key?: string) => [...root.value?.querySelectorAll<HTMLElement>(`[data-kb-key="${key}"]`) ?? []].find(element => element.offsetParent);
const focusCard = (key?: string) => cardOf(key)?.querySelector<HTMLElement>(".kb-title")?.focus();

// The drag: a card goes to another column of its own lane (a lane is a section or a party: moving there would move the heading).
const dragging = ref<{ key: string; lane: string }>();
const over = ref("");
const dimmed = ref("");
function dragStart(item: KanbanRequirement, lane: string, event: DragEvent) {
  event.dataTransfer?.setData("text/plain", item.key);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  // The card's own image is taken first, then the original dims.
  requestAnimationFrame(() => { if (dragging.value?.key === item.key) dimmed.value = item.key; });
  dragging.value = { key: item.key, lane };
}
function dragEnd() {
  dimmed.value = "";
  dragging.value = undefined; over.value = "";
}
const cellId = (lane: string, state: string) => `${lane}\u0000${state}`;
function dragOver(lane: string, state: string, event: DragEvent) {
  if (!dragging.value || dragging.value.lane !== lane) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  over.value = cellId(lane, state);
}
function drop(lane: string, state: RequirementState) {
  const key = dragging.value?.key;
  dragEnd();
  if (key && props.items.find(item => item.key === key)?.state !== state) setState(key, state);
}

// The keyboard: arrows walk the cards (in a column, then to the nearest card of the next non-empty column), Alt+←/→ moves a card.
function step(key: string, direction: "up" | "down" | "left" | "right") {
  const card = cardOf(key), cell = card?.closest<HTMLElement>("[data-kb-cell]");
  if (!card || !cell) return;
  const cards = [...cell.querySelectorAll<HTMLElement>("[data-kb-key]")], at = cards.indexOf(card);
  let target: HTMLElement | undefined;
  if (direction === "up" || direction === "down") target = cards[at + (direction === "up" ? -1 : 1)];
  else {
    const cells = [...cell.parentElement!.querySelectorAll<HTMLElement>(":scope > [data-kb-cell]")].filter(each => each.offsetParent), by = direction === "left" ? -1 : 1;
    for (let index = cells.indexOf(cell) + by; index >= 0 && index < cells.length && !target; index += by) {
      const others = cells[index]!.querySelectorAll<HTMLElement>("[data-kb-key]");
      target = others[Math.min(at, others.length - 1)];
    }
  }
  target?.querySelector<HTMLElement>(".kb-title")?.focus();
}
function move(key: string, by: -1 | 1) {
  const state = props.items.find(item => item.key === key)?.state as typeof columnStates[number] | undefined;
  const next = columnStates[columnStates.indexOf(state!) + by];
  if (!state || !next) return;
  setState(key, next);
  void nextTick(() => focusCard(key));
}

// Quick add: Enter writes the heading and keeps the field for the next one; Esc or leaving it empty closes it.
const adding = ref("");
const title = ref("");
function startAdd(lane: string, state: string) {
  adding.value = cellId(lane, state); title.value = "";
  void nextTick(() => root.value?.querySelector<HTMLInputElement>("[data-kb-add-input]")?.focus());
}
function add(lane: string, state: RequirementState) {
  if (!title.value.trim()) { adding.value = ""; return; }
  emit("change", addTo(props.items, title.value, state, props.grouping, lane));
  title.value = "";
}
</script>

<template>
  <div ref="root" class="kb atlas-requirement-summary-view" :data-grouping="grouping || undefined" :data-dragging="dragging ? '' : undefined">
    <section v-for="(lane, laneIndex) in lanes" :key="lane.value" class="kb-lane" :aria-label="lane.label || 'Požadavky podle stavu'">
      <h3 v-if="grouping" class="kb-lane-title" data-kb-fade>{{ lane.label }} <span>{{ lane.items.length }}</span></h3>
      <div class="kb-columns">
        <div v-for="state in columnStates" :key="state" class="kb-col" data-kb-cell data-kb-fade :data-tone="state" :data-flow="flowsInto(state) || undefined"
          :data-over="over === cellId(lane.value, state) || undefined" @dragover="dragOver(lane.value, state, $event)"
          @dragleave="over === cellId(lane.value, state) && (over = '')" @drop.prevent="drop(lane.value, state)">
          <h4 class="kb-col-title" :class="{ 'is-quiet': grouping && laneIndex > 0 }">
            <AtlasIcon :name="stateIcons[state]" :size="13" />{{ label(state) }}
            <span class="kb-count">{{ lane.items.filter(item => item.state === state).length }}</span>
          </h4>
          <KanbanCard v-for="item in lane.items.filter(item => item.state === state)" :key="item.key" :item="item" :items="items" :editable="editable" :today="today"
            :show-section="grouping !== 'section'" :class="{ 'is-dragging': dimmed === item.key }" :selected="selected === item.key" :changed-by="changedBy?.[item.key]" :asking="pending?.key === item.key ? pending.state : ''"
            @change="emit('change', $event)" @state="(next, party, contact) => setState(item.key, next, party, contact)" @open="emit('open', item.key)"
            @answered="pending = undefined" @cancel="cancel" @step="step(item.key, $event)" @move="move(item.key, $event)"
            @dragstart="dragStart(item, lane.value, $event)" @dragend="dragEnd" />
          <p v-if="dragging && dragging.lane === lane.value && !lane.items.some(item => item.state === state)" class="kb-drop-hint">Sem přetáhnout</p>
          <template v-if="editable && state !== 'blocked'">
            <form v-if="adding === cellId(lane.value, state)" class="kb-add-form" @submit.prevent="add(lane.value, state)">
              <input v-model="title" class="md-input" data-kb-add-input :aria-label="`Nový požadavek ve sloupci ${label(state)}`" placeholder="Název požadavku, Enter"
                maxlength="200" @keydown.esc.prevent="adding = ''" @blur="!title.trim() && (adding = '')" />
            </form>
            <button v-else type="button" class="kb-add" @click="startAdd(lane.value, state)"><AtlasIcon name="plus" :size="14" />Požadavek</button>
          </template>
        </div>
      </div>
    </section>

    <!-- Folded under the board: „netýká se“ always, „hotovo“ when the room is short for five columns (the four that are worked on stay in one row). -->
    <section v-for="fold in folds" :key="fold.state" class="kb-fold" data-kb-cell data-kb-fade :data-fold="fold.state" :data-tone="fold.state"
      :data-over="over === cellId('fold', fold.state) || undefined"
      @dragover="dragging && !dragging.lane && ($event.preventDefault(), over = cellId('fold', fold.state))" @drop.prevent="drop('', fold.state)">
      <button type="button" class="kb-fold-toggle" :aria-expanded="unfolded[fold.state]" @click="unfolded[fold.state] = !unfolded[fold.state]">
        <AtlasIcon name="chevron-down" :size="14" /><AtlasIcon :name="stateIcons[fold.state]" :size="13" />{{ label(fold.state) }} <span class="kb-count">{{ fold.items.length }}</span>
      </button>
      <InlineReveal :open="unfolded[fold.state]">
        <div class="kb-fold-cards">
          <KanbanCard v-for="item in unfolded[fold.state] ? fold.items : []" :key="item.key" :item="item" :items="items" :editable="editable" :today="today" :show-section="true"
            :selected="selected === item.key" :changed-by="changedBy?.[item.key]" asking="" @change="emit('change', $event)" @state="(next, party, contact) => setState(item.key, next, party, contact)"
            @open="emit('open', item.key)" @step="() => {}" @move="() => {}" @dragstart="dragStart(item, '', $event)" @dragend="dragEnd" />
        </div>
      </InlineReveal>
    </section>
  </div>
</template>

<style scoped>
.kb { container: kb / inline-size; display: grid; gap: 18px; min-width: 0; }
.kb :is([data-tone="planned"]) { --tone: var(--rq-tone-planned); }
.kb [data-tone="waiting_for_input"] { --tone: var(--rq-tone-waiting_for_input); }
.kb [data-tone="in_progress"] { --tone: var(--rq-tone-in_progress); }
.kb [data-tone="done"] { --tone: var(--rq-tone-done); }
.kb [data-tone="blocked"] { --tone: var(--rq-tone-blocked); }
.kb [data-tone="not_applicable"] { --tone: var(--rq-tone-not_applicable); }
.kb-lane { display: grid; gap: 8px; }
.kb-lane-title { margin: 0; font-size: 1rem; font-weight: 650; color: var(--text); }
.kb-lane-title span, .kb-count { color: var(--text-dim, var(--muted)); font-weight: 500; font-variant-numeric: tabular-nums; }
/* The columns fill the room and wrap when it is short (the sidebar, the dock), one under another on a phone: never a sideways scroll. */
.kb-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: 14px 22px; align-items: start; }
.kb-col {
  position: relative; display: grid; gap: 8px; align-content: start; min-height: 9rem; padding: 8px 8px 6px; border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--tone) 32%, var(--line)); background: color-mix(in srgb, var(--tone) 5%, transparent);
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out);
}
.kb-col[data-tone="planned"] { border-color: var(--line); background: color-mix(in srgb, var(--text) 2.5%, transparent); }
.kb-col[data-over] { border-color: color-mix(in srgb, var(--tone) 70%, var(--line)); background: color-mix(in srgb, var(--tone) 11%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tone) 18%, transparent); }
.kb[data-grouping] .kb-col { min-height: 5rem; }
.kb-col-title { display: flex; align-items: center; gap: 6px; margin: 0; padding: 2px 4px 2px; font-size: 13px; font-weight: 650; color: var(--text); }
.kb-col-title :deep(svg) { color: var(--tone); flex: none; }
.kb-col[data-tone="in_progress"] .kb-col-title :deep(svg) { color: var(--accent-ink, var(--accent)); }
.kb-col-title.is-quiet { font-weight: 500; color: var(--text-dim, var(--muted)); }
/* The flow's arrow in the gap between neighbours, only where all the columns stand in one row. */
.kb-col[data-flow]::after { content: none; }
@container kb (min-width: 968px) {
  .kb-col[data-flow]::after {
    content: "⇢"; position: absolute; top: 3.25rem; right: -19px; width: 16px; text-align: center; font-size: 16px; line-height: 1;
    color: var(--text-dim, var(--muted)); opacity: .7; pointer-events: none;
  }
}
.kb-drop-hint { display: grid; place-items: center; min-height: 3rem; margin: 0; border: 1px dashed color-mix(in srgb, var(--tone) 45%, var(--line)); border-radius: 10px;
  color: var(--text-dim, var(--muted)); font-size: 12.5px; animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-add { display: inline-flex; align-items: center; gap: 6px; justify-self: start; min-height: 28px; padding: 0 8px; border: 0; border-radius: 7px; background: transparent;
  color: var(--text-dim, var(--muted)); font: inherit; font-size: 13px; cursor: pointer; opacity: .8;
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), color var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .kb-add:hover { background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text); opacity: 1; } }
.kb-add:focus-visible, .kb-fold-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; opacity: 1; }
.kb-add:active, .kb-fold-toggle:active { scale: var(--atlas-press); }
.kb[data-dragging] .kb-add { visibility: hidden; }
.kb-add-form { animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-add-form .md-input { box-sizing: border-box; width: 100%; min-height: 34px; padding: 0 10px; font: inherit; font-size: 13.5px; border: 1px solid var(--input-line, var(--line));
  border-radius: 8px; background: var(--surface, var(--bg)); color: var(--text); }
.kb-add-form .md-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.kb-fold { border-top: 1px solid var(--line); padding-top: 10px; border-radius: 0; }
.kb-fold[data-over] { background: color-mix(in srgb, var(--text) 4%, transparent); }
.kb-fold-toggle { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 8px 0 4px; border: 0; border-radius: 7px; background: transparent; color: var(--text-dim, var(--muted));
  font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-fold-toggle > :first-child { transition: rotate var(--atlas-motion-base) var(--atlas-ease-out); rotate: -90deg; }
.kb-fold-toggle[aria-expanded="true"] > :first-child { rotate: 0deg; }
@media (hover: hover) and (pointer: fine) { .kb-fold-toggle:hover { background: color-mix(in srgb, var(--text) 7%, transparent); } }
.kb-fold-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: 8px; padding-top: 8px; }
/* Short of room for five columns (the dock, the sidebar): „hotovo“ folds under the board, the four worked on stay in one row. A phone
   keeps it as a column under the others. */
.kb-fold[data-fold="done"] { display: none; }
@container kb (min-width: 521px) and (max-width: 967px) {
  .kb:not([data-grouping]) .kb-col[data-tone="done"] { display: none; }
  .kb-fold[data-fold="done"] { display: block; }
  .kb:not([data-grouping]) .kb-col[data-tone="in_progress"]::after { content: none; }
}
/* A phone: one column under another; an empty one is only its title (no drag there, the state menu moves a card). */
@container kb (max-width: 520px) {
  .kb-col { min-height: 0; }
  .kb-col:not(:has(.kb-card)) { padding-block: 4px; background: transparent; }
  .kb-col:not(:has(.kb-card)) .kb-add { display: none; }
}
@media (pointer: coarse) { .kb-add, .kb-fold-toggle { min-height: 40px; } }
</style>
