<script setup lang="ts">
import { onBeforeUnmount, ref, useId } from "vue";
import { createPointerGlide } from "../../../live/pointerGlide";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/components-release";
import { typeText, useDemoLoop, type At } from "./demoClock";

// Sekvenční diagram (5.4): a message is drawn from a participant's lifeline to another at the height where it belongs, its text is
// typed in place, and its toolbar, beside it, turns it into a dashed reply.
const d = t.demos.sequence;
const uid = useId();
const root = ref<HTMLElement>();
const svg = ref<SVGSVGElement>();
const hand = ref<{ $el: HTMLElement }>();
const dashed = ref<HTMLElement>();
const resting = ref(false), fading = ref(false), pressed = ref(false);
const port = ref(false), dragging = ref(false), dragAt = ref<[number, number]>([185, 30]);
const added = ref(false), naming = ref(false), text = ref(""), selected = ref(false), toolbar = ref(false), toolbarAt = ref<[number, number]>([0, 0]), reply = ref(false);
const glide = createPointerGlide(() => root.value!, (element, x, y) => { element.style.transform = `translate3d(${x}px, ${y}px, 0)`; });
onBeforeUnmount(() => glide.stop());

/** The drawing's units (viewBox 0 0 240 104): the two lifelines and the height of the new message. */
const CLIENT = 55, SERVER = 185, Y = 78;

function px([x, y]: [number, number]): [number, number] {
  const matrix = svg.value!.getScreenCTM()!, box = root.value!.getBoundingClientRect(), point = new DOMPoint(x, y).matrixTransform(matrix);
  return [point.x - box.left, point.y - box.top];
}
function centre(el: HTMLElement | undefined): [number, number] {
  const box = root.value!.getBoundingClientRect(), rect = el!.getBoundingClientRect();
  return [rect.left - box.left + rect.width / 2, rect.top - box.top + rect.height / 2];
}
function move(at: At, from: number, a: [number, number], b: [number, number], ms: number, step?: (k: number) => void) {
  for (let s = 0; s <= ms; s += 40) {
    const k = s / ms, e = k * k * (3 - 2 * k), bow = Math.sin(Math.PI * k) * 8;
    at(from + s, () => { glide.to(hand.value!.$el, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - bow); step?.(e); });
  }
}
const press = (at: At, ms: number) => { at(ms, () => { pressed.value = true; }); at(ms + 220, () => { pressed.value = false; }); };

useDemoLoop(root, (at) => {
  const width = root.value!.clientWidth, height = root.value!.clientHeight;
  const out: [number, number] = [width + 30, height * .4];
  at(0, () => {
    fading.value = true; port.value = false; dragging.value = false; added.value = false; naming.value = false; text.value = "";
    selected.value = false; toolbar.value = false; reply.value = false; glide.to(hand.value!.$el, ...out, true);
  });
  at(80, () => { fading.value = false; });
  // From the point under the server's box down and across to the client: the message lands at the height where it is let go.
  at(300, () => move(at, 0, out, px([SERVER, 31]), 800));
  at(950, () => { port.value = true; });
  press(at, 1250);
  at(1300, () => {
    dragging.value = true;
    move(at, 0, px([SERVER, 31]), px([CLIENT, Y]), 1100, (k) => { dragAt.value = [SERVER + (CLIENT - SERVER) * k, 31 + (Y - 31) * k]; });
  });
  at(2450, () => { dragging.value = false; port.value = false; added.value = true; naming.value = true; });
  typeText(at, 2750, d.response, (value) => { text.value = value; }, 90);
  at(3600, () => { naming.value = false; });
  // A click selects it; its toolbar beside it makes it a dashed reply.
  at(3700, () => move(at, 0, px([CLIENT, Y]), px([120, Y]), 600));
  press(at, 4400);
  at(4500, () => { selected.value = true; toolbarAt.value = px([120, Y]); toolbar.value = true; });
  at(4950, () => move(at, 0, px([120, Y]), centre(dashed.value), 450));
  press(at, 5500);
  at(5600, () => { reply.value = true; });
  at(6300, () => { toolbar.value = false; selected.value = false; });
  at(6500, () => move(at, 0, centre(dashed.value), out, 700));
  at(8100, () => { fading.value = true; });
  return 8500;
}, () => { resting.value = true; added.value = true; text.value = d.response; reply.value = true; });
</script>

