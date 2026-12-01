<script setup lang="ts">
import { computed } from "vue";
import t from "../../i18n/knowledge";
import { categoryOf, similarityText, toneOf } from "../../contacts/knowledge";
import type { NearTopic, PeopleResult, PersonMatch } from "../../contacts/skillApi";
import { rowKeys } from "../../keyboard/navigation";
import AtlasIcon from "../AtlasIcon.vue";
import { leaveInPlace } from "../library/leaveInPlace";
import PersonCandidateRow from "./PersonCandidateRow.vue";

/**
 * The people a search by knowledge found (plan §4.2, Knihovna → Lidé and the topic dock): the topic as a chip in its category's colour with
 * the number of people (the chip opens the topic's dock), „Hledané téma:“ only when the query said more than a topic (an organization,
 * „expert“, a match by meaning), the people of the topic and a narrower one, then „Příbuzná témata“ (chips with their similarity, those below
 * 0.80 only as a suggestion) and their people, always after the exact ones. `active`: the one preselected person Enter opens. Rows rise in
 * staggered, and enter, leave and move when a filter changes them; ↑/↓ walk them. `headless` (the topic dock) leaves the topic and its
 * related topics to the dock, which shows them itself. Why not the 5.1 SkillExperts: that was a dashboard of one topic with its own rating and merge; this is a list of results whose
 * topic management lives in the topic dock.
 */
const props = withDefaults(defineProps<{ result: PeopleResult; active?: string; headless?: boolean }>(), { active: undefined, headless: false });
const emit = defineEmits<{ open: [match: PersonMatch]; search: [text: string]; topic: [id: string] }>();
const topic = computed(() => props.result.topic!);
const saysMore = computed(() => !!(props.result.organization || props.result.minLevel > 1 || props.result.meaning));
const near = computed(() => (props.headless ? [] : props.result.near.filter((item: NearTopic) => item.id !== topic.value.id)));
</script>

<template>
  <div class="people-results tags-ui" data-people-results @keydown="rowKeys($event, '[data-person]')">
    <!-- Mounted always, so a live region announces what it says once a filter is chosen. -->
    <p class="people-results-understood" aria-live="polite"><template v-if="saysMore"><span class="people-results-muted">{{ t.understood }}</span>
      <span v-if="result.meaning" class="people-results-pill" :title="t.byMeaningTitle">{{ t.byMeaning }} <strong>{{ similarityText(result.meaning) }}</strong></span>
      <span v-if="result.organization" class="people-results-pill">{{ t.organization }}: <strong>{{ result.organization }}</strong></span>
      <span v-if="result.minLevel > 1" class="people-results-pill">{{ t.levelsTitle }}: <strong>{{ t.levelAtLeast(result.minLevel) }}</strong></span>
    </template></p>
    <h2 v-if="!headless" class="people-results-head">
      <button type="button" class="tag-chip" :data-tone="toneOf(topic.categoryId)" :aria-label="t.openTopic(topic.name)" data-people-topic @click="emit('topic', topic.id)">
        <AtlasIcon name="hash" :size="12" />{{ topic.name }}
      </button>
      <span v-if="result.context" class="tag-chip" :data-tone="toneOf(result.context.categoryId)" :title="t.productTitle">{{ result.context.name }}</span>
      <span class="people-results-muted">{{ [t.people(result.exact.length), categoryOf(topic.categoryId)?.name ?? t.uncategorized, result.context ? t.productFirst : ""].filter(Boolean).join(" · ") }}</span>
    </h2>
    <TransitionGroup v-if="result.exact.length" tag="ul" name="person-row" appear class="people-results-list" @before-leave="leaveInPlace">
      <PersonCandidateRow v-for="(match, index) in result.exact" :key="match.contactId" :style="{ '--i': Math.min(index, 8) }" :match="match" :active="active === match.contactId"
        @open="emit('open', $event)" />
    </TransitionGroup>
    <template v-if="near.length || result.related.length">
      <h3 class="people-results-related">{{ t.relatedTitle }} <span class="people-results-muted">{{ t.relatedHint }}</span></h3>
      <p v-if="near.length" class="people-results-near">
        <span v-for="item in near" :key="item.id" class="people-results-near-item" :class="{ 'is-maybe': item.similarity < 0.8 }">
          <button type="button" class="tag-chip" :data-tone="toneOf(item.categoryId)" @click="emit('search', item.name)"><AtlasIcon name="hash" :size="12" />{{ item.name }}</button>
          {{ similarityText(item.similarity) }}<template v-if="item.similarity < 0.8"> · {{ t.suggestionOnly }}</template>
        </span>
      </p>
      <TransitionGroup v-if="result.related.length" tag="ul" name="person-row" appear class="people-results-list" @before-leave="leaveInPlace">
        <PersonCandidateRow v-for="(match, index) in result.related" :key="match.contactId" :style="{ '--i': Math.min(index, 8) }" :match="match" :active="active === match.contactId"
          @open="emit('open', $event)" />
      </TransitionGroup>
    </template>
  </div>
</template>

<style scoped>
.people-results { display: grid; gap: 10px; min-width: 0; }
.people-results-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 4px 0 0; font-size: 17px; }
.people-results-head .tag-chip { cursor: pointer; }
.people-results-understood, .people-results-near { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 13px; }
/* The empty live region takes no room: its height is none and its gap is given back. */
.people-results-understood:empty { margin-block-end: -10px; }
.people-results-pill { padding: 1px 8px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); }
.people-results-muted { color: var(--muted); font-size: 12.5px; font-weight: 400; }
.people-results-list { position: relative; display: grid; gap: 2px; margin: 0; padding: 4px; list-style: none; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg, 14px);
  background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.people-results-related { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; margin: 8px 0 0; font-size: 14px; }
.people-results-near-item { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.people-results-near-item.is-maybe { opacity: .7; }
.people-results-near-item .tag-chip { cursor: pointer; }
/* As the directory's rows (ContactDirectory): rise in staggered (first eight), a row a filter drops fades out where it was, the rest close up. */
.person-row-enter-active { animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out) backwards; animation-delay: calc(var(--i, 0) * var(--st-stagger)); }
.person-row-leave-active { position: absolute; animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-in) both; pointer-events: none; }
.person-row-move { transition: transform var(--atlas-motion-base) var(--atlas-ease-inout); }
</style>
