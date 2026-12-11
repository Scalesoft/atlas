<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from "vue";
import "../../../collaborationPresence.css";
import { themedUserColor } from "../../../live/collaboratorColors";
import { createPointerGlide } from "../../../live/pointerGlide";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/components-release";
import { typeText, useDemoLoop, type At } from "./demoClock";

// Editor diagramů (5.4): the Mermaid source on the left, the drawing on the right, one document. A drag from a node's port into free
// space adds a node and its name is typed in place; the editor writes it as one line of the source. Jana types the edge's label
// into that line at the same time and the drawing follows. Then a click selects an arrow, its toolbar slides in and makes it dotted:
// the source changes with it. Under a narrow card only the drawing shows.
const d = t.demos.mermaid;
const uid = useId();
const jana = computed(() => themedUserColor("00000004"));
const root = ref<HTMLElement>();
const svg = ref<SVGSVGElement>();
const hand = ref<{ $el: HTMLElement }>();
const dotted = ref<HTMLElement>();
const resting = ref(false), fading = ref(false), pressed = ref(false);
const hover = ref(false), dragging = ref(false), dragEnd = ref<[number, number]>([172, 64]);
const added = ref(false), naming = ref(false), name = ref(""), written = ref(false);
const label = ref(""), janaCaret = ref(false), selected = ref(false), toolbar = ref(false), toolbarAt = ref<[number, number]>([0, 0]), isDotted = ref(false);
const glide = createPointerGlide(() => root.value!, (element, x, y) => { element.style.transform = `translate3d(${x}px, ${y}px, 0)`; });
onBeforeUnmount(() => glide.stop());

/** The diagram's geometry in the drawing's own units (viewBox 0 0 320 130): B is the decision, D the node the drag adds. */
const B: [number, number] = [136, 64];
const DIAMOND = "M100 64L136 38L172 64L136 90Z";
const PORTS: [number, number][] = [[136, 38], [172, 64], [136, 90], [100, 64]];
const DROP: [number, number] = [262, 104];

/** A point of the drawing in the demo's box (px). */
function px([x, y]: [number, number]): [number, number] {
  const matrix = svg.value!.getScreenCTM()!, box = root.value!.getBoundingClientRect(), point = new DOMPoint(x, y).matrixTransform(matrix);
  return [point.x - box.left, point.y - box.top];
}
function centre(el: HTMLElement | undefined): [number, number] {
  const box = root.value!.getBoundingClientRect(), rect = el!.getBoundingClientRect();
  return [rect.left - box.left + rect.width / 2, rect.top - box.top + rect.height / 2];
}
/** A hand moves the pointer along a slight arc, in samples as they come over the network; `step` follows each sample. */
function move(at: At, from: number, a: [number, number], b: [number, number], ms: number, step?: (k: number) => void) {
  for (let s = 0; s <= ms; s += 40) {
    const k = s / ms, e = k * k * (3 - 2 * k), bow = Math.sin(Math.PI * k) * 8;
    at(from + s, () => { glide.to(hand.value!.$el, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - bow); step?.(e); });
  }
}
const press = (at: At, ms: number) => { at(ms, () => { pressed.value = true; }); at(ms + 220, () => { pressed.value = false; }); };

function reset() {
  hover.value = false; dragging.value = false; added.value = false; naming.value = false; name.value = ""; written.value = false;
  label.value = ""; janaCaret.value = false; selected.value = false; toolbar.value = false; isDotted.value = false;
}