<template>
  <div ref="root" class="release-demo demo-sequence" aria-hidden="true">
    <div class="demo-sequence-stage" :class="{ 'is-fading': fading }">
      <svg ref="svg" viewBox="0 0 240 104">
        <defs>
          <marker :id="`${uid}-head`" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0L8 4L0 8Z" class="demo-sequence-head" />
          </marker>
        </defs>
        <path class="demo-sequence-life" :d="`M${CLIENT} 26V102M${SERVER} 26V102`" />
        <rect class="demo-sequence-box" x="20" y="4" width="70" height="22" rx="5" />
        <text class="demo-sequence-name" x="55" y="19">{{ d.client }}</text>
        <rect class="demo-sequence-box" x="150" y="4" width="70" height="22" rx="5" />
        <text class="demo-sequence-name" x="185" y="19">{{ d.server }}</text>
        <text class="demo-sequence-text" x="120" y="44">{{ d.request }}</text>
        <path class="demo-sequence-message" :d="`M${CLIENT} 50H${SERVER}`" :marker-end="`url(#${uid}-head)`" />
        <path class="demo-sequence-halo" :class="{ 'is-shown': selected }" :d="`M${SERVER} ${Y}H${CLIENT}`" />
        <g class="demo-sequence-added" :class="{ 'is-shown': added }">
          <rect v-if="naming" class="demo-sequence-field" x="84" :y="Y - 17" width="72" height="13" rx="3" />
          <text class="demo-sequence-text" x="120" :y="Y - 7">{{ text }}<tspan v-if="naming" class="demo-sequence-type">|</tspan></text>
          <path class="demo-sequence-message" :class="{ 'is-reply': reply }" :d="`M${SERVER} ${Y}H${CLIENT}`" :marker-end="`url(#${uid}-head)`" />
        </g>
        <path class="demo-sequence-drag" :class="{ 'is-shown': dragging }" :d="`M${SERVER} ${dragAt[1]}H${dragAt[0]}`" :marker-end="`url(#${uid}-head)`" />
        <circle class="demo-sequence-port" :class="{ 'is-shown': port || dragging }" :cx="SERVER" cy="31" r="3.6" />
      </svg>
    </div>
    <div class="demo-sequence-toolbar" :class="{ 'is-shown': toolbar }" :style="{ left: `${toolbarAt[0]}px`, top: `${toolbarAt[1]}px` }">
      <span><svg viewBox="0 0 16 16"><path d="M3 13l1-3 7-7 2 2-7 7z" /></svg></span>
      <i />
      <span :class="{ 'is-on': !reply }"><svg viewBox="0 0 16 16"><path d="M2 8h12" /></svg></span>
      <span ref="dashed" :class="{ 'is-on': reply }"><svg viewBox="0 0 16 16"><path d="M2 8h12" stroke-dasharray="3 2.4" /></svg></span>
      <i />
      <span><svg viewBox="0 0 16 16"><path d="M4 5h9l-2-2M12 11H3l2 2" /></svg></span>
      <span><svg viewBox="0 0 16 16"><path d="M8 13V3M4.5 6.5 8 3l3.5 3.5" /></svg></span>
      <span><svg viewBox="0 0 16 16"><path d="M8 3v10M4.5 9.5 8 13l3.5-3.5" /></svg></span>
    </div>
    <CollaborationPointer v-if="!resting" ref="hand" :class="{ 'is-pressed': pressed }" />
  </div>
</template>

<style scoped>
.demo-sequence { position: relative; height: 100%; overflow: hidden; background: color-mix(in srgb, var(--accent) 4%, var(--surface)); }
.demo-sequence-stage { height: 100%; padding: 8px 12px 4px; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-sequence-stage.is-fading { opacity: 0; }
.demo-sequence-stage svg { display: block; width: 100%; height: 100%; overflow: visible; }
.demo-sequence-box { fill: color-mix(in srgb, var(--accent) 12%, var(--surface)); stroke: color-mix(in srgb, var(--accent) 55%, var(--muted)); stroke-width: 1; }
.demo-sequence-name { fill: var(--text); font: 10.5px "DM Sans Variable", system-ui, sans-serif; text-anchor: middle; }
.demo-sequence-life { stroke: color-mix(in srgb, var(--accent) 45%, var(--muted)); stroke-width: 1.4; }
.demo-sequence-text { fill: var(--text); font: 9.5px "DM Sans Variable", system-ui, sans-serif; text-anchor: middle; }
.demo-sequence-type { fill: var(--accent); animation: st-fade-in var(--atlas-motion-pulse) steps(1) infinite alternate; }
.demo-sequence-field { fill: var(--surface); stroke: var(--accent); stroke-width: 1.2; }
.demo-sequence-message { fill: none; stroke: color-mix(in srgb, var(--text) 60%, transparent); stroke-width: 1.1; }
.demo-sequence-message.is-reply { stroke-dasharray: 3 2.4; }
.demo-sequence-head { fill: color-mix(in srgb, var(--text) 62%, transparent); }
/* What comes and goes, as in the editor: the message rises in, the drag's dashed line and the port pop, the halo fades. */
.demo-sequence-added { opacity: 0; transform: translateY(3px); transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), transform var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-sequence-added.is-shown { opacity: 1; transform: none; }
.demo-sequence-drag { fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-dasharray: 4 3; opacity: 0; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
.demo-sequence-drag.is-shown { opacity: 1; }
.demo-sequence-port { fill: var(--accent); stroke: var(--surface); stroke-width: 1.2; opacity: 0; transform: scale(.4); transform-box: fill-box; transform-origin: center; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), transform var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-sequence-port.is-shown { opacity: 1; transform: none; }
.demo-sequence-halo { fill: none; stroke: color-mix(in srgb, var(--accent) 35%, transparent); stroke-width: 7; stroke-linecap: round; opacity: 0; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-sequence-halo.is-shown { opacity: 1; }
/* The message's toolbar lies beside it, under the line, not over the messages around it. */
.demo-sequence-toolbar {
  position: absolute; z-index: 1; display: flex; align-items: center; gap: 1px; padding: 3px; translate: -50% 8px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface); box-shadow: 0 6px 18px rgb(0 0 0 / .14);
  opacity: 0; transform: translateY(-4px); pointer-events: none;
  transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), transform var(--atlas-motion-base) var(--atlas-ease-out);
}
.demo-sequence-toolbar.is-shown { opacity: 1; transform: none; }
.demo-sequence-toolbar span { display: grid; place-items: center; width: 22px; height: 20px; border-radius: 6px; color: var(--text); transition: background-color var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-sequence-toolbar span.is-on { background: color-mix(in srgb, var(--accent) 16%, transparent); }
.demo-sequence-toolbar svg { width: 13px; height: 13px; fill: none; stroke: currentcolor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.demo-sequence-toolbar i { width: 1px; height: 14px; margin: 0 2px; background: var(--line); }
@media (prefers-reduced-motion: reduce) { .demo-sequence-type { animation: none; } }
</style>
