<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { errorMessage } from "../../api";
import t from "../../i18n/knowledge";
import { categoryOf, levelLabel, skillName, toneOf } from "../../contacts/knowledge";
import { changesOf, newRow, parseTopics, rowsOf, undoOf, type EditorRow } from "../../contacts/skillEditor";
import { skillApi as defaultApi, type ContactSkills, type SkillApi, type SkillVisibility, type TopicRef } from "../../contacts/skillApi";
import { useToast } from "../../composables/useToast";
import AtlasIcon from "../AtlasIcon.vue";
import UnsavedChangesDialog from "../UnsavedChangesDialog.vue";
import { leaveInPlace } from "../library/leaveInPlace";
import { useDraftGuard } from "../settings/dirtyGuard";
import InlineReveal from "../settings/InlineReveal.vue";
import OptionPills from "../settings/OptionPills.vue";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import TopicField from "./TopicField.vue";
import "../settings/settings.css";

/**
 * The knowledge editor (plan §4.4): the reader's own records of one person as a list, saved at once. „Přidat téma…“ is TopicField (the
 * existing topic and alias first, „Nové téma“ last) and takes several at once („C# 4, Docker 3, Scrum“, pasted lines); chips add the topics
 * of the person's own pages and the related ones. Each row: the topic, optionally „v produktu…“, five optional level buttons (a second press
 * clears it; the level is never required), remove; the active row shows Poznámka and Viditelnost. Keys: 1–5 and ←/→ the level, ↑/↓ the row,
 * Del removes, Ctrl+Enter saves, Esc closes (asking first when something is unsaved). One request saves the changed rows only, so an
 * unchanged record keeps its date; the toast offers Zpět. Why not the 5.1 SkillRatePanel: one topic per save in a popover that clipped;
 * a list with the keyboard and a batch save is another responsibility (plan §6).
 */
const props = withDefaults(defineProps<{ skills: ContactSkills; api?: Pick<SkillApi, "save" | "topics"> }>(), { api: undefined });
const emit = defineEmits<{ saved: [skills: ContactSkills]; close: [] }>();
const toaster = useToast();
const self = computed(() => props.skills.self);
const defaultVisibility: SkillVisibility = "shared";
const rows = ref<EditorRow[]>(rowsOf(props.skills.skills));
const removed = ref<EditorRow[]>([]);
const active = ref(rows.value[0]?.key ?? "");
const saving = ref(false), error = ref("");
const asking = ref(false);
const root = ref<HTMLElement>();
const field = ref<InstanceType<typeof TopicField>>();
/** The rows of the first render rise in staggered; a row added later rises at once. */
const stagger = new Map(rows.value.map((row, index) => [row.key, Math.min(index, 8)]));
function reset() { rows.value = rowsOf(props.skills.skills); removed.value = []; }
watch(() => props.skills, reset);

const changes = computed(() => changesOf(rows.value, removed.value));
const dirty = computed(() => changes.value.length > 0);
useDraftGuard(dirty, { save, discard: reset });
const visibilities = computed(() => (self.value
  ? [{ value: "shared", label: t.visibleAll }, { value: "private", label: t.private }]
  : [{ value: "shared", label: t.anonymous }, { value: "signed", label: t.signed }, { value: "private", label: t.private }]));
/** Rows by category in the categories' order, the uncategorized and new ones last. */
const groups = computed(() => {
  const map = new Map<string, EditorRow[]>();
  for (const row of rows.value) map.set(row.categoryId ?? "", [...(map.get(row.categoryId ?? "") ?? []), row]);
  return [...map.entries()].sort(([a], [b]) => (a ? categoryOf(a)?.order ?? 99 : 100) - (b ? categoryOf(b)?.order ?? 99 : 100))
    .map(([id, items]) => ({ id, name: id ? categoryOf(id)?.name ?? t.uncategorized : t.uncategorized, items }));
});
const known = (topic: string) => rows.value.some(row => row.topic.trim().toLocaleLowerCase() === topic.trim().toLocaleLowerCase() && !row.context);
const suggestions = computed(() => [
  { title: t.suggestedOwn, items: props.skills.suggested.filter(topic => !known(topic.name)) },
  { title: t.suggestedRelated, items: (props.skills.related ?? []).filter(topic => !known(topic.name)) },
].filter(group => group.items.length));

