<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import InlineReveal from "../../../settings/InlineReveal.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import { useToast } from "../../../../composables/useToast";
import { animateAtlas, FEEDBACK_HOLD_MS, literalMs, motionMs, travelTiming } from "../../../../motion/aiMotion";
import { stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import type { RequirementState } from "../../../../projector/requirementTypes";
import KanbanCard from "./KanbanCard.vue";
import { addTo, capital, columnId, columnsOf, flowsInto, lanesOf, moveTo, placeOf, restore, type Column, type Palette, type Grouping, type KanbanRequirement } from "./data";
import { flyerOf, flyTo, offsetToMiddle } from "./fly";

/**
 * Prototype 5.3: the page's requirements as a Kanban, a view of the document (its headings), not a board of its own. Columns are the
 * states (columnStates) and up to three words of „Vlastní…“ in use, each after the state it counts as (columnsOf); lanes optional (sections or parties). A card moves by a drag, by Alt+←/→ or by its state menu; every way changes
 * the heading's state only. Into „blokováno“ and „čeká na vstup“ the card asks what the state menu asks; Esc takes the move back.
 * „Netýká se“ folds under the board. Quick add at a column's foot writes a heading at the end of its section.
 * Short of room for five columns (the dock, a small window, a phone) the board shows one column at a time with a switcher of the
 * columns and their counts; no wrapping, no folding. A card moves there by its state menu, flies to its column's tab and a toast offers
 * „Zpět“; the drag is the wide board's.
 */
const props = defineProps<{
  items: readonly KanbanRequirement[]; editable: boolean; today: string; grouping: Grouping; selected: string; palette: Palette;
  /** Cards someone else's change carries over the board right now (the AI's stack): their place is kept, they are not drawn. */
  held?: ReadonlySet<string>;
}>();
const emit = defineEmits<{ change: [items: KanbanRequirement[]]; open: [key: string] }>();

const root = ref<HTMLElement>();
const layer = ref<HTMLElement>();
const lanes = computed(() => lanesOf(props.items.filter(item => item.state !== "not_applicable"), props.grouping));
const folds = computed(() => (["not_applicable"] as const).filter(state => props.items.some(item => item.state === state))
  .map(state => ({ state, items: props.items.filter(item => item.state === state) })));
const unfolded = reactive({ not_applicable: false });
const label = (state: RequirementState) => capital(requirementStateLabel(state));
/**
 * The room decides (measured here: the board's own width): 10.5 rem a column and its gap. Five columns of the states fit from 904 px;
 * each word column asks for 184 px more and gives way first (its cards keep the word as a chip), so the dock on 1440 px keeps five
 * columns. Short of room for the five, one column at a time (`narrow`) with all of them in the switcher.
 */
const width = ref(Infinity);
const fits = computed(() => Math.floor((width.value + 16) / 184));
const narrow = computed(() => fits.value < 5);
const columns = computed(() => columnsOf(props.items, narrow.value ? 3 : Math.min(3, fits.value - 5)));
const columnLabel = (column: Column) => column.word ? capital(column.word) : label(column.state);
const placed = (item: KanbanRequirement) => placeOf(columns.value, item);
const inColumn = (items: readonly KanbanRequirement[], column: Column) => items.filter(item => placed(item) === column.id);
/** The word of a card whose word has no column: a chip on the card. */
const chipOf = (item: KanbanRequirement) => item.stateLabel && placed(item) === item.state ? item.stateLabel : "";
let observer: ResizeObserver | undefined;
onMounted(() => { observer = new ResizeObserver(([entry]) => { width.value = entry?.contentRect.width ?? 0; }); if (root.value) observer.observe(root.value); });
onBeforeUnmount(() => observer?.disconnect());
/** The column shown when there is room for one: what is being worked on first. A word column that empties gives way to its state. */
const column = ref("in_progress");
watch(columns, list => { if (!list.some(each => each.id === column.value)) column.value = column.value.split(":")[0]!; });
const shownColumn = computed(() => columns.value.find(each => each.id === column.value));
const switcher = computed(() => columns.value.map(each => ({
  value: each.id, label: columnLabel(each), icon: each.word ? "pencil" : stateIcons[each.state], badge: String(inColumn(props.items, each).length),
})));
const tabOf = (state: string) => root.value?.querySelector<HTMLElement>(`.kb-switch [data-value="${state}"]`) ?? undefined;
const toaster = useToast();

/**
 * One column shown: a card whose state changes to a column not shown flies to that column's tab and is gone (its count bumps), a toast
 * says where it went and offers „Zpět“ (a move of one's own only: someone else's change has no undo here).
 */
let own: readonly KanbanRequirement[] | undefined;
function change(next: KanbanRequirement[]) { own = props.items; emit("change", next); }
watch(() => props.items, (next, previous) => {
  const mine = own; own = undefined;
  if (!narrow.value || !layer.value) return;
  const leaving = next.flatMap(item => {
    const was = previous.find(other => other.key === item.key);
    const from = was && placed(was), to = placed(item);
    const card = from && from !== to && from === column.value && to !== column.value && !props.held?.has(item.key) ? cardOf(item.key) : undefined;
    return card ? [{ item, flyer: flyerOf(card, layer.value!) }] : [];
  });
  if (!leaving.length) return;
  void nextTick(() => {
    for (const { item, flyer } of leaving) {
      const tab = tabOf(placed(item))?.getBoundingClientRect(), to = tab ? offsetToMiddle(flyer, layer.value!, tab) : { x: 0, y: -24 };
      void flyTo(flyer, to.x, to.y, travelTiming(flyer.element, Math.hypot(to.x, to.y), true), { scale: ".35", opacity: 0 }).then(() => flyer.element.remove());
      bump(placed(item));
    }
    if (mine && leaving.length === 1) {
      const { item } = leaving[0]!;
      toaster.success(whereIs(item), { id: "kb-move", undo: () => emit("change", restore(props.items, mine, item.key)) });
    }
  });
}, { flush: "pre" });
/** The tab of a column that just got a card: its count pops and stays marked for a moment (a second card in that moment marks it anew). */
const bumps = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
function bump(state: string) {
  const tab = tabOf(state);
  if (!tab) return;
  tab.classList.add("is-bumped");
  animateAtlas(tab.querySelector(".option-pill-badge"), [{ scale: 1 }, { scale: 1.35, offset: 0.4 }, { scale: 1 }], { duration: motionMs(tab, "--atlas-motion-pop") });
  clearTimeout(bumps.get(tab));
  bumps.set(tab, setTimeout(() => tab.classList.remove("is-bumped"), literalMs(tab, FEEDBACK_HOLD_MS)));
}
/** Where a card is now, in words (the toast of one column shown, the live region of the wide board). */
function whereIs(item: KanbanRequirement) {
  const where = columns.value.find(each => each.id === placed(item));
  return `„${item.title}“ je ve sloupci ${where ? columnLabel(where) : label(item.state)}.`;
}
/** A move of one's own read out on the wide board (one column shown says it in its toast). */
const said = ref("");
function announce(key: string) {
  void nextTick(() => { const item = props.items.find(each => each.key === key); if (item && !narrow.value) said.value = whereIs(item); });
}
defineExpose({ bump, tabOf, narrow });

// A move into „blokováno“ or „čeká na vstup“ asks at the card; until it is answered the document before it (and the column shown) is
// kept for Esc.
const pending = ref<{ key: string; state: "blocked" | "waiting_for_input"; before: readonly KanbanRequirement[]; column: string }>();
function setState(key: string, state: RequirementState, party?: string, partyContactId?: string, word = ""): boolean {
  const before = props.items;
  let next = moveTo(before, key, state, word);
  if (party !== undefined) next = next.map(item => item.key === key ? { ...item, party, partyContactId: partyContactId ?? "" } : item);
  const asks = !pending.value && (state === "blocked" || (state === "waiting_for_input" && party === undefined)), shown = column.value;
  // One column shown: a move that asks takes the reader along to the card's new column, where it asks.
  if (asks && narrow.value) column.value = columnId(state, word);
  change(next);
  if (asks) pending.value = { key, state: state as "blocked" | "waiting_for_input", before, column: shown };
  return asks;
}
/** A move by the state menu or the keyboard: read out where the card went. */
function pickState(key: string, state: RequirementState, party?: string, partyContactId?: string, word = "") {
  setState(key, state, party, partyContactId, word);
  announce(key);
}
/** Esc at the question: the card goes back where it was (only it: a change of someone else's meanwhile stays), and so does the column shown. */
function cancel() {
  const was = pending.value;
  pending.value = undefined;
  if (!was) return;
  if (narrow.value) column.value = was.column;
  change(restore(props.items, was.before, was.key));
  announce(was.key);
  void nextTick(() => focusCard(was.key));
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
/** The lane a card belongs to (lanesOf): a card of the folded „netýká se“ goes back only into its own lane; „netýká se“ takes any. */
const laneOf = (item: KanbanRequirement) => props.grouping === "section" ? item.section : props.grouping === "party" ? item.party.trim() : "";
function dragOver(lane: string, state: string, event: DragEvent) {
  if (!dragging.value || dragging.value.lane !== lane) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  over.value = cellId(lane, state);
}
function drop(lane: string, target: Column) {
  const key = dragging.value?.key, item = props.items.find(each => each.key === key);
  dragEnd();
  if (!key || !item || placed(item) === target.id) return;
  // A drag offers „Zpět“ as a move on one column does (a move that asks is taken back by Esc at its question).
  const before = props.items;
  if (!setState(key, target.state, undefined, undefined, target.word)) void nextTick(() => {
    const moved = props.items.find(each => each.key === key);
    if (moved) toaster.success(whereIs(moved), { id: "kb-move", undo: () => emit("change", restore(props.items, before, key)) });
  });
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
  const item = props.items.find(each => each.key === key);
  const at = item ? columns.value.findIndex(each => each.id === placed(item)) : -1, next = columns.value[at + by];
  if (at < 0 || !next) return;
  pickState(key, next.state, undefined, undefined, next.word);
  // Gone to a column not shown: the keys stay with its tab.
  void nextTick(() => cardOf(key) ? focusCard(key) : tabOf(next.id)?.focus());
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
  change(addTo(props.items, title.value, state, props.grouping, lane));
  title.value = "";
}
</script>

<template>
  <div ref="root" class="kb atlas-requirement-summary-view" :data-grouping="grouping || undefined" :data-dragging="dragging ? '' : undefined"
    :data-narrow="narrow || undefined" :style="{ '--kb-cols': columns.length }">
    <!-- One column at a time when the room is short (CSS shows it then): the columns with their counts, the shown one chosen. -->
    <OptionPills v-model="column" class="kb-switch settings-ui" segmented hide-label label="Sloupec Kanbanu" :options="switcher" />
    <p v-if="narrow && shownColumn" class="kb-shown" aria-hidden="true">
      <AtlasIcon :name="shownColumn.word ? 'pencil' : stateIcons[shownColumn.state]" :size="14" />{{ columnLabel(shownColumn) }}
      <span v-if="shownColumn.word" class="kb-count">· počítá se jako {{ requirementStateLabel(shownColumn.state) }}</span>
    </p>
    <section v-for="(lane, laneIndex) in lanes" :key="lane.value" class="kb-lane" :aria-label="lane.label || 'Požadavky podle stavu'">
      <h3 v-if="grouping" class="kb-lane-title" data-kb-fade>{{ lane.label }} <span class="kb-tick"><Transition name="kb-tick"><span :key="lane.items.length">{{ lane.items.length }}</span></Transition></span></h3>
      <div class="kb-columns">
        <div v-for="col in columns" :key="col.id" class="kb-col" data-kb-cell data-kb-fade :data-tone="col.state" :data-word="col.word || undefined" :data-flow="flowsInto(col.state) || undefined"
          :data-shown="col.id === column || undefined" :data-target="dragging?.lane === lane.value || undefined" :data-over="over === cellId(lane.value, col.id) || undefined" @dragover="dragOver(lane.value, col.id, $event)"
          @dragleave="over === cellId(lane.value, col.id) && (over = '')" @drop.prevent="drop(lane.value, col)">
          <h4 class="kb-col-title" :class="{ 'is-quiet': grouping && laneIndex > 0 }" :title="col.word ? `Vlastní stav, počítá se jako ${requirementStateLabel(col.state)}` : undefined">
            <AtlasIcon :name="col.word ? 'pencil' : stateIcons[col.state]" :size="13" /><span class="kb-col-name" :title="columnLabel(col)">{{ columnLabel(col) }}</span>
            <!-- A count that changes rolls to its new number. -->
            <span class="kb-count kb-tick"><Transition name="kb-tick"><span :key="inColumn(lane.items, col).length">{{ inColumn(lane.items, col).length }}</span></Transition></span>
          </h4>
          <KanbanCard v-for="item in inColumn(lane.items, col)" :key="item.key" :item="item" :items="items" :editable="editable" :movable="editable && !narrow" :today="today"
            :show-section="grouping !== 'section'" :class="{ 'is-dragging': dimmed === item.key, 'is-held': held?.has(item.key) }" :selected="selected === item.key" :word="chipOf(item)" :palette="palette" :peek="!dragging && !held?.has(item.key)" :asking="pending?.key === item.key ? pending.state : ''"
            @change="change" @state="(next, party, contact) => pickState(item.key, next, party, contact)" @label="(word, state) => pickState(item.key, state, undefined, undefined, word)" @open="emit('open', item.key)"
            @answered="pending = undefined" @cancel="cancel" @step="step(item.key, $event)" @move="move(item.key, $event)"
            @dragstart="dragStart(item, lane.value, $event)" @dragend="dragEnd" />
          <p v-if="dragging && dragging.lane === lane.value && !inColumn(lane.items, col).length" class="kb-drop-hint">Sem přetáhnout</p>
          <template v-if="editable && col.state !== 'blocked' && !col.word">
            <form v-if="adding === cellId(lane.value, col.id)" class="kb-add-form" @submit.prevent="add(lane.value, col.state)">
              <input v-model="title" class="md-input" data-kb-add-input :aria-label="`Nový požadavek ve sloupci ${columnLabel(col)}`" placeholder="Název požadavku, Enter"
                maxlength="200" @keydown.esc.prevent="adding = ''" @blur="!title.trim() && (adding = '')" />
            </form>
            <button v-else type="button" class="kb-add" @click="startAdd(lane.value, col.id)"><AtlasIcon name="plus" :size="14" />Požadavek</button>
          </template>
        </div>
      </div>
    </section>

    <!-- Folded under the board: „netýká se“. -->
    <section v-for="fold in folds" :key="fold.state" class="kb-fold" data-kb-cell data-kb-fade :data-fold="fold.state" :data-tone="fold.state"
      :data-over="over === cellId('fold', fold.state) || undefined"
      @dragover="dragging && ($event.preventDefault(), over = cellId('fold', fold.state))" @drop.prevent="drop('', { id: fold.state, state: fold.state, word: '' })">
      <button type="button" class="kb-fold-toggle" :aria-expanded="unfolded[fold.state]" @click="unfolded[fold.state] = !unfolded[fold.state]">
        <AtlasIcon name="chevron-down" :size="14" /><AtlasIcon :name="stateIcons[fold.state]" :size="13" />{{ label(fold.state) }} <span class="kb-count">{{ fold.items.length }}</span>
      </button>
      <InlineReveal :open="unfolded[fold.state]">
        <div class="kb-fold-cards">
          <KanbanCard v-for="item in unfolded[fold.state] ? fold.items : []" :key="item.key" :item="item" :items="items" :editable="editable" :movable="editable && !narrow" :today="today" :show-section="true"
            :selected="selected === item.key" :word="chipOf(item)" :palette="palette" :peek="!dragging" asking="" @change="change" @state="(next, party, contact) => pickState(item.key, next, party, contact)"
            @label="(word, state) => pickState(item.key, state, undefined, undefined, word)"
            @open="emit('open', item.key)" @step="() => {}" @move="() => {}" @dragstart="dragStart(item, laneOf(item), $event)" @dragend="dragEnd" />
        </div>
      </InlineReveal>
    </section>
    <p class="st-sr-only" aria-live="polite">{{ said }}</p>
    <!-- Copies of cards on their way to a column that is not shown. -->
    <div ref="layer" class="kb-fly" aria-hidden="true" />
  </div>
</template>

<style scoped>
.kb { container: kb / inline-size; position: relative; display: grid; gap: 14px; min-width: 0; }
.kb-fly { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
.kb-switch { display: none; }
/* The columns' tones are the product's (--rq-tone-* by `data-tone`, requirements.css: .kb is a requirements summary view). */
.kb-lane { display: grid; gap: 6px; }
/* A rolling number: the old one leaves upwards, the new one comes from below (rise token, so reduced motion only fades). */
.kb-tick { display: inline-grid; overflow: hidden; vertical-align: bottom; }
.kb-tick > * { grid-area: 1 / 1; }
.kb-tick-enter-active, .kb-tick-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), translate var(--atlas-motion-base) var(--atlas-ease-out); }
.kb-tick-enter-from { opacity: 0; translate: 0 calc(var(--atlas-rise) * 1.25); }
.kb-tick-leave-to { opacity: 0; translate: 0 calc(var(--atlas-rise) * -1.25); }
.kb-lane-title { margin: 0; font-size: 1rem; font-weight: 650; color: var(--text); }
.kb-lane-title span, .kb-count { color: var(--text-dim, var(--muted)); font-weight: 500; font-variant-numeric: tabular-nums; }
/* All columns side by side, equally tall in a lane, or one when the room is short (below): never a wrap, never a sideways scroll. */
.kb-columns { display: grid; grid-template-columns: repeat(var(--kb-cols, 5), minmax(0, 1fr)); gap: 12px 16px; align-items: stretch; }
.kb-col {
  position: relative; display: grid; gap: 6px; align-content: start; min-height: 7rem; padding: 6px 6px 4px; border-radius: 12px;
  outline: 1.5px dashed transparent; outline-offset: -5px;
  border: 1px solid color-mix(in srgb, var(--tone) 32%, var(--line)); background: color-mix(in srgb, var(--tone) 4%, transparent);
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out),
    outline-color var(--atlas-motion-base) var(--atlas-ease-out);
}
/* While a card is carried: every column of its lane says it takes it (the one under the pointer lights up, below). */
.kb-col[data-target] { outline-color: color-mix(in srgb, var(--tone) 40%, transparent); }
.kb-col[data-tone="planned"][data-target] { outline-color: color-mix(in srgb, var(--text) 22%, transparent); }
.kb-col[data-tone="planned"] { border-color: var(--line); background: color-mix(in srgb, var(--text) 2.5%, transparent); }
.kb-col[data-over] { border-color: color-mix(in srgb, var(--tone) 70%, var(--line)); background: color-mix(in srgb, var(--tone) 11%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tone) 18%, transparent); }
.kb[data-grouping] .kb-col { min-height: 4rem; }
.kb-col-title { display: flex; align-items: center; gap: 6px; margin: 0; padding: 2px 4px 2px; font-size: 13px; font-weight: 650; color: var(--text); }
.kb-col-title :deep(svg) { color: var(--tone); flex: none; }
.kb-col[data-tone="in_progress"] .kb-col-title :deep(svg) { color: var(--accent-ink, var(--accent)); }
.kb-col-title.is-quiet { font-weight: 500; color: var(--text-dim, var(--muted)); }
.kb-col-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* A word of „Vlastní…“: its state's tone, a dashed edge (the heading's own word, not one of the states). */
.kb-col[data-word] { border-style: dashed; }
/* The flow's arrow in the gap between neighbours. */
.kb-col[data-flow]::after {
  content: "⇢"; position: absolute; top: 3.25rem; right: -17px; width: 16px; text-align: center; font-size: 15px; line-height: 1;
  color: var(--text-dim, var(--muted)); opacity: .7; pointer-events: none;
}
.kb-drop-hint { display: grid; place-items: center; min-height: 3rem; margin: 0; border: 1px dashed color-mix(in srgb, var(--tone) 45%, var(--line)); border-radius: 10px;
  color: var(--text-dim, var(--muted)); font-size: 12.5px; animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); }
