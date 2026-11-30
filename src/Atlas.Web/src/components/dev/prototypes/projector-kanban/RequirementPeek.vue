<script setup lang="ts">
import { computed } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../../../AtlasIcon.vue";
import { directionIcons, stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import { byKey, dependentsOf } from "../projector53/data";
import type { KanbanRequirement } from "./data";

/**
 * Prototype 5.3: what a Kanban card holds, at a glance (hover or keyboard focus of its title, `ui/tooltip`). The heading's own texts
 * the compact card leaves out: its notes, the whole party, the deadline with the days left, who blocks and why, what it depends on and
 * what waits for it, each with its state. Read only; a click on the title opens the same in the page dock.
 */
const props = defineProps<{ item: KanbanRequirement; items: readonly KanbanRequirement[]; today: string }>();

const capital = (text: string) => text.replace(/^./, letter => letter.toLocaleUpperCase("cs"));
const date = (iso: string) => historyStampText({ date: iso });
const days = computed(() => props.item.deadline ? Math.round((Date.parse(props.item.deadline) - Date.parse(props.today)) / 86_400_000) : 0);
const when = computed(() => {
  if (!props.item.deadline || props.item.state === "done") return "";
  const count = Math.abs(days.value), word = count === 1 ? "den" : count >= 2 && count <= 4 ? "dny" : "dní";
  return days.value < 0 ? `${count} ${word} po termínu` : days.value === 0 ? "dnes" : `za ${count} ${word}`;
});
const party = computed(() => ({ internal: "Interně", inbound: "Dodává", outbound: "Pro" })[props.item.direction]);
const requires = computed(() => { const keyed = byKey(props.items); return props.item.requires.flatMap(key => keyed.get(key) ?? []) as KanbanRequirement[]; });
const dependents = computed(() => dependentsOf(props.items, props.item.key) as KanbanRequirement[]);
</script>

<template>
  <div class="kb-peek atlas-requirement-summary-view" :style="{ '--tone': `var(--rq-tone-${item.state})` }">
    <div class="kb-peek-glow" :data-tone="item.state" aria-hidden="true" />
    <div class="kb-peek-body atlas-stagger">
      <header class="kb-peek-head">
        <span class="kb-peek-state" :data-tone="item.state"><AtlasIcon :name="stateIcons[item.state]" :size="13" />{{ capital(requirementStateLabel(item.state)) }}</span>
        <span v-if="item.stateLabel" class="kb-peek-word"><AtlasIcon name="pencil" :size="11" />{{ item.stateLabel }}</span>
        <span class="kb-peek-section"><AtlasIcon name="file-text" :size="12" />{{ item.section }}</span>
      </header>
      <p class="kb-peek-title">{{ item.title }}</p>
      <div v-if="item.notes?.length" class="kb-peek-notes">
        <p v-for="(note, index) in item.notes" :key="index">{{ note }}</p>
      </div>
      <p v-else class="kb-peek-notes is-empty">Bez poznámek.</p>
      <dl class="kb-peek-facts">
        <div v-if="item.party">
          <dt><AtlasIcon :name="item.direction === 'internal' ? 'users' : directionIcons[item.direction]" :size="12" />{{ party }}</dt>
          <dd>{{ item.party }}</dd>
        </div>
        <div v-if="item.deadline">
          <dt><AtlasIcon name="calendar" :size="12" />Termín</dt>
          <dd>{{ date(item.deadline) }}<span v-if="when" class="kb-peek-when" :data-late="days < 0 || undefined">{{ when }}</span></dd>
        </div>
        <div v-if="item.state === 'blocked' && item.blocker">
          <dt data-tone="blocked"><AtlasIcon name="octagon-x" :size="12" />Blokuje</dt>
          <dd><strong>{{ item.blocker.who || 'nezadáno' }}</strong><span v-if="item.blocker.since" class="kb-peek-when">od {{ date(item.blocker.since) }}</span>
            <span v-if="item.blocker.reason" class="kb-peek-reason">{{ item.blocker.reason }}</span></dd>
        </div>
        <div v-if="requires.length">
          <dt><AtlasIcon name="link" :size="12" />Závisí na</dt>
          <dd><ul class="kb-peek-links">
            <li v-for="other in requires" :key="other.key" :data-tone="other.state"><AtlasIcon :name="stateIcons[other.state]" :size="12" />{{ other.title }}</li>
          </ul></dd>
        </div>
        <div v-if="dependents.length">
          <dt><AtlasIcon name="arrow-right" :size="12" />Čekají na něj</dt>
          <dd><ul class="kb-peek-links">
            <li v-for="other in dependents" :key="other.key" :data-tone="other.state"><AtlasIcon :name="stateIcons[other.state]" :size="12" />{{ other.title }}</li>
          </ul></dd>
        </div>
      </dl>
      <p class="kb-peek-hint"><kbd>Enter</kbd> otevře v panelu stránky · <kbd>Alt</kbd>+<kbd>←</kbd><kbd>→</kbd> přesune</p>
    </div>
  </div>
</template>

<!-- Not scoped: the tooltip's content lives in a portal under <body>. Motion only by the tokens and keyframes of motion.css. -->
<style>
.kb-peek-root {
  padding: 0 !important; border-radius: 16px; background: transparent !important; color: var(--text) !important; font-size: 13px !important;
  text-align: left; text-wrap: pretty;
}
/* The card has no arrow: it sits beside the title like a sheet. */
.kb-peek-root > :not(.kb-peek) { display: none; }
.kb-peek-root[data-state$="open"] { animation: atlas-menu-in var(--atlas-motion-surface) var(--atlas-ease-out) both; }
.kb-peek-root[data-state$="open"][data-side="top"] { animation-name: atlas-menu-in-top; }
.kb-peek-root[data-state$="open"][data-side="left"] { animation-name: atlas-menu-in-left; }
.kb-peek-root[data-state$="open"][data-side="right"] { animation-name: atlas-menu-in-right; }
.kb-peek-root[data-state="closed"] { animation: atlas-menu-out var(--atlas-motion-menu) var(--atlas-ease-out) both; }
.kb-peek {
  position: relative; width: min(23rem, calc(100vw - 32px)); overflow: hidden; border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--tone) 30%, var(--line)); background: var(--surface, var(--bg));
  box-shadow: 0 1px 2px rgb(0 0 0 / .06), 0 18px 48px -12px rgb(0 0 0 / .28), 0 0 0 1px rgb(255 255 255 / .04) inset;
}
/* The state's colour as light from above: a soft wash and a bright edge. */
.kb-peek-glow { position: absolute; inset: 0 0 auto; height: 7rem; pointer-events: none;
  background: radial-gradient(120% 100% at 0% 0%, color-mix(in srgb, var(--tone) 26%, transparent), transparent 70%); }
