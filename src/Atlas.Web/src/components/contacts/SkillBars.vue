<script setup lang="ts">
import { computed, ref } from "vue";
import { formatNumber } from "../../i18n";
import t from "../../i18n/contacts-ui";
import { foldText } from "../../lib/foldText";
import knowledge from "../../i18n/knowledge";
import { topicUrl } from "../../contacts/contactLinking";
import { categoryOf, levelLabel, skillName } from "../../contacts/knowledge";
import { shownLevel, type ContactSkill } from "../../contacts/skillApi";
import SearchField from "../settings/SearchField.vue";

/**
 * A person's knowledge at a glance (skills spec §7, §7a; 5.3 plan §4.3): one bar per topic (a topic in a product its own, „Souhlasy · Portál
 * pacienta“), its length the level the reader may see (1–5), grouped by the topic's category in the categories' order, inside by the
 * knowledge score (level × recency), Nezařazeno last. Built for hundreds of topics: a group shows its best `perGroup` and „Zobrazit další“, the first `groupsShown`
 * groups show and the rest wait behind one button, and from `filterFrom` topics on a filter narrows them all at once (the groups open).
 * A topic leads to who else knows it. Bars rather than a radar: they read with any number of topics and at 375 px. Why not
 * ContactSkillLine's chips: those are the card's one line; this is the person's overview (the dock's detail, the graph's person).
 */
const props = withDefaults(defineProps<{ skills: readonly ContactSkill[]; name?: string; perGroup?: number; groupsShown?: number; filterFrom?: number }>(),
  { name: "", perGroup: 5, groupsShown: 6, filterFrom: 20 });
const filter = ref("");
const opened = ref(new Set<string>());
const allGroups = ref(false);
const rated = computed(() => props.skills.filter(skill => shownLevel(skill) != null));
const groups = computed(() => {
  const text = foldText(filter.value.trim());
  const map = new Map<string, ContactSkill[]>();
  for (const skill of rated.value) {
    const key = skill.categoryId ?? "";
    const title = categoryOf(key)?.name ?? knowledge.uncategorized;
    if (text && !foldText(skillName(skill)).includes(text) && !foldText(title).includes(text)) continue;
    map.set(key, [...(map.get(key) ?? []), skill]);
  }
  const order = (key: string) => (key ? categoryOf(key)?.order ?? 99 : 100);
  return [...map.entries()].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([key, items]) => ({ key, title: categoryOf(key)?.name ?? knowledge.uncategorized, tone: categoryOf(key)?.tone,
      items: [...items].sort((a, b) => (b.rank ?? shownLevel(b) ?? 0) - (a.rank ?? shownLevel(a) ?? 0) || a.name.localeCompare(b.name)) }));
});
const filtering = computed(() => !!filter.value.trim());
const visibleGroups = computed(() => (filtering.value || allGroups.value ? groups.value : groups.value.slice(0, props.groupsShown)));
const hiddenGroups = computed(() => groups.value.length - visibleGroups.value.length);
const single = computed(() => groups.value.length === 1);
const shown = (group: { key: string; items: ContactSkill[] }) => (filtering.value || opened.value.has(group.key) ? group.items : group.items.slice(0, props.perGroup));
function toggle(key: string) { const next = new Set(opened.value); if (next.has(key)) next.delete(key); else next.add(key); opened.value = next; }
</script>

<template>
  <div v-if="rated.length" class="skill-bars" role="group" :aria-label="t.skills.barsLabel(name)" data-skill-bars>
    <SearchField v-if="rated.length >= filterFrom" v-model="filter" :label="t.skills.filterSkills" :placeholder="t.skills.filterSkillsPlaceholder" class="skill-bars-filter" />
    <div class="skill-bars-groups">
      <section v-for="group in visibleGroups" :key="group.key" class="skill-bars-group" :data-tone="group.tone">
        <h4 v-if="!single" class="skill-bars-title">{{ group.title }} <small>{{ group.items.length }}</small></h4>
        <a v-for="skill in shown(group)" :key="`${skill.tagId}:${skill.contextId ?? ''}`" class="skill-bars-row" :href="topicUrl(skill.name)"
          :aria-label="`${skillName(skill)}: ${levelLabel(shownLevel(skill) ?? 1)}`">
          <span class="skill-bars-name" :title="skillName(skill)">{{ skillName(skill) }}</span>
          <span class="skill-bars-track" aria-hidden="true"><span class="skill-bars-fill" :style="{ '--level': (shownLevel(skill) ?? 0) / 5 }" /></span>
          <span class="skill-bars-value" aria-hidden="true">{{ formatNumber(Math.round((shownLevel(skill) ?? 0) * 10) / 10) }}</span>
        </a>
        <button v-if="!filtering && group.items.length > perGroup" type="button" class="skill-bars-more" :aria-expanded="opened.has(group.key)" @click="toggle(group.key)">
          {{ opened.has(group.key) ? t.skills.showLess : t.skills.showMore(group.items.length - perGroup) }}
        </button>
      </section>
    </div>
    <button v-if="hiddenGroups > 0" type="button" class="skill-bars-more" data-skill-bars-groups @click="allGroups = true">{{ t.skills.moreGroups(hiddenGroups) }}</button>
  </div>
</template>

<style scoped>
.skill-bars { display: grid; gap: 10px; min-width: 0; container-type: inline-size; }
.skill-bars-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 12px 20px; align-items: start; }
/* Hundreds of topics: groups out of view are not laid out (AGENTS.md, fast first). */
.skill-bars-group { --tag-ink: var(--accent); display: grid; gap: 2px; min-width: 0; content-visibility: auto; contain-intrinsic-size: auto 160px; }
.skill-bars-title { display: flex; align-items: baseline; gap: 6px; margin: 0 0 2px; color: var(--tag-ink); font-size: 11.5px; font-weight: 650; letter-spacing: .02em; text-transform: uppercase; }
.skill-bars-title small { font-weight: 500; letter-spacing: 0; text-transform: none; }
.skill-bars-row { display: grid; grid-template-columns: minmax(0, 9.5rem) minmax(40px, 1fr) 2.2em; align-items: center; gap: 8px; padding: 2px 4px; border-radius: 6px;
  color: var(--text); font-size: 12.5px; text-decoration: none; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.skill-bars-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skill-bars-track { height: 8px; border-radius: 999px; background: color-mix(in srgb, var(--tag-ink) 12%, var(--surface)); overflow: hidden; }
/* The bar grows from zero once, on the motion tokens; reduced motion keeps it still. */
.skill-bars-fill { display: block; height: 100%; border-radius: inherit; background: var(--tag-ink); transform-origin: left; scale: var(--level) 1;
  animation: atlas-bar-grow var(--atlas-motion-slow) var(--atlas-ease-out) both; }
@media (prefers-reduced-motion: reduce) { .skill-bars-fill { animation: none; } }
:global([data-atlas-reduced-motion] .skill-bars-fill) { animation: none; }
.skill-bars-value { color: var(--muted); font-size: 11.5px; font-variant-numeric: tabular-nums; text-align: right; }
.skill-bars-more { justify-self: start; padding: 2px 4px; border: 0; border-radius: 6px; background: transparent; color: var(--accent); font: inherit; font-size: 12px; cursor: pointer; }
@media (hover: hover) and (pointer: fine) { .skill-bars-row:hover { background: var(--hover); } .skill-bars-more:hover { text-decoration: underline; } }
.skill-bars-row:focus-visible, .skill-bars-more:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@container (max-width: 300px) { .skill-bars-row { grid-template-columns: minmax(0, 7rem) minmax(30px, 1fr) 2.2em; } }
</style>
