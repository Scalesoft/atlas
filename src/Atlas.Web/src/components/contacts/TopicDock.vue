<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { errorMessage } from "../../api";
import t from "../../i18n/knowledge";
import { categoryOf, similarityText, toneOf, useTopicCategories } from "../../contacts/knowledge";
import { showContactDetail } from "../../contacts/contactDock";
import { showTopicDock } from "../../contacts/topicDock";
import { buildShellHashEncoded } from "../../shellRoute";
import { skillApi as defaultApi, type PeopleResult, type SkillApi, type TopicRef, type TopicView } from "../../contacts/skillApi";
import { useToast } from "../../composables/useToast";
import AtlasIcon from "../AtlasIcon.vue";
import LoadingSkeleton from "../LoadingSkeleton.vue";
import ConfirmDialog from "../settings/ConfirmDialog.vue";
import ErrorState from "../settings/ErrorState.vue";
import FilterMenu from "../settings/FilterMenu.vue";
import { Button } from "../ui/button";
import PeopleResults from "./PeopleResults.vue";

/**
 * The topic dock (plan §4.2 „Správa tématu“): the topic's category (anybody puts it in one, „Zpět“ in the toast; a category inherited from a
 * broader topic says so), its other spellings, broader, narrower and linked topics, the topics near it by meaning, „Možný duplikát → Sloučit“
 * for a near one from 0.93, then „Osoby se znalostí tématu“. Opened from the topic's chip in Knihovna → Lidé (showTopicDock). A person opens
 * the person dock, a linked topic its own dock. Why not the 5.1 SkillExperts: that mixed the topic's people, rating and catalog on the
 * directory page; the catalog work belongs beside the results, in the dock, as an object's detail does. `api` is the gallery's.
 */
const props = withDefaults(defineProps<{ tagId: string; api?: Pick<SkillApi, "topic" | "people" | "categorize" | "merge" | "categories"> }>(), { api: undefined });
const api = computed(() => props.api ?? defaultApi);
const toaster = useToast();
const { categories } = useTopicCategories(api.value);
const topic = ref<TopicView | null>(null), people = ref<PeopleResult | null>(null), error = ref(""), stale = ref(false);
const merging = ref<TopicRef | null>(null), mergeBusy = ref(false), mergeError = ref("");
/** The topic first, its people after (their skeleton meanwhile); another topic keeps the one shown, dimmed, until it has come. */
async function load() {
  const id = props.tagId;
  error.value = ""; stale.value = true;
  try {
    const next = await api.value.topic(id);
    if (id !== props.tagId) return;
    topic.value = next; people.value = null; stale.value = false;
    const found = await api.value.people({ topicId: id });
    if (id === props.tagId) people.value = found;
  } catch (failure) { if (id === props.tagId) { error.value = errorMessage(failure); stale.value = false; } }
}
onMounted(load);
watch(() => props.tagId, () => void load());
const categoryOptions = computed(() => [{ value: "", label: t.uncategorized }, ...categories.value.map(category => ({ value: category.id, label: category.name }))]);
/** The topic's own category (an inherited one is shown, choosing it makes it the topic's own). */
const category = computed({
  get: () => (topic.value?.categoryInherited ? "" : topic.value?.categoryId ?? ""),
  set: value => { void categorize(value || null); },
});
async function categorize(id: string | null, undo = true) {
  const current = topic.value;
  if (!current) return;
  const before = current.categoryInherited ? null : current.categoryId ?? null;
  try {
    topic.value = { ...await api.value.categorize(current.id, id), near: current.near };
    if (undo) toaster.success(t.categorized(current.name, categoryOf(id)?.name ?? t.uncategorized), { undo: () => void categorize(before, false) });
  } catch (failure) { toaster.error(errorMessage(failure)); }
}
/** A neighbour this close is likely the same topic written another way. */
const duplicates = computed(() => (topic.value?.near ?? []).filter(item => item.similarity >= 0.93));
async function merge() {
  const from = merging.value, into = topic.value;
  if (!from || !into) return;
  mergeBusy.value = true; mergeError.value = "";
  try { await api.value.merge(from.id, into.id); merging.value = null; toaster.success(t.merged(into.name)); await load(); }
  catch (failure) { mergeError.value = errorMessage(failure); }
  finally { mergeBusy.value = false; }
}
/** A related topic's chip searches it in Knihovna → Lidé. */
const search = (text: string) => { location.hash = buildShellHashEncoded({ view: "library", tab: "people", q: text }); };
const links = computed(() => (topic.value ? [
  { title: t.parents, items: topic.value.parents }, { title: t.children, items: topic.value.children }, { title: t.linked, items: topic.value.related ?? [] },
].filter(group => group.items.length) : []));
</script>