.kb-peek-glow::before { content: ""; position: absolute; inset: 0 0 auto; height: 3px;
  background: linear-gradient(90deg, var(--tone), color-mix(in srgb, var(--tone) 20%, transparent)); }
.kb-peek-body { position: relative; display: grid; gap: 10px; padding: 14px 16px 12px; }
.kb-peek-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.kb-peek-state, .kb-peek-word { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px 2px 7px; border-radius: 999px; font-size: 11.5px; font-weight: 650; line-height: 18px; }
.kb-peek-state { color: color-mix(in srgb, var(--tone) 80%, var(--text)); background: color-mix(in srgb, var(--tone) 15%, transparent); }
.kb-peek-word { color: var(--text-dim, var(--muted)); border: 1px dashed color-mix(in srgb, var(--tone) 45%, var(--line)); }
.kb-peek-section { display: inline-flex; align-items: center; gap: 5px; min-width: 0; margin-left: auto; overflow: hidden; color: var(--text-dim, var(--muted)); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.kb-peek-title { margin: 0; font-size: 1.0625rem; font-weight: 700; line-height: 1.3; letter-spacing: -.005em; color: var(--text); }
.kb-peek-notes { display: grid; gap: 4px; margin: 0; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--text) 4%, transparent); color: var(--text); line-height: 1.5; }
.kb-peek-notes p { margin: 0; }
.kb-peek-notes.is-empty { color: var(--text-dimmer, var(--muted)); font-style: italic; }
.kb-peek-facts { display: grid; gap: 7px; margin: 0; }
.kb-peek-facts > div { display: grid; grid-template-columns: 7.25rem minmax(0, 1fr); gap: 8px; align-items: baseline; }
.kb-peek-facts dt { display: inline-flex; align-items: center; gap: 6px; color: var(--text-dim, var(--muted)); font-size: 12px; }
.kb-peek-facts dt[data-tone] { color: var(--tone); font-weight: 600; }
.kb-peek-facts dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; margin: 0; color: var(--text); font-weight: 550; }
.kb-peek-when { color: var(--text-dim, var(--muted)); font-size: 12px; font-weight: 500; }
.kb-peek-when[data-late] { color: var(--rq-tone-blocked); font-weight: 650; }
.kb-peek-reason { flex-basis: 100%; color: var(--text-dim, var(--muted)); font-weight: 450; line-height: 1.45; }
.kb-peek-links { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
.kb-peek-links li { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 500; }
.kb-peek-links li > svg { flex: none; color: var(--tone); }
.kb-peek-links li[data-tone="in_progress"] > svg { color: var(--accent-ink, var(--accent)); }
.kb-peek-hint { margin: 2px -16px -12px; padding: 7px 16px; border-top: 1px solid var(--line); color: var(--text-dimmer, var(--muted)); font-size: 11.5px; }
.kb-peek-hint kbd { padding: 0 5px; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; font: inherit; font-size: 10.5px; font-weight: 600; color: var(--text-dim, var(--muted)); }
</style>