function add(topic: string, level: number | null, categoryId?: string | null) {
  if (!topic.trim() || known(topic)) return;
  const row = newRow(topic.trim(), level, defaultVisibility, categoryId);
  rows.value = [...rows.value, row];
  active.value = row.key;
}
// Several at once: every finished part before a comma, semicolon or line break becomes a row as it is typed or pasted. The field keeps
// its own text; the rest is put back with `set`.
function typed(text: string) {
  if (!/[,;\n]/.test(text)) return;
  const parts = text.split(/[,;\n]/);
  const rest = parts.pop() ?? "";
  for (const part of parseTopics(parts.join(","))) add(part.topic, part.level);
  // After the typed text has rendered: a value put back in the same tick would not reach the input.
  void nextTick(() => field.value?.set(rest.trimStart()));
}
function take(name: string, topic: TopicRef | null) {
  // An existing topic is taken whole („Vue 3“ is a name, not Vue at level 3); a typed one may end with its level.
  const [parsed] = topic ? [{ topic: topic.name, level: null }] : parseTopics(name);
  if (parsed) add(parsed.topic, parsed.level, topic?.categoryId);
  field.value?.set("");
}
function remove(row: EditorRow) {
  const index = rows.value.indexOf(row);
  rows.value = rows.value.filter(item => item !== row);
  if (row.saved) removed.value = [...removed.value, row];
  active.value = rows.value[Math.min(index, rows.value.length - 1)]?.key ?? "";
  focusRow(active.value);
}
/** A second press of the same level clears it: the level stays optional. */
const setLevel = (row: EditorRow, level: number) => { row.level = row.level === level ? null : level; };
function focusRow(key: string) { void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-skill-row="${CSS.escape(key)}"]`)?.focus({ preventScroll: false })); }
const ordered = computed(() => groups.value.flatMap(group => group.items));
function rowKeys(event: KeyboardEvent, row: EditorRow) {
  if (event.target !== event.currentTarget) return;
  const index = ordered.value.indexOf(row);
  if (/^[1-5]$/.test(event.key)) { event.preventDefault(); setLevel(row, Number(event.key)); }
  else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    event.preventDefault();
    const level = Math.min(5, Math.max(0, (row.level ?? 0) + (event.key === "ArrowRight" ? 1 : -1)));
    row.level = level || null;
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const next = ordered.value[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) { active.value = next.key; focusRow(next.key); }
  } else if (event.key === "Delete") { event.preventDefault(); remove(row); }
}

async function save() {
  if (!dirty.value || saving.value) return;
  saving.value = true; error.value = "";
  const items = changes.value, undo = undoOf(rows.value, removed.value);
  const api = props.api ?? defaultApi;
  try {
    const saved = await api.save(props.skills.contactId, items);
    emit("saved", saved);
    toaster.success(t.saved, { undo: () => { void api.save(props.skills.contactId, undo).then(back => emit("saved", back)).catch(failure => toaster.error(errorMessage(failure))); } });
  } catch (failure) {
    error.value = errorMessage(failure) || t.saveFailed;
  } finally { saving.value = false; }
}
function close() { if (dirty.value) asking.value = true; else emit("close"); }
function editorKeys(event: KeyboardEvent) {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); }
  else if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close(); }
}
defineExpose({ focus: () => field.value?.focus() });
</script>

<template>
  <div ref="root" class="skill-editor tags-ui settings-ui" role="group" :aria-label="self ? t.editorOwn : t.editorOf(skills.name)" data-skill-editor @keydown="editorKeys">
    <div class="skill-editor-add">
      <TopicField ref="field" :label="t.addTopic" :placeholder="t.addTopicHint" @update:model-value="typed" @take="take" />
    </div>
    <div v-for="group in suggestions" :key="group.title" class="skill-editor-suggestions">
      <span>{{ group.title }}</span>
      <button v-for="topic in group.items" :key="topic.id" type="button" class="tag-chip" :data-tone="toneOf(topic.categoryId)" @click="add(topic.name, null, topic.categoryId)">
        <AtlasIcon name="plus" :size="12" />{{ topic.name }}
      </button>
    </div>
    <p v-if="!rows.length" class="skill-editor-empty">{{ t.empty }}</p>
    <section v-for="group in groups" :key="group.id" class="skill-editor-group" :data-tone="toneOf(group.id || null)">
      <h4 class="skill-editor-group-title">{{ group.name }}</h4>
      <TransitionGroup tag="ul" name="st-list" appear class="skill-editor-rows" @before-leave="leaveInPlace">
        <li v-for="row in group.items" :key="row.key" class="skill-editor-row" :class="{ 'is-active': active === row.key }" :style="{ '--i': stagger.get(row.key) ?? 0 }"
          :data-skill-row="row.key" tabindex="0" :aria-label="skillName({ name: row.topic, contextName: row.context })" @focus="active = row.key" @keydown="rowKeys($event, row)">
          <div class="skill-editor-line">
            <span class="skill-editor-topic" :title="row.topic">{{ skillName({ name: row.topic, contextName: row.context }) }}</span>
            <span class="skill-editor-levels" role="group" :aria-label="t.levelFor(row.topic)">
              <button v-for="level in 5" :key="level" type="button" class="skill-editor-level" :class="{ on: (row.level ?? 0) >= level }" :aria-pressed="row.level === level"
                :aria-label="levelLabel(level)" :title="levelLabel(level)" tabindex="-1" @click="setLevel(row, level)" />
            </span>
            <Button variant="ghost" size="icon-sm" type="button" class="skill-editor-remove" :aria-label="t.remove(row.topic)" tabindex="-1" @click="remove(row)"><AtlasIcon name="close" :size="14" /></Button>
          </div>
          <span class="skill-editor-unset" :data-set="row.level != null || undefined">{{ t.levelUnset }}</span>
          <InlineReveal :open="active === row.key">
            <div class="skill-editor-details">
              <label class="skill-editor-field"><span>{{ t.product }}</span><Input v-model="row.context" :placeholder="t.productPlaceholder" :aria-label="t.productLabel(row.topic)" /></label>
              <label class="skill-editor-field"><span>{{ t.noteLabel }}</span><Input v-model="row.note" :placeholder="t.notePlaceholder" maxlength="200" /></label>
              <OptionPills v-model="row.visibility" :options="visibilities" :label="t.visibility" segmented />
            </div>
          </InlineReveal>
        </li>
      </TransitionGroup>
    </section>
    <p class="skill-editor-hint">{{ t.keys }}</p>
    <p v-if="error" class="skill-editor-error" role="alert">{{ error }}</p>
    <div class="skill-editor-actions">
      <Button type="button" :disabled="!dirty" :busy="saving" data-skill-save @click="save">{{ dirty ? t.save(changes.length) : t.saveNone }}</Button>
      <Button type="button" variant="ghost" @click="close">{{ t.cancel }}</Button>
    </div>
    <UnsavedChangesDialog :open="asking" :saving="saving" @stay="asking = false" @discard="asking = false; emit('close')" @save="asking = false; save()" />
  </div>
</template>

<style scoped>
.skill-editor { display: grid; gap: 12px; min-width: 0; }
.skill-editor-suggestions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12.5px; }
.skill-editor-suggestions > span { color: var(--muted); }
.skill-editor-suggestions .tag-chip { cursor: pointer; }
.skill-editor-empty, .skill-editor-hint { margin: 0; color: var(--muted); font-size: 12.5px; }
.skill-editor-group { --tag-ink: var(--accent); display: grid; gap: 4px; }
.skill-editor-group-title { margin: 0; color: var(--tag-ink); font-size: 11.5px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; }
.skill-editor-rows { position: relative; display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.skill-editor-rows > .st-list-enter-active { animation-delay: calc(var(--i, 0) * var(--st-stagger)); }
.skill-editor-rows > .st-list-leave-active { position: absolute; }
.skill-editor-row { display: grid; gap: 2px; padding: 6px 8px; border-radius: var(--atlas-radius-md); transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.skill-editor-row.is-active { background: var(--state-active-row-bg, var(--hover)); }
.skill-editor-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.skill-editor-line { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 8px; }
.skill-editor-topic { min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.skill-editor-levels { display: inline-flex; gap: 3px; }
/* The five buttons are the level dots (SkillLevelDots) made pressable; a 24 px target around each 10 px dot. */
.skill-editor-level { position: relative; width: 20px; height: 24px; padding: 0; border: 0; background: transparent; cursor: pointer; }
.skill-editor-level::after { content: ""; position: absolute; inset: 7px 5px; border-radius: 999px; background: color-mix(in srgb, var(--tag-ink) 22%, transparent);
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.skill-editor-level.on::after { background: var(--tag-ink); }
.skill-editor-level:active { scale: var(--atlas-press); }
@media (hover: hover) and (pointer: fine) { .skill-editor-level:hover::after { background: color-mix(in srgb, var(--tag-ink) 60%, transparent); } }
.skill-editor-level:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
/* „Úroveň nezvolena“ keeps its room when a level is set, so the row does not change its height. */
.skill-editor-unset { color: var(--muted); font-size: 12px; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), visibility var(--atlas-motion-fast); }
.skill-editor-unset[data-set] { opacity: 0; visibility: hidden; }
.skill-editor-details { display: grid; gap: 8px; padding: 8px 0 4px; }
.skill-editor-field { display: grid; gap: 4px; font-size: 12.5px; }
.skill-editor-field > span { color: var(--muted); font-weight: 600; }
.skill-editor-error { margin: 0; color: var(--danger, #b42318); font-size: 13px; }
.skill-editor-actions { display: flex; gap: 8px; }
</style>
