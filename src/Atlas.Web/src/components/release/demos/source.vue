<script setup lang="ts">
import { ref } from "vue";
import t from "../../../i18n/components-release";
import { typeText, useDemoLoop } from "./demoClock";

// Zdroj stránky napovídá (5.4): in the page source, ``` offers Atlas's components; the arrow keys walk down to Diagram and Enter
// inserts its skeleton, which rises in line by line. Then the switch goes to Dokument and the same text stands as the drawn diagram.
const d = t.demos.source;
const FENCE = "```";
const root = ref<HTMLElement>();
const view = ref<"source" | "document">("source"), fading = ref(false);
const typed = ref(""), menu = ref(false), active = ref(0), inserted = ref(false);

useDemoLoop(root, (at) => {
  at(0, () => { fading.value = true; view.value = "source"; typed.value = ""; menu.value = false; active.value = 0; inserted.value = false; });
  at(80, () => { fading.value = false; });
  typeText(at, 700, FENCE, (text) => { typed.value = text; }, 160);
  at(1300, () => { menu.value = true; });
  at(2000, () => { active.value = 1; });
  at(2500, () => { active.value = 2; });
  at(3200, () => { menu.value = false; inserted.value = true; });
  at(5000, () => { view.value = "document"; });
  at(8200, () => { fading.value = true; });
  return 8600;
}, () => { view.value = "document"; inserted.value = true; });
</script>

