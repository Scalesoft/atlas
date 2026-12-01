<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import "../../../collaborationPresence.css";
import { themedUserColor } from "../../../live/collaboratorColors";
import { createPointerGlide } from "../../../live/pointerGlide";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/components-release";
import { useDemoLoop, type At } from "./demoClock";

// Kanban požadavků (5.3): the requirements of a page as cards in columns by state. The assistant (through MCP) takes one
// card to Hotovo and another on to Rozpracováno, a colleague drags a third, and the counts follow; everyone sees it live.
const d = t.demos.kanban;
const jana = computed(() => themedUserColor("00000004"));
/** [card, column, order in the column] at the start of a round. */
const START: [number, number, number][] = [[0, 0, 0], [3, 0, 1], [6, 0, 2], [4, 1, 0], [2, 2, 0], [5, 2, 1], [1, 3, 0], [7, 3, 1]];
/** Where they stand after the round. */
const END: [number, number, number][] = [[0, 1, 0], [3, 0, 1], [6, 0, 2], [4, 2, 2], [2, 3, 2], [5, 2, 1], [1, 3, 0], [7, 3, 1]];
const root = ref<HTMLElement>();
const board = ref<HTMLElement>();
const agent = ref<{ $el: HTMLElement }>();
const hand = ref<{ $el: HTMLElement }>();
const cards = ref(START.map(([card, col, order]) => ({ card, col, order })));
const carried = ref(-1), landed = ref(-1), pressed = ref([false, false]);
const slots = computed(() => new Map(cards.value.map((item) => [item.card, cards.value.filter((other) => other.col === item.col && other.order < item.order).length])));
const counts = computed(() => d.columns.map((_, col) => cards.value.filter((item) => item.col === col).length));
// The finished picture (reduced motion) has nobody at work: no pointers.
const resting = ref(false);
const glide = createPointerGlide(() => root.value!, (element, x, y) => { element.style.transform = `translate3d(${x}px, ${y}px, 0)`; });
onBeforeUnmount(() => glide.stop());

/** The columns' state tones, as the product's --rq-tone-* (projector/requirements.css): planned, waiting for input, in progress, done. */
const TONES = ["color-mix(in srgb, var(--text) 30%, transparent)", "var(--warning, #975a16)", "var(--accent)", "var(--success, #2f855a)"];
const ROW = 28;
/** Where a card in a column and slot has its middle, in the demo's box. */
function spot(col: number, slot: number): [number, number] {
  const box = root.value!.getBoundingClientRect(), area = board.value!.getBoundingClientRect(), pitch = (area.width + 6) / 4;
  return [area.left - box.left + col * pitch + pitch * .45, area.top - box.top + slot * ROW + ROW * .45];
}
function move(at: At, from: number, who: HTMLElement, a: [number, number], b: [number, number], ms: number) {
  for (let s = 0; s <= ms; s += 50) {
    const k = s / ms, e = k * k * (3 - 2 * k), bow = Math.sin(Math.PI * k) * 10;
    at(from + s, () => glide.to(who, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - bow));
  }
}
/** A pointer comes, takes `card` and lays it at the end of column `to`; the carry lasts as long as the card's own glide. */
function carry(at: At, from: number, who: 0 | 1, card: number, to: number, out: [number, number]): number {
  const pointer = (who ? hand : agent).value!.$el;
  let start: [number, number] = out, end: [number, number] = out;
  at(from, () => {
    const item = cards.value.find((entry) => entry.card === card)!;
    start = spot(item.col, slots.value.get(card)!);
    end = spot(to, counts.value[to]!);
    move(at, 0, pointer, out, start, 700);
  });
  at(from + 760, () => { pressed.value[who] = true; carried.value = card; });
  at(from + 900, () => {
    const item = cards.value.find((entry) => entry.card === card)!;
    item.col = to; item.order = Math.max(-1, ...cards.value.filter((entry) => entry.col === to).map((entry) => entry.order)) + 1;
    move(at, 0, pointer, start, end, 520);
  });
  at(from + 1480, () => { pressed.value[who] = false; carried.value = -1; landed.value = card; });
  at(from + 1600, () => move(at, 0, pointer, end, out, 700));
  return from + 2300;
}