useDemoLoop(root, (at) => {
  const width = root.value!.clientWidth, height = root.value!.clientHeight;
  const out: [number, number] = [width + 30, height + 10];
  at(0, () => { fading.value = true; reset(); glide.to(hand.value!.$el, ...out, true); });
  at(80, () => { fading.value = false; });
  // A drag from the decision's right port into free space adds a node there; its name is typed in place.
  at(300, () => move(at, 0, out, px(B), 800));
  at(1100, () => { hover.value = true; });
  at(1250, () => move(at, 0, px(B), px(PORTS[1]!), 300));
  press(at, 1600);
  at(1650, () => {
    dragging.value = true;
    move(at, 0, px(PORTS[1]!), px(DROP), 950, (k) => { dragEnd.value = [172 + (DROP[0] - 172) * k, 64 + (DROP[1] - 64) * k]; });
  });
  at(2650, () => { dragging.value = false; hover.value = false; added.value = true; naming.value = true; });
  // The hand steps aside, so the name is seen as it is typed.
  at(2700, () => move(at, 0, px(DROP), px([300, 74]), 350));
  typeText(at, 2950, d.rework, (text) => { name.value = text; }, 85);
  at(3700, () => { naming.value = false; written.value = true; });
  // Jana writes the new arrow's label into its line of the source; the drawing takes it as she types.
  at(4200, () => { janaCaret.value = true; });
  typeText(at, 4500, `|${d.no}|`, (text) => { label.value = text; }, 140);
  // A click selects the first arrow: its toolbar slides in and makes it dotted, the source line changes with it.
  at(5400, () => move(at, 0, px([300, 74]), px([84, 66]), 700));
  press(at, 6150);
  at(6250, () => { selected.value = true; const [x, y] = px([84, 64]); toolbarAt.value = [x, y]; toolbar.value = true; janaCaret.value = false; });
  at(6700, () => move(at, 0, px([84, 66]), centre(dotted.value), 450));
  press(at, 7250);
  at(7350, () => { isDotted.value = true; });
  at(8100, () => { toolbar.value = false; selected.value = false; });
  at(8300, () => move(at, 0, centre(dotted.value), out, 700));
  at(9900, () => { fading.value = true; });
  return 10300;
}, () => {
  resting.value = true; added.value = true; name.value = d.rework; written.value = true; label.value = `|${d.no}|`; isDotted.value = true;
});

/** The source as tokens per line, so a change shows where it happens. */
const lines = computed(() => [
  [["kw", "flowchart"], ["", " "], ["kw2", "LR"]],
  [["", "  "], ["id", "A"], ["str", `[${d.request}]`], ["", " "], ["op", isDotted.value ? "-.->" : "-->"], ["", " "], ["id", "B"], ["str", `{${d.approved}}`]],
  [["", "  "], ["id", "B"], ["", " "], ["op", "-->"], ["str", `|${d.yes}|`], ["", " "], ["id", "C"], ["str", `[${d.deploy}]`]],
  ...(written.value ? [[["", "  "], ["id", "B"], ["", " "], ["op", "-->"], ["str", label.value], ["caret", ""], ["", " "], ["id", "D"], ["str", `[${d.rework}]`]]] : []),
] as [string, string][][]);
</script>

