<script setup lang="ts">
import { computed } from "vue";
import AtlasIcon from "../../components/AtlasIcon.vue";
import { formatDay } from "../../formatDate";
import t from "../../i18n/projector";
import { directionIcons, stateIcons } from "../requirementLook";
import { requirementName, type PageRequirement } from "../requirementModel";
import { capital, partyLabel, partyName, requirementStateLabel } from "../requirementSummary";

/**
 * A requirement at a glance, read only (docs/ux-concepts.md „Náhled položky“): its state and own word, section, title, the notes under
 * its heading, the party, the deadline with the days left, who blocks and why, what it depends on and what waits for it (each with its
 * state). The Kanban card's hover or focus shows it (`peek`, in `ui/tooltip`), the page's dock shows it when the card is opened; what is
 * changed is changed in the heading on the page.
 */
const props = defineProps<{
  item: PageRequirement; today: string; section: string; blocker: { who: string; reason: string };
  awaited: readonly PageRequirement[]; waitedBy: readonly PageRequirement[]; notes: readonly string[];
  /** In the tooltip: with the keys under it. */
  peek?: boolean;
}>();
const days = computed(() => props.item.attrs.date ? Math.round((Date.parse(props.item.attrs.date) - Date.parse(props.today)) / 86_400_000) : 0);
const when = computed(() => {
  if (!props.item.attrs.date || props.item.attrs.state === "done") return "";
  const count = t.counts.days(Math.abs(days.value));
  return days.value < 0 ? t.kanban.lateDays(count) : days.value === 0 ? t.kanban.today : t.kanban.inDays(count);
});
</script>

<template>
  <div class="kb-peek atlas-requirement-summary-view" :data-tone="item.attrs.state" :data-peek="peek || undefined" data-requirement-preview>
    <div class="kb-peek-glow" aria-hidden="true" />
    <div class="kb-peek-body atlas-stagger">
      <header class="kb-peek-head">
        <span class="kb-peek-state"><AtlasIcon :name="stateIcons[item.attrs.state]" :size="13" />{{ capital(requirementStateLabel(item.attrs.state)) }}</span>
        <span v-if="item.attrs.stateLabel" class="kb-peek-word"><AtlasIcon name="pencil" :size="11" />{{ item.attrs.stateLabel }}</span>
        <span v-if="section" class="kb-peek-section" :title="section"><AtlasIcon name="file-text" :size="12" />{{ section }}</span>
      </header>
      <p class="kb-peek-title">{{ requirementName(item) }}</p>
      <div v-if="notes.length" class="kb-peek-notes"><p v-for="(note, index) in notes" :key="index">{{ note }}</p></div>
      <p v-else class="kb-peek-notes is-empty">{{ t.kanban.noNotes }}</p>
      <dl class="kb-peek-facts">
        <div v-if="item.attrs.party.trim()">
          <dt><AtlasIcon :name="item.attrs.direction === 'internal' ? 'users' : directionIcons[item.attrs.direction]" :size="12" />{{ partyLabel(item.attrs.direction, item.attrs.state) }}</dt>
          <dd>{{ partyName(item.attrs.party.trim()) }}</dd>
        </div>
        <div v-if="item.attrs.date">
          <dt><AtlasIcon name="calendar" :size="12" />{{ t.kanban.deadline }}</dt>
          <dd>{{ formatDay(item.attrs.date) }}<span v-if="when" class="kb-peek-when" :data-late="days < 0 || undefined">{{ when }}</span></dd>
        </div>
        <div v-if="item.attrs.state === 'blocked' && (blocker.who || blocker.reason)">
          <dt data-tone="blocked"><AtlasIcon name="octagon-x" :size="12" />{{ capital(requirementStateLabel("blocked")) }}</dt>
          <dd><strong>{{ blocker.who || t.summary.unknownParty }}</strong><span v-if="blocker.reason" class="kb-peek-reason">{{ blocker.reason }}</span></dd>
        </div>
        <div v-if="awaited.length">
          <dt><AtlasIcon name="link" :size="12" />{{ t.kanban.dependsOn }}</dt>
          <dd><ul class="kb-peek-links"><li v-for="other in awaited" :key="other.id" :data-tone="other.attrs.state"><AtlasIcon :name="stateIcons[other.attrs.state]" :size="12" />{{ requirementName(other) }}</li></ul></dd>
        </div>
        <div v-if="waitedBy.length">
          <dt><AtlasIcon name="arrow-right" :size="12" />{{ t.kanban.waitedBy }}</dt>
          <dd><ul class="kb-peek-links"><li v-for="other in waitedBy" :key="other.id" :data-tone="other.attrs.state"><AtlasIcon :name="stateIcons[other.attrs.state]" :size="12" />{{ requirementName(other) }}</li></ul></dd>
        </div>
      </dl>
      <p v-if="peek" class="kb-peek-hint">{{ t.kanban.keys }}</p>
    </div>
  </div>