useDemoLoop(root, (at) => {
  const width = root.value!.clientWidth, height = root.value!.clientHeight;
  const agentOut: [number, number] = [width + 30, -10], janaOut: [number, number] = [-30, height + 10];
  at(0, () => {
    cards.value = START.map(([card, col, order]) => ({ card, col, order })); carried.value = -1; landed.value = -1;
    glide.to(agent.value!.$el, ...agentOut, true); glide.to(hand.value!.$el, ...janaOut, true);
  });
  carry(at, 500, 0, 2, 3, agentOut);
  carry(at, 2300, 0, 4, 2, agentOut);
  const end = carry(at, 3700, 1, 0, 1, janaOut);
  return end + 2400;
}, () => { resting.value = true; cards.value = END.map(([card, col, order]) => ({ card, col, order })); });
</script>

<template>
  <div ref="root" class="release-demo demo-kanban" aria-hidden="true">
    <div class="demo-kanban-heads">
      <span v-for="(column, col) in d.columns" :key="column" class="demo-kanban-head" :style="{ '--tone': TONES[col] }"><span>{{ column }}</span><b :key="counts[col]">{{ counts[col] }}</b></span>
    </div>
    <div ref="board" class="demo-kanban-board">
      <span v-for="item in cards" :key="item.card" class="demo-kanban-card"
        :class="{ 'is-carried': carried === item.card, 'is-landed': landed === item.card }"
        :style="{ '--col': item.col, '--slot': slots.get(item.card), '--tone': TONES[item.col] }">{{ d.cards[item.card] }}</span>
    </div>
    <CollaborationPointer v-if="!resting" ref="agent" :name="d.agent" agent :class="{ 'is-pressed': pressed[0] }" />
    <CollaborationPointer v-if="!resting" ref="hand" :name="d.name" :color="jana" :class="{ 'is-pressed': pressed[1] }" />
  </div>
</template>

<style scoped>
.demo-kanban { container-type: inline-size; position: relative; display: grid; grid-template-rows: auto 1fr; gap: 6px; height: 100%; padding: 10px 12px; overflow: hidden; font-size: 11.5px; }
.demo-kanban-heads { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.demo-kanban-head { display: flex; align-items: center; gap: 4px; min-width: 0; padding: 2px 6px; border-radius: 6px; box-shadow: inset 0 2px 0 var(--tone); background: color-mix(in srgb, var(--tone) 10%, transparent); color: var(--muted); font-weight: 600; }
.demo-kanban-head > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.demo-kanban-head b { margin-left: auto; color: var(--text); font-variant-numeric: tabular-nums; animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
/* Cards stand by column and slot and glide to a new one; the column pitch is a card's width and the gap. */
.demo-kanban-board { position: relative; }
.demo-kanban-card {
  position: absolute; top: 0; left: 0; width: calc((100% - 18px) / 4); height: 24px; padding: 0 8px; overflow: hidden; border: 1px solid var(--line); border-radius: 7px;
  border-color: color-mix(in srgb, var(--tone) 45%, var(--line)); background: color-mix(in srgb, var(--tone) 7%, var(--surface)); line-height: 22px; text-overflow: ellipsis; white-space: nowrap;
  translate: calc(var(--col) * (100% + 6px)) calc(var(--slot) * 28px);
  transition: translate var(--atlas-ai-gather) var(--atlas-ease-inout), box-shadow var(--atlas-motion-base) var(--atlas-ease-out),
    scale var(--atlas-motion-base) var(--atlas-ease-out), border-color var(--atlas-motion-slow) var(--atlas-ease-out), background-color var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-kanban-card.is-carried { z-index: 1; scale: 1.06; box-shadow: var(--refresh-card-shadow-hover, 0 6px 18px rgb(0 0 0 / .12)); }
/* A card that lands glows once, like an accepted AI change (motion.css st-highlight). */
.demo-kanban-card.is-landed { animation: st-highlight var(--atlas-motion-glow) var(--atlas-ease-out); }
/* A phone-wide card: smaller type so four columns keep their words. */
@container (max-width: 480px) {
  .demo-kanban-heads, .demo-kanban-board { font-size: 10px; }
  .demo-kanban-head { padding-inline: 4px; }
  .demo-kanban-card { padding-inline: 5px; }
}
</style>