.kb-add { display: inline-flex; align-items: center; gap: 6px; justify-self: start; min-height: 28px; padding: 0 8px; border: 0; border-radius: 7px; background: transparent;
  color: var(--text-dim, var(--muted)); font: inherit; font-size: 13px; cursor: pointer;
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .kb-add:hover { background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text); } }
.kb-add:focus-visible, .kb-fold-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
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
/* Short of room for all the columns (`narrow`): the switcher and the chosen column, in every lane. */
.kb[data-narrow] .kb-switch { display: grid; position: sticky; top: 0; z-index: 2; padding-block: 2px; background: var(--paper, var(--bg)); }
.kb[data-narrow] .kb-switch :deep(.option-pills-group) { width: 100%; }
.kb[data-narrow] .kb-switch :deep(.option-pill) { flex: 1 1 0; justify-content: center; min-width: 0; }
.kb[data-narrow] .kb-switch :deep(.option-pill > span:not(.option-pill-badge)) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb[data-narrow] .kb-columns { grid-template-columns: minmax(0, 1fr); }
.kb[data-narrow] .kb-col:not([data-shown]) { display: none; }
.kb[data-narrow] .kb-col-title { display: none; }
.kb[data-narrow] .kb-col { min-height: 3rem; }
.kb[data-narrow] .kb-col[data-flow]::after { content: none; }
/* The shown column's name under the switcher (its title in the lanes is hidden then). */
.kb-shown { display: flex; align-items: center; gap: 6px; margin: -8px 0 0; font-size: 13px; font-weight: 650; color: var(--text); }
/* Too narrow for all the names: icons and counts; the name stays for a screen reader and shows under the switcher. */
@container kb (max-width: 760px) {
  .kb-switch :deep(.option-pill > span:not(.option-pill-badge)) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .kb-switch :deep(.option-pill) { gap: 4px; padding-inline: 6px; }
}
.kb-switch :deep(.option-pill-badge) { transition: background-color var(--atlas-motion-base) var(--atlas-ease-out), color var(--atlas-motion-base) var(--atlas-ease-out); }
/* The segmented look's chosen pill is light: its count keeps the quiet badge (OptionPills paints it for the accent pill). */
.kb-switch :deep(.option-pill[data-state="checked"] .option-pill-badge) { background: var(--hover); color: var(--text); }
.kb-switch :deep(.option-pill.is-bumped .option-pill-badge) { background: var(--accent); color: var(--on-accent); }
@media (pointer: coarse) { .kb-add, .kb-fold-toggle { min-height: 40px; } }
</style>
