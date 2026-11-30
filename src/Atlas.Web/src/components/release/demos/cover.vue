<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import "../../../collaborationPresence.css";
import { themedUserColor } from "../../../live/collaboratorColors";
import { createPointerGlide } from "../../../live/pointerGlide";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/components-release";
import { useDemoLoop, type At } from "./demoClock";

// Obrázek v záhlaví (5.3, prototype): the page takes its space's header drawing, which unfolds above the title; then a colleague picks
// another one from the catalogue in the page's appearance and the header cross-fades to it.
const d = t.demos.cover;
const jana = computed(() => themedUserColor("00000004"));
/** Catalogue drawings in the line style of the marks, each a few strokes of the release's colours. */
const DRAWINGS = [
  [["M0 40C40 22 70 46 110 32S180 14 220 30S280 40 300 26", "#7058de"], ["M0 48C50 34 80 52 130 40S200 26 240 40S290 46 300 38", "#159daa"], ["M0 30C30 16 60 30 100 22S170 6 210 18S270 26 300 14", "#ec6f3f"]],
  [["M0 52L60 22L96 40L150 10L204 42L240 26L300 50", "#4c78e5"], ["M0 56L44 40L80 50L130 34L180 52L250 38L300 56", "#2fae6f"], ["M248 14a8 8 0 1 0 .1 0", "#d9a21f"]],
  [["M20 28h40M80 18h60M160 36h50M230 22h50", "#e0457f"], ["M40 44h50M120 46h40M190 12h40M250 44h30", "#7058de"], ["M10 12h30M100 30h40M210 28h20", "#159daa"]],
] as const;
const root = ref<HTMLElement>();
const hand = ref<{ $el: HTMLElement }>();
const thumbs = ref<HTMLElement[]>([]);
const shown = ref(false), drawing = ref(0), picker = ref(false), pressed = ref(false);
// The finished picture (reduced motion) has nobody at work: no pointers.
const resting = ref(false);
const glide = createPointerGlide(() => root.value!, (element, x, y) => { element.style.transform = `translate3d(${x}px, ${y}px, 0)`; });
onBeforeUnmount(() => glide.stop());

function centre(el: HTMLElement | undefined): [number, number] {
  const box = root.value!.getBoundingClientRect(), rect = el!.getBoundingClientRect();
  return [rect.left - box.left + rect.width * .55, rect.top - box.top + rect.height * .6];
}
function move(at: At, from: number, a: [number, number], b: [number, number], ms: number) {
  for (let s = 0; s <= ms; s += 50) {
    const k = s / ms, e = k * k * (3 - 2 * k), bow = Math.sin(Math.PI * k) * 12;
    at(from + s, () => glide.to(hand.value!.$el, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - bow));
  }
}

useDemoLoop(root, (at) => {
  const out: [number, number] = [root.value!.clientWidth + 30, root.value!.clientHeight + 20];
  at(0, () => { shown.value = false; drawing.value = 0; picker.value = false; glide.to(hand.value!.$el, ...out, true); });
  at(600, () => { shown.value = true; });
  at(2300, () => { picker.value = true; });
  at(2500, () => move(at, 0, out, centre(thumbs.value[1]), 800));
  at(3400, () => { pressed.value = true; });
  at(3600, () => { pressed.value = false; drawing.value = 1; });
  at(4700, () => { picker.value = false; move(at, 0, centre(thumbs.value[1]), out, 700); });
  return 8000;
}, () => { resting.value = true; shown.value = true; drawing.value = 1; });
</script>

<template>
  <div ref="root" class="release-demo demo-cover" aria-hidden="true">
    <div class="demo-cover-head" :class="{ 'is-shown': shown }">
      <svg v-for="(strokes, index) in DRAWINGS.slice(0, 2)" :key="index" viewBox="0 0 300 60" preserveAspectRatio="xMidYMid slice" :class="{ 'is-on': drawing === index }">
        <path v-for="[path, color] in strokes" :key="path" :d="path" :stroke="color" />
      </svg>
    </div>
    <div class="demo-cover-page" :class="{ 'is-low': shown }">
      <b>{{ d.title }}</b>
      <span class="demo-cover-text" /><span class="demo-cover-text is-short" />
    </div>
    <div class="demo-cover-picker" :class="{ 'is-open': picker }">
      <small>{{ d.picker }}</small>
      <span class="demo-cover-thumbs">
        <span v-for="(strokes, index) in DRAWINGS" :key="index" ref="thumbs" class="demo-cover-thumb" :class="{ 'is-picked': drawing === index, 'is-pressed': pressed && index === 1 }">
          <svg viewBox="0 0 300 60" preserveAspectRatio="xMidYMid slice"><path v-for="[path, color] in strokes" :key="path" :d="path" :stroke="color" /></svg>
        </span>
      </span>
    </div>
    <CollaborationPointer v-if="!resting" ref="hand" name="Jana" :color="jana" :class="{ 'is-pressed': pressed }" />
  </div>
</template>

<style scoped>
.demo-cover { position: relative; height: 100%; overflow: hidden; font-size: 12px; }
.demo-cover-head {
  position: absolute; inset: 0 0 auto; height: 58px; overflow: hidden; border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--accent) 5%, var(--surface)); opacity: 0; translate: 0 -12px;
  transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-pop) var(--atlas-ease-out);
}
.demo-cover-head.is-shown { opacity: 1; translate: none; }
.demo-cover-head svg { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity var(--atlas-motion-pop) var(--atlas-ease-out); }
.demo-cover-head svg.is-on { opacity: 1; }
.demo-cover svg path { fill: none; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
/* The page's title and text make room for the header by gliding down, never by jumping. */
.demo-cover-page { display: grid; gap: 6px; padding: 14px 16px; transition: translate var(--atlas-motion-pop) var(--atlas-ease-out); }
.demo-cover-page.is-low { translate: 0 56px; }
.demo-cover-page b { overflow: hidden; font-size: 15px; text-overflow: ellipsis; white-space: nowrap; }
.demo-cover-text { display: block; height: 7px; border-radius: 4px; background: color-mix(in srgb, var(--text) 8%, transparent); }
.demo-cover-text.is-short { width: 62%; }
.demo-cover-picker {
  position: absolute; top: 34px; right: 12px; display: grid; gap: 5px; padding: 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface);
  box-shadow: var(--refresh-card-shadow-hover, 0 6px 18px rgb(0 0 0 / .08)); opacity: 0; scale: var(--st-pop-from, .98); transform-origin: top right; pointer-events: none;
  transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), scale var(--atlas-motion-base) var(--atlas-ease-out);
}
.demo-cover-picker.is-open { opacity: 1; scale: 1; }
.demo-cover-picker small { color: var(--muted); font-size: 10.5px; font-weight: 600; }
.demo-cover-thumbs { display: flex; gap: 5px; }
.demo-cover-thumb {
  display: block; width: 46px; height: 24px; overflow: hidden; border-radius: 5px; background: color-mix(in srgb, var(--accent) 5%, var(--surface));
  outline: 1px solid var(--line); transition: outline-color var(--atlas-motion-base) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out);
}
.demo-cover-thumb svg { display: block; width: 100%; height: 100%; }
.demo-cover-thumb svg path { stroke-width: 1.4; }
.demo-cover-thumb.is-picked { outline: 2px solid var(--accent); }
.demo-cover-thumb.is-pressed { scale: var(--atlas-press, .98); }
</style>