</template>

<!-- Not scoped: the tooltip's content lives in a portal under <body>. Motion only by the tokens and keyframes of motion.css. -->
<style>
.kb-peek-root {
  padding: 0 !important; border-radius: 16px; background: transparent !important; color: var(--text) !important; font-size: 13px !important; text-align: left; text-wrap: pretty;
}
/* The preview has no arrow: it sits beside the title like a sheet, opening as a menu does from its side. */
.kb-peek-root > :not(.kb-peek) { display: none; }
.kb-peek-root[data-state$="open"] { animation: atlas-menu-in var(--atlas-motion-surface) var(--atlas-ease-out) both; }
.kb-peek-root[data-state$="open"][data-side="top"] { animation-name: atlas-menu-in-top; }
.kb-peek-root[data-state$="open"][data-side="left"] { animation-name: atlas-menu-in-left; }
.kb-peek-root[data-state$="open"][data-side="right"] { animation-name: atlas-menu-in-right; }
.kb-peek-root[data-state="closed"] { animation: atlas-menu-out var(--atlas-motion-menu) var(--atlas-ease-out) both; }
.kb-peek { position: relative; overflow: hidden; color: var(--text); font-size: 13px; }
.kb-peek[data-peek] {
  width: min(23rem, calc(100vw - 32px)); border-radius: 16px; border: 1px solid color-mix(in srgb, var(--tone) 30%, var(--line)); background: var(--surface, var(--bg));
  box-shadow: 0 1px 2px rgb(0 0 0 / .06), 0 18px 48px -12px rgb(0 0 0 / .28);
}
/* The state's colour as light from above: a soft wash and a bright edge. */
.kb-peek-glow { position: absolute; inset: 0 0 auto; height: 7rem; pointer-events: none; background: radial-gradient(120% 100% at 0% 0%, color-mix(in srgb, var(--tone) 26%, transparent), transparent 70%); }
.kb-peek-glow::before { content: ""; position: absolute; inset: 0 0 auto; height: 3px; background: linear-gradient(90deg, var(--tone), color-mix(in srgb, var(--tone) 20%, transparent)); }
.kb-peek-body { position: relative; display: grid; gap: 10px; padding: 14px 16px 12px; }
.kb-peek-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.kb-peek-state, .kb-peek-word { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px 2px 7px; border-radius: 999px; font-size: 11.5px; font-weight: 650; line-height: 18px; }
.kb-peek-state { color: color-mix(in srgb, var(--tone) 80%, var(--text)); background: color-mix(in srgb, var(--tone) 15%, transparent); }
.kb-peek-word { color: var(--text-dim, var(--muted)); border: 1px dashed color-mix(in srgb, var(--tone) 45%, var(--line)); }
.kb-peek-section { display: inline-flex; align-items: center; gap: 5px; min-width: 0; margin-left: auto; overflow: hidden; color: var(--text-dim, var(--muted)); font-size: 11.5px; text-overflow: ellipsis; white-space: nowrap; }
.kb-peek-title { margin: 0; font-size: 1.0625rem; font-weight: 700; line-height: 1.3; color: var(--text); }
.kb-peek-notes { display: grid; gap: 4px; margin: 0; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--text) 4%, transparent); line-height: 1.5; }
.kb-peek-notes p { margin: 0; }
.kb-peek-notes.is-empty { color: var(--text-dimmer, var(--muted)); font-style: italic; }
.kb-peek-facts { display: grid; gap: 7px; margin: 0; }
.kb-peek-facts > div { display: grid; grid-template-columns: 7.25rem minmax(0, 1fr); gap: 8px; align-items: baseline; }
.kb-peek-facts dt { display: inline-flex; align-items: center; gap: 6px; color: var(--text-dim, var(--muted)); font-size: 12px; }
.kb-peek-facts dt[data-tone] { color: var(--tone); font-weight: 600; }
.kb-peek-facts dd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; margin: 0; font-weight: 550; }
.kb-peek-when { color: var(--text-dim, var(--muted)); font-size: 12px; font-weight: 500; }
.kb-peek-when[data-late] { color: var(--rq-tone-blocked); font-weight: 650; }
.kb-peek-reason { flex-basis: 100%; color: var(--text-dim, var(--muted)); font-weight: 450; line-height: 1.45; }
.kb-peek-links { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
.kb-peek-links li { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 500; }
.kb-peek-links li > svg { flex: none; color: var(--tone); }
.kb-peek-hint { margin: 2px -16px -12px; padding: 7px 16px; border-top: 1px solid var(--line); color: var(--text-dimmer, var(--muted)); font-size: 11.5px; }
</style>