<template>
  <div ref="root" class="release-demo demo-source" aria-hidden="true">
    <div class="demo-source-stage" :class="{ 'is-fading': fading }">
      <div class="demo-source-switch" :data-view="view"><span>{{ d.document }}</span><span>{{ d.source }}</span></div>
      <div class="demo-source-views">
        <div class="demo-source-code" :class="{ 'is-shown': view === 'source' }">
          <div class="demo-source-line demo-source-heading"># {{ d.title }}</div>
          <div class="demo-source-line">{{ d.text }}</div>
          <div class="demo-source-line">
            <span class="demo-source-fence">{{ inserted ? FENCE : typed }}</span><span v-if="inserted" class="demo-source-done"><span class="demo-source-lang">mermaid</span> <span class="demo-source-attr">caption=</span><span class="demo-source-str">"{{ d.caption }}"</span></span><span v-if="!inserted" class="demo-source-caret" />
            <ul class="demo-source-menu" :class="{ 'is-shown': menu }" :style="{ '--active': active }">
              <li v-for="(item, index) in d.items" :key="item" :class="{ 'is-active': index === active }"><i :data-kind="index" />{{ item }}</li>
            </ul>
          </div>
          <div v-if="inserted" class="atlas-stagger">
            <div class="demo-source-line"><span class="demo-source-lang">flowchart</span> LR</div>
            <div class="demo-source-line">  A[{{ d.nodes[0] }}] --&gt; B[{{ d.nodes[1] }}]</div>
            <div class="demo-source-line"><span class="demo-source-fence">{{ FENCE }}</span></div>
          </div>
        </div>
        <div class="demo-source-document" :class="{ 'is-shown': view === 'document' }">
          <p class="demo-source-title">{{ d.title }}</p>
          <p class="demo-source-text">{{ d.text }}</p>
          <figure class="demo-source-figure">
            <svg viewBox="0 0 150 30">
              <rect x="2" y="4" width="52" height="22" rx="5" /><text x="28" y="19">{{ d.nodes[0] }}</text>
              <path d="M54 15H92" /><path class="demo-source-head" d="M90 11.5L96 15L90 18.5Z" />
              <rect x="96" y="4" width="52" height="22" rx="5" /><text x="122" y="19">{{ d.nodes[1] }}</text>
            </svg>
            <figcaption>{{ d.caption }}</figcaption>
          </figure>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.demo-source { --heading: #7058de; --fence: #159daa; --str: #c2410c; position: relative; height: 100%; overflow: hidden; }
:global(html[data-mode="dark"] .demo-source) { --heading: #bd9cff; --fence: #63dfd3; --str: #fdba74; }
.demo-source-stage { display: flex; flex-direction: column; height: 100%; padding: 8px 12px 6px; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-source-stage.is-fading { opacity: 0; }
/* The Dokument | Zdroj switch of the page: its indicator slides, the views only cross-fade. */
.demo-source-switch { position: relative; display: inline-grid; grid-template-columns: 1fr 1fr; align-self: flex-start; padding: 2px; border: 1px solid var(--line); border-radius: 8px; font-size: 10.5px; font-weight: 600; }
.demo-source-switch::before {
  content: ""; position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc(50% - 2px); border-radius: 6px; background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  translate: 100% 0; transition: translate var(--atlas-motion-slow) var(--atlas-ease-inout);
}
.demo-source-switch[data-view="document"]::before { translate: 0 0; }
.demo-source-switch span { position: relative; padding: 1px 10px; color: var(--muted); text-align: center; transition: color var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-source-switch[data-view="document"] span:first-child, .demo-source-switch[data-view="source"] span:last-child { color: var(--text); }
.demo-source-views { position: relative; flex: 1; margin-top: 6px; }
.demo-source-code, .demo-source-document { position: absolute; inset: 0; opacity: 0; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-source-code.is-shown, .demo-source-document.is-shown { opacity: 1; }
.demo-source-code { font: 10.5px/16px ui-monospace, "Cascadia Code", Consolas, monospace; font-variant-ligatures: none; white-space: pre; }
.demo-source-line { position: relative; }
.demo-source-heading { color: var(--heading); font-weight: 700; }
.demo-source-fence, .demo-source-lang { color: var(--fence); }
.demo-source-attr { color: var(--muted); }
.demo-source-str { color: var(--str); }
.demo-source-done { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out), st-highlight var(--atlas-motion-glow) var(--atlas-ease-out); border-radius: 3px; }
.demo-source-caret { display: inline-block; width: 1.5px; height: 1.2em; margin-left: 1px; vertical-align: -.25em; background: var(--accent); animation: st-fade-in var(--atlas-motion-pulse) steps(1) infinite alternate; }
/* The completion list under the caret: the active row's background slides from item to item. */
.demo-source-menu {
  position: absolute; z-index: 1; top: calc(100% + 2px); left: 12px; width: 120px; margin: 0; padding: 3px; list-style: none;
  border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: 0 6px 18px rgb(0 0 0 / .14);
  font: 10.5px/13px "DM Sans Variable", system-ui, sans-serif; opacity: 0; transform: translateY(-3px); transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), transform var(--atlas-motion-base) var(--atlas-ease-out);
}
.demo-source-menu.is-shown { opacity: 1; transform: none; }
.demo-source-menu::before {
  content: ""; position: absolute; top: 3px; left: 3px; right: 3px; height: 15px; border-radius: 5px; background: color-mix(in srgb, var(--accent) 15%, transparent);
  translate: 0 calc(var(--active) * 15px); transition: translate var(--atlas-motion-base) var(--atlas-ease-out);
}
.demo-source-menu li { position: relative; display: flex; align-items: center; gap: 6px; height: 15px; padding: 0 5px; color: var(--muted); transition: color var(--atlas-motion-base) var(--atlas-ease-out); }
.demo-source-menu li.is-active { color: var(--text); }
.demo-source-menu i { width: 9px; height: 9px; border: 1.3px solid currentcolor; border-radius: 2px; }
.demo-source-menu i[data-kind="1"] { border-width: 0 0 1.3px 1.3px; border-radius: 0; }
.demo-source-menu i[data-kind="2"] { border-radius: 50% 2px; }
.demo-source-menu i[data-kind="3"] { border-radius: 50%; }
/* The same text as the document shows it: the diagram drawn under the paragraph, with its caption. */
.demo-source-document { padding-top: 2px; }
.demo-source-title { margin: 0; font-size: 13px; font-weight: 700; }
.demo-source-text { margin: 2px 0 6px; color: var(--muted); font-size: 11.5px; }
.demo-source-figure { margin: 0; }
.demo-source-figure svg { display: block; width: 150px; height: 30px; overflow: visible; }
.demo-source-figure rect { fill: color-mix(in srgb, var(--accent) 12%, var(--surface)); stroke: color-mix(in srgb, var(--accent) 55%, var(--muted)); }
.demo-source-figure text { fill: var(--text); font: 9.5px "DM Sans Variable", system-ui, sans-serif; text-anchor: middle; }
.demo-source-figure path { fill: none; stroke: color-mix(in srgb, var(--text) 55%, transparent); }
.demo-source-figure .demo-source-head { fill: color-mix(in srgb, var(--text) 62%, transparent); stroke: none; }
.demo-source-figure figcaption { margin-top: 3px; color: var(--muted); font-size: 10px; font-style: italic; }
.demo-source-document.is-shown .demo-source-figure { animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out) backwards; animation-delay: var(--atlas-motion-fast); }
@media (prefers-reduced-motion: reduce) { .demo-source-caret { animation: none; } }
</style>