<template>
  <div ref="root" class="release-demo demo-mermaid" aria-hidden="true">
    <div class="demo-mermaid-stage" :class="{ 'is-fading': fading }">
      <div class="demo-mermaid-source"><div v-for="(line, row) in lines" :key="row" class="demo-mermaid-line" :class="{ 'is-new': row === 3 }"><span class="demo-mermaid-gutter">{{ row + 1 }}</span><template v-for="([kind, text], index) in line" :key="kind === 'op' ? `${index}${text}` : index"><span v-if="kind === 'caret'" v-show="janaCaret" class="demo-caret" :style="{ '--collaboration-color': jana }"><span class="collaboration-presence__label">{{ d.name }}</span></span><span v-else :class="kind ? `demo-mermaid-${kind}` : undefined" :data-changed="kind === 'op' && row === 1 && isDotted ? '' : undefined">{{ text }}</span></template></div></div>
      <div class="demo-mermaid-preview">
        <svg ref="svg" viewBox="0 0 320 130">
          <defs>
            <marker :id="`${uid}-arrow`" viewBox="0 0 8 8" refX="7.5" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0L8 4L0 8Z" class="demo-mermaid-head" />
            </marker>
          </defs>
          <path class="demo-mermaid-halo" :class="{ 'is-shown': selected }" d="M66 64H100" />
          <path class="demo-mermaid-edge" :class="{ 'is-dotted': isDotted }" d="M66 64H100" :marker-end="`url(#${uid}-arrow)`" />
          <path class="demo-mermaid-edge" d="M172 64C196 64 202 26 226 26" :marker-end="`url(#${uid}-arrow)`" />
          <text class="demo-mermaid-label" x="200" y="45">{{ d.yes }}</text>
          <g class="demo-mermaid-added" :class="{ 'is-shown': added }">
            <path class="demo-mermaid-edge" d="M172 64C196 64 202 102 226 102" :marker-end="`url(#${uid}-arrow)`" />
            <text class="demo-mermaid-label demo-mermaid-late" :class="{ 'is-shown': label.length > 2 }" x="200" y="91">{{ d.no }}</text>
          </g>
          <path class="demo-mermaid-drag" :class="{ 'is-shown': dragging }" :d="`M172 64L${dragEnd[0]} ${dragEnd[1]}`" />
          <rect class="demo-mermaid-node" x="4" y="50" width="62" height="28" rx="6" />
          <text class="demo-mermaid-text" x="35" y="68">{{ d.request }}</text>
          <path class="demo-mermaid-node" :class="{ 'is-target': hover }" :d="DIAMOND" />
          <text class="demo-mermaid-text" x="136" y="68">{{ d.approved }}</text>
          <rect class="demo-mermaid-node" x="226" y="12" width="78" height="28" rx="6" />
          <text class="demo-mermaid-text" x="265" y="30">{{ d.deploy }}</text>
          <g class="demo-mermaid-added" :class="{ 'is-shown': added }">
            <rect class="demo-mermaid-node" :class="{ 'is-naming': naming }" x="226" y="88" width="78" height="28" rx="6" />
            <text class="demo-mermaid-text" x="265" y="106">{{ name }}<tspan v-if="naming" class="demo-mermaid-type">|</tspan></text>
          </g>
          <circle v-for="([x, y], index) in PORTS" :key="index" class="demo-mermaid-port" :class="{ 'is-shown': hover || (dragging && index === 1) }" :cx="x" :cy="y" r="3.6" />
        </svg>
      </div>
    </div>
    <div class="demo-mermaid-toolbar" :class="{ 'is-shown': toolbar }" :style="{ left: `${toolbarAt[0]}px`, top: `${toolbarAt[1]}px` }">
      <span><svg viewBox="0 0 16 16"><path d="M3 13l1-3 7-7 2 2-7 7z" /></svg></span>
      <i />
      <span class="is-on"><svg viewBox="0 0 16 16"><path d="M2 8h11M10 5l3 3-3 3" /></svg></span>
      <span><svg viewBox="0 0 16 16"><path d="M4 5h9l-2-2M12 11H3l2 2" /></svg></span>
      <i />
      <span :class="{ 'is-on': !isDotted }"><svg viewBox="0 0 16 16"><path d="M2 8h12" /></svg></span>
      <span ref="dotted" :class="{ 'is-on': isDotted }"><svg viewBox="0 0 16 16"><path d="M2 8h12" stroke-dasharray="2 2.4" /></svg></span>
      <i />
      <span><svg viewBox="0 0 16 16"><path d="M3 4h10M6 4V3h4v1M4.5 4l.7 9h5.6l.7-9" /></svg></span>
    </div>
    <CollaborationPointer v-if="!resting" ref="hand" :class="{ 'is-pressed': pressed }" />
  </div>
</template>

