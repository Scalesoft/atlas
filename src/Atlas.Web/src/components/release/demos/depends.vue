<script setup lang="ts">
import { computed, ref } from "vue";
import { themedUserColor } from "../../../live/collaboratorColors";
import StatusBadge from "../../settings/StatusBadge.vue";
import t from "../../../i18n/components-release";
import { useDemoLoop } from "./demoClock";

// Závislosti a blokace (5.3, prototype): a requirement says what it depends on, and the one it depends on shows what it blocks, both
// ways at once. The upstream one is blocked with who it waits for; once it is done, the dependency ticks off and the downstream one
// starts.
const d = t.demos.depends;
type State = keyof typeof d.states;
const tones = { planned: "neutral", progress: "info", blocked: "warning", done: "success" } as const;
const badge = (state: State) => ({ tone: tones[state], label: d.states[state] });
const supplier = computed(() => themedUserColor("00000009"));
const root = ref<HTMLElement>();
const upstream = ref<State>("progress"), downstream = ref<State>("planned"), linked = ref(false), back = ref(false), waiting = ref(false), freed = ref(false);

useDemoLoop(root, (at) => {
  at(0, () => { upstream.value = "progress"; downstream.value = "planned"; linked.value = false; back.value = false; waiting.value = false; freed.value = false; });
  at(700, () => { linked.value = true; });
  at(1700, () => { back.value = true; });
  at(2800, () => { upstream.value = "blocked"; waiting.value = true; });
  at(5000, () => { waiting.value = false; upstream.value = "done"; });
  at(5500, () => { freed.value = true; downstream.value = "progress"; });
  return 8400;
}, () => { linked.value = true; back.value = true; upstream.value = "done"; downstream.value = "progress"; freed.value = true; });
</script>

<template>
  <div ref="root" class="release-demo demo-depends" aria-hidden="true">
    <svg class="demo-depends-link" :class="{ 'is-on': linked, 'is-freed': freed }" viewBox="0 0 20 100" preserveAspectRatio="none">
      <path pathLength="1" d="M17 91C4 91 4 91 4 70V30C4 9 4 9 15 9" />
    </svg>
    <div class="demo-depends-req">
      <span class="demo-depends-chip"><StatusBadge :key="upstream" v-bind="badge(upstream)" size="sm" /></span>
      <b>{{ d.upstream }}</b>
    </div>
    <p class="demo-depends-line" :class="{ 'is-shown': back }"><span>{{ d.blocks }}:</span><u>{{ d.downstream }}</u></p>
    <p class="demo-depends-line" :class="{ 'is-shown': waiting }">
      <span>{{ d.waitingFor }}</span><i :style="{ background: supplier }">{{ d.who.slice(0, 1) }}</i><u>{{ d.who }}</u>
    </p>
    <div class="demo-depends-req" :class="{ 'is-freed': freed }">
      <span class="demo-depends-chip"><StatusBadge :key="downstream" v-bind="badge(downstream)" size="sm" /></span>
      <b>{{ d.downstream }}</b>
    </div>
    <p class="demo-depends-line" :class="{ 'is-shown': linked, 'is-done': freed }"><span>{{ d.dependsOn }}:</span><u>{{ d.upstream }}</u><em>✓</em></p>
  </div>
</template>

<style scoped>
.demo-depends { position: relative; display: grid; grid-template-rows: 26px 20px 20px 26px 20px; align-content: center; gap: 2px; height: 100%; padding: 8px 14px 8px 30px; overflow: hidden; font-size: 12px; }
.demo-depends-link { position: absolute; top: 18px; bottom: 26px; left: 10px; width: 20px; height: calc(100% - 44px); overflow: visible; }
.demo-depends-link path {
  fill: none; stroke: var(--muted); stroke-width: 1.5; stroke-linecap: round; vector-effect: non-scaling-stroke; stroke-dasharray: 1; stroke-dashoffset: 1;
  transition: stroke-dashoffset var(--atlas-brand-ink) var(--atlas-ease-out), stroke var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-depends-link.is-on path { stroke-dashoffset: 0; }
.demo-depends-link.is-freed path { stroke: var(--success); }
.demo-depends-req { display: flex; align-items: center; gap: 8px; min-width: 0; border-radius: 8px; transition: background-color var(--atlas-motion-slow) var(--atlas-ease-out); }
.demo-depends-req.is-freed { background: color-mix(in srgb, var(--success) 9%, transparent); }
.demo-depends-req b { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.demo-depends-chip { display: inline-flex; flex: none; }
.demo-depends-chip :deep(.status-badge) { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
/* The drawn label and the linked name, as the dependency lines of a requirement read; the room of every line is reserved. */
.demo-depends-line {
  display: flex; align-items: center; gap: 5px; min-width: 0; margin: 0 0 0 8px; color: var(--muted); font-size: 11.5px; white-space: nowrap;
  opacity: 0; translate: 0 var(--atlas-rise, 8px); transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-depends-line.is-shown { opacity: 1; translate: none; }
.demo-depends-line > span { font-weight: 600; }
.demo-depends-line u { overflow: hidden; color: var(--accent); text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent); text-overflow: ellipsis; }
.demo-depends-line i { display: grid; flex: none; place-items: center; width: 16px; height: 16px; border-radius: 50%; color: #fff; font: normal 700 9px/1 inherit; }
.demo-depends-line em { color: var(--success); font-style: normal; font-weight: 700; opacity: 0; scale: .6; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), scale var(--atlas-motion-pop) var(--atlas-ease-out); }
.demo-depends-line.is-done em { opacity: 1; scale: 1; }
</style>