<template>
  <div class="topic-dock tags-ui atlas-stagger" :data-stale="(stale && topic) || undefined" data-topic-dock>
    <ErrorState v-if="error" :title="t.loadFailed" :text="error" @retry="load" />
    <LoadingSkeleton v-else-if="!topic" :rows="4" :label="t.loading" />
    <template v-else>
      <header class="topic-dock-head">
        <span class="tag-chip" :data-tone="toneOf(topic.categoryId)"><AtlasIcon name="hash" :size="13" />{{ topic.name }}</span>
        <span v-if="people" class="topic-dock-muted">{{ t.people(people.exact.length) }}</span>
      </header>
      <section class="topic-dock-section" :aria-label="t.category">
        <FilterMenu v-model="category" :options="categoryOptions" :label="t.category" icon="folder" data-topic-category />
        <p v-if="topic.categoryInherited && topic.categoryId" class="topic-dock-muted">{{ t.categoryInherited(categoryOf(topic.categoryId)?.name ?? "") }}</p>
      </section>
      <section v-if="topic.aliases.length" class="topic-dock-section">
        <h3>{{ t.aliases }}</h3>
        <p class="topic-dock-chips"><span v-for="alias in topic.aliases" :key="alias" class="topic-dock-alias">{{ alias }}</span></p>
      </section>
      <section v-for="group in links" :key="group.title" class="topic-dock-section">
        <h3>{{ group.title }}</h3>
        <p class="topic-dock-chips">
          <button v-for="item in group.items" :key="item.id" type="button" class="tag-chip" :data-tone="toneOf(item.categoryId)" @click="showTopicDock(item.id)">
            <AtlasIcon name="hash" :size="12" />{{ item.name }}</button>
        </p>
      </section>
      <section v-if="topic.near?.length" class="topic-dock-section">
        <h3>{{ t.near }}</h3>
        <p class="topic-dock-chips">
          <span v-for="item in topic.near" :key="item.id" class="topic-dock-near">
            <button type="button" class="tag-chip" :data-tone="toneOf(item.categoryId)" @click="showTopicDock(item.id)"><AtlasIcon name="hash" :size="12" />{{ item.name }}</button>
            {{ similarityText(item.similarity) }}
          </span>
        </p>
      </section>
      <section v-if="duplicates.length" class="topic-dock-section">
        <h3>{{ t.duplicate }}</h3>
        <p v-for="item in duplicates" :key="item.id" class="topic-dock-duplicate">
          <span class="tag-chip"><AtlasIcon name="hash" :size="12" />{{ item.name }}</span> {{ similarityText(item.similarity) }}
          <Button size="sm" variant="outline" type="button" data-topic-merge @click="merging = item">{{ t.merge }}</Button>
        </p>
      </section>
      <section class="topic-dock-section">
        <h3>{{ t.peopleWith }}</h3>
        <LoadingSkeleton v-if="!people" :rows="3" :label="t.loading" />
        <PeopleResults v-else-if="people.topic" :result="people" headless @open="match => showContactDetail(match.contactId, undefined, { match })"
          @search="search" />
      </section>
    </template>
    <ConfirmDialog :open="!!merging" :title="t.merge" :confirm-label="t.merge" :busy="mergeBusy" :error="mergeError" :destructive="false" @confirm="merge" @cancel="merging = null">
      <p>{{ merging && topic ? t.mergeConfirm(merging.name, topic.name) : "" }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.topic-dock { display: grid; gap: 16px; min-width: 0; padding: 16px; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out); }
.topic-dock[data-stale] { opacity: .55; transition-delay: var(--atlas-motion-defer); }
.topic-dock h3 { margin: 0 0 6px; color: var(--muted); font-size: 12px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; }
.topic-dock-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.topic-dock-head .tag-chip { font-size: 14px; }
.topic-dock-section { display: grid; gap: 6px; min-width: 0; }
.topic-dock-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; }
.topic-dock-chips button.tag-chip { cursor: pointer; }
.topic-dock-alias { padding: 1px 8px; border: 1px solid var(--line); border-radius: 999px; font-size: 12.5px; }
.topic-dock-near { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.topic-dock-duplicate { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; font-size: 12.5px; }
.topic-dock-muted { margin: 0; color: var(--muted); font-size: 12.5px; }
</style>