<style scoped>
.demo-mermaid { --kw: #7058de; --kw2: #159daa; --str: #c2410c; container-type: inline-size; position: relative; height: 100%; overflow: hidden; }
:global(html[data-mode="dark"] .demo-mermaid) { --kw: #bd9cff; --kw2: #63dfd3; --str: #fdba74; }
.demo-mermaid-stage { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); height: 100%; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-mermaid-stage.is-fading { opacity: 0; }
/* The source as the editor shows it: line numbers, Mermaid's highlighting, a co-editor's caret. */
.demo-mermaid-source {
  margin: 0; padding: 12px 10px 0 0; overflow: hidden; border-right: 1px solid var(--line); background: color-mix(in srgb, var(--text) 4%, var(--surface));
  font: 10px/1.8 ui-monospace, "Cascadia Code", Consolas, monospace; font-variant-ligatures: none; white-space: pre;
}
.demo-mermaid-line { display: block; border-radius: 3px; }
.demo-mermaid-line.is-new { animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out), st-highlight var(--atlas-motion-glow) var(--atlas-ease-out); }
.demo-mermaid-gutter { display: inline-block; width: 22px; margin-right: 8px; color: color-mix(in srgb, var(--muted) 70%, transparent); text-align: right; }
.demo-mermaid-kw { color: var(--kw); font-weight: 600; }
.demo-mermaid-kw2 { color: var(--kw2); }
.demo-mermaid-id { color: var(--text); font-weight: 600; }
.demo-mermaid-str { color: var(--str); }
.demo-mermaid-op { color: color-mix(in srgb, var(--text) 62%, transparent); }
[data-changed] { border-radius: 3px; animation: st-highlight var(--atlas-motion-glow) var(--atlas-ease-out); }
.demo-caret { position: relative; display: inline-block; width: 2px; height: 1.3em; margin: 0 1px; vertical-align: -.3em; background: var(--collaboration-color); animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
.demo-caret .collaboration-presence__label { top: calc(100% + 2px); font: 600 9.5px/1.4 "DM Sans Variable", system-ui, sans-serif; }
/* The drawing, in the diagram's look: rounded nodes, thin edges, labels on the background. */
.demo-mermaid-preview { min-width: 0; padding: 4px 8px; background: color-mix(in srgb, var(--accent) 4%, var(--surface)); }
.demo-mermaid-preview svg { display: block; width: 100%; height: 100%; overflow: visible; }
.demo-mermaid-node { fill: color-mix(in srgb, var(--accent) 12%, var(--surface)); stroke: color-mix(in srgb, var(--accent) 55%, var(--muted)); stroke-width: 1; transition: stroke var(--atlas-motion-base) var(--atlas-ease-out), stroke-width var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-mermaid-node.is-target, .demo-mermaid-node.is-naming { stroke: var(--accent); stroke-width: 1.8; }
.demo-mermaid-text { fill: var(--text); font: 10.5px "DM Sans Variable", system-ui, sans-serif; text-anchor: middle; }
.demo-mermaid-type { fill: var(--accent); animation: st-fade-in var(--atlas-motion-pulse) steps(1) infinite alternate; }
.demo-mermaid-edge { fill: none; stroke: color-mix(in srgb, var(--text) 55%, transparent); stroke-width: 1.1; }
.demo-mermaid-edge.is-dotted { stroke-dasharray: 2 2.6; }
.demo-mermaid-head { fill: color-mix(in srgb, var(--text) 62%, transparent); }
.demo-mermaid-label { font: 9.5px "DM Sans Variable", system-ui, sans-serif; fill: var(--muted); text-anchor: middle; paint-order: stroke; stroke: color-mix(in srgb, var(--accent) 4%, var(--surface)); stroke-width: 4px; }
.demo-mermaid-late { opacity: 0; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-mermaid-late.is-shown { opacity: 1; }
/* What comes and goes: the added node and edge rise in, the drag's dashed line and the ports pop from smaller, the arrow's halo fades. */
.demo-mermaid-added { opacity: 0; transform: scale(.9); transform-box: fill-box; transform-origin: center; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), transform var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-mermaid-added.is-shown { opacity: 1; transform: none; }
.demo-mermaid-drag { fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-dasharray: 4 3; opacity: 0; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
.demo-mermaid-drag.is-shown { opacity: 1; }
.demo-mermaid-port { fill: var(--surface); stroke: var(--accent); stroke-width: 1.4; opacity: 0; transform: scale(.4); transform-box: fill-box; transform-origin: center; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), transform var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-mermaid-port.is-shown { opacity: 1; transform: none; }
.demo-mermaid-halo { fill: none; stroke: color-mix(in srgb, var(--accent) 35%, transparent); stroke-width: 7; stroke-linecap: round; opacity: 0; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-mermaid-halo.is-shown { opacity: 1; }
/* The arrow's toolbar: above the arrow, it slides in a little and settles; it leaves with a fade. */
.demo-mermaid-toolbar {
  position: absolute; z-index: 1; display: flex; align-items: center; gap: 1px; padding: 3px; translate: -30% calc(-100% - 12px);
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface); box-shadow: 0 6px 18px rgb(0 0 0 / .14);
  opacity: 0; transform: translateY(4px); pointer-events: none;
  transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), transform var(--atlas-motion-base) var(--atlas-ease-out);
}
.demo-mermaid-toolbar.is-shown { opacity: 1; transform: none; }
.demo-mermaid-toolbar span { display: grid; place-items: center; width: 22px; height: 20px; border-radius: 6px; color: var(--text); transition: background-color var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-mermaid-toolbar span.is-on { background: color-mix(in srgb, var(--accent) 16%, transparent); }
.demo-mermaid-toolbar svg { width: 13px; height: 13px; fill: none; stroke: currentcolor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.demo-mermaid-toolbar i { width: 1px; height: 14px; margin: 0 2px; background: var(--line); }
/* A narrow card (a phone, the promo page's small card) shows the drawing alone. */
@container (max-width: 520px) {
  .demo-mermaid-stage { grid-template-columns: minmax(0, 1fr); }
  .demo-mermaid-source { display: none; }
}
@media (prefers-reduced-motion: reduce) { .demo-mermaid-type { animation: none; } }
</style>
