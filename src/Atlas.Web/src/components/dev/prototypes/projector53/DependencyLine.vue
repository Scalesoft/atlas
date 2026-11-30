<script setup lang="ts">
import { createSuggestionList } from "@atlas/markdown/core";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import { stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import { foldText } from "../../../../lib/foldText";
import { byKey, dependentsOf, linkCycle, type Direction, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3, dependencies variant A: a line of the document written like tags. Its label („Závisí na“, „Blokuje“) is drawn, not
 * text, so it cannot be deleted. Typing offers the requirements of the page (title, section, state); a name nobody has is offered as
 * „Nový požadavek“ last, so the line never refuses what is typed. Keys: ↑/↓ choose, Enter or Tab takes, Esc clears and then leaves;
 * Backspace in an empty field selects the last requirement, a second one removes it; ←/→ walk the requirements, Delete removes the
 * selected one, Enter on it opens it.
 */
const props = defineProps<{ item: ProtoRequirement; items: readonly ProtoRequirement[]; direction: Direction; editable: boolean; autofocus?: boolean }>();
// `leave`: Esc in the empty field; `away`: the keys went elsewhere (a click, Tab).
const emit = defineEmits<{ link: [to: string]; create: [title: string]; unlink: [other: string]; jump: [key: string]; leave: []; away: [] }>();

const label = computed(() => props.direction === "requires" ? "Závisí na" : "Blokuje");
const rows = computed(() => props.direction === "requires"
  ? props.item.requires.flatMap(key => byKey(props.items).get(key) ?? []).filter(other => !other.obstacle)
  : dependentsOf(props.items, props.item.key));
const text = ref("");
const open = ref(false);
const selected = ref(-1);
const refused = ref("");
const input = ref<HTMLInputElement>();
const host = ref<HTMLElement>();
const listId = `proto-dep-list-${props.item.key}-${props.direction}`.replace(/[^\w-]/g, "-");
const active = ref("");

const fold = (value: string) => foldText(value).trim();
const matches = computed(() => {
  // Linked either way is not offered: this direction is there already, the other one would close a circle of two.
  const opposite = props.direction === "requires" ? dependentsOf(props.items, props.item.key).map(item => item.key) : props.item.requires;
  const words = fold(text.value).split(/\s+/).filter(Boolean), linked = new Set([...rows.value.map(other => other.key), ...opposite]);
  return props.items.filter(other => other.key !== props.item.key && !linked.has(other.key) && !other.obstacle)
    .filter(other => words.every(word => fold(`${other.title} ${other.section}`).includes(word)));
});
const offersNew = computed(() => !!text.value.trim() && !props.items.some(other => fold(other.title) === fold(text.value)));

const list = createSuggestionList({ document, label: `${label.value}: požadavky`, emptyText: "Pište název požadavku", onSelect: id => take(id),
  onActiveChange: id => { active.value = id; } });
list.element.id = listId;
function show() {
  list.update([
    ...matches.value.slice(0, 8).map(other => ({ id: other.key, title: other.title, description: `${other.section} · ${requirementStateLabel(other.state)}`, icon: `svg:${stateIcons[other.state]}` })),
    ...(offersNew.value ? [{ id: "\u0000new", title: `Nový požadavek „${text.value.trim()}“`, description: "Založí se v této sekci jako neřešený", icon: "svg:plus" }] : []),
  ]);
}
function take(id: string) {
  if (id === "\u0000new") { emit("create", text.value.trim()); finish(); return; }
  const circle = linkCycle(props.items, props.item.key, id, props.direction);
  if (circle) { refused.value = `Nelze: vznikl by kruh ${circle.join(" → ")}.`; return; }
  emit("link", id);
  finish();
}
function finish() { text.value = ""; refused.value = ""; open.value = false; void nextTick(() => input.value?.focus()); }

function onKeydown(event: KeyboardEvent) {
  const empty = !text.value;
  if (selected.value >= 0) {
    const other = rows.value[selected.value];
    if (event.key === "ArrowLeft") { event.preventDefault(); selected.value = Math.max(0, selected.value - 1); return; }
    if (event.key === "ArrowRight") { event.preventDefault(); selected.value = selected.value + 1 < rows.value.length ? selected.value + 1 : -1; return; }
    if ((event.key === "Backspace" || event.key === "Delete") && other) { event.preventDefault(); emit("unlink", other.key); selected.value = Math.min(selected.value, rows.value.length - 2); return; }
    if (event.key === "Enter" && other) { event.preventDefault(); emit("jump", other.key); return; }
    if (event.key === "Escape") { event.preventDefault(); selected.value = -1; return; }
    if (event.key.length === 1) selected.value = -1;
  }
  if (empty && (event.key === "Backspace" || event.key === "ArrowLeft") && rows.value.length && (input.value?.selectionStart ?? 0) === 0) {
    event.preventDefault(); selected.value = rows.value.length - 1; open.value = false; return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    if (open.value || text.value) { text.value = ""; open.value = false; refused.value = ""; } else { input.value?.blur(); emit("leave"); }
    return;
  }
  if (open.value && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || (event.key === "Tab" && !event.shiftKey && text.value))) {
    if (event.key === "Tab") { event.preventDefault(); list.onKeyDown(new KeyboardEvent("keydown", { key: "Enter" })); return; }
    if (list.onKeyDown(event)) event.preventDefault();
    return;
  }
  if (event.key === "ArrowDown") { event.preventDefault(); open.value = true; show(); }
}
watch([matches, offersNew], show);
watch(text, value => { open.value = !!value.trim(); refused.value = ""; });
function onBlur(event: FocusEvent) {
  const line = event.currentTarget as HTMLElement;
  setTimeout(() => { if (!line.contains(document.activeElement)) { open.value = false; selected.value = -1; emit("away"); } }, 0);
}
onMounted(() => { host.value?.append(list.element); show(); if (props.autofocus) input.value?.focus(); });
onBeforeUnmount(() => list.destroy());
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="proto-line" :data-label="label" :data-direction="direction" @focusout="onBlur">
    <TransitionGroup name="proto-chip" tag="span" class="proto-line-chips">
    <span v-for="(other, index) in rows" :key="other.key" class="md-chip md-chip--tag proto-dep" :class="{ 'is-selected': index === selected }" :data-tone="other.state">
      <button type="button" class="proto-dep-open" :tabindex="editable ? -1 : undefined" :title="`${other.title} · ${requirementStateLabel(other.state)}${other.created ? ' · nový' : ''}`" @click="emit('jump', other.key)">
        <AtlasIcon :name="stateIcons[other.state]" :size="12" /><span>{{ other.title }}</span>
      </button>
      <button v-if="editable" type="button" class="proto-dep-remove" tabindex="-1" :aria-label="`Odebrat: ${other.title}`" title="Odebrat" @click="emit('unlink', other.key)"><AtlasIcon name="x" :size="12" /></button>
    </span>
    </TransitionGroup>
    <span v-if="editable" class="proto-line-field" :class="{ 'is-empty': !rows.length }">
      <input ref="input" v-model="text" class="proto-line-input" :placeholder="rows.length ? '' : 'Pište název požadavku…'" :aria-label="`${label}: přidat požadavek`" role="combobox"
        aria-autocomplete="list" :aria-expanded="open" :aria-controls="listId" :aria-activedescendant="open && active ? active : undefined" autocomplete="off" spellcheck="false"
        @keydown="onKeydown" @focus="refused = ''" />
      <Transition name="proto-list"><div v-show="open" ref="host" class="proto-line-list" /></Transition>
    </span>
    <span v-if="selected >= 0" class="st-sr-only" aria-live="polite">Vybráno: {{ rows[selected]?.title }}. Delete odebere, Enter otevře.</span>
    <p v-if="refused" class="proto-line-refused" role="alert">{{ refused }}</p>
  </div>
</template>

<style scoped>
/* The editor's paragraph of today's „Závislosti:“ (requirementHeading.css): muted text, the label drawn in its smaller size before it,
   the requirements as the editor's page-reference chips (chip.css). Nothing the caret stands in is hidden, nothing to delete. */
.proto-line { position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px; margin: 6px 0 0; font-size: 1rem; line-height: 1.7; color: var(--muted, var(--text-dim)); }
.proto-line::before { content: attr(data-label) ":"; padding-right: 2px; font-size: .8125rem; pointer-events: none; user-select: none; }
.proto-dep { --md-chip-padding: 0; --md-chip-gap: 0; align-items: center; cursor: default; }
.proto-dep.is-selected { --md-chip-border: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.proto-dep button { display: inline-flex; align-items: center; gap: 4px; min-width: 0; padding: 1px 6px; border: 0; border-radius: inherit; background: transparent; color: inherit; font: inherit; line-height: inherit; cursor: pointer; }
.proto-dep-open span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.proto-dep-open :deep(svg) { flex: none; color: var(--tone, var(--muted)); }
.proto-dep button.proto-dep-remove { padding: 1px 5px 1px 0; color: var(--text-dim, var(--muted)); }
@media (hover: hover) and (pointer: fine) { .proto-dep button.proto-dep-remove:hover { color: var(--text); } }
.proto-dep button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.proto-dep button:active { scale: var(--atlas-press); }
.proto-dep[data-tone="done"] { --tone: var(--rq-tone-done); }
.proto-dep[data-tone="in_progress"] { --tone: var(--rq-tone-in_progress); }
.proto-dep[data-tone="waiting_for_input"] { --tone: var(--rq-tone-waiting_for_input); }
.proto-dep[data-tone="blocked"] { --tone: var(--rq-tone-blocked); }
/* The chips are the line's own flex items (the group adds no box); one that comes rises and fades in, one that goes fades out of the
   flow and the others glide to their places (FLIP). Motion tokens only: reduced motion has no rise or pop and every step at most 160 ms. */
.proto-line-chips { display: contents; }
.proto-chip-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out); }
.proto-chip-enter-from { opacity: 0; translate: 0 var(--atlas-rise); }
.proto-chip-leave-active { position: absolute; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-chip-leave-to { opacity: 0; scale: max(.92, var(--st-pop-from)); }
.proto-chip-move { transition: transform var(--atlas-motion-base) var(--atlas-ease-out); }
/* The suggestions unfold from the field as the search palette from its trigger: in at .98 and 200 ms, out in 160 ms. */
.proto-list-enter-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), scale var(--atlas-motion-base) var(--atlas-ease-out), translate var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-list-leave-active { transition: opacity var(--atlas-motion-surface) var(--atlas-ease-out), scale var(--atlas-motion-surface) var(--atlas-ease-out); }
.proto-list-enter-from, .proto-list-leave-to { opacity: 0; scale: var(--atlas-press); translate: 0 calc(var(--atlas-rise) / -2); }
.proto-line-list { transform-origin: top left; }
.proto-line-field { position: relative; flex: 1 1 5rem; min-width: 5rem; }
.proto-line-field.is-empty { flex-basis: 12rem; }
/* The field reads as text of the line: no box, the caret and a placeholder; the focus ring shows where the keys go. */
.proto-line-input { width: 100%; height: 1.7em; padding: 0 4px; border: 0; border-radius: 4px; background: transparent; color: var(--text); font: inherit; caret-color: var(--text); }
.proto-line-input::placeholder { color: var(--text-dimmer, var(--muted)); opacity: .8; }
.proto-line-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-line-list { position: absolute; z-index: 5; top: calc(100% + 4px); left: 0; width: min(24rem, calc(100cqi - 16px)); }
.proto-line-list :deep(.md-suggestion-list) { position: static; width: 100%; max-width: none; }
.proto-line-refused { flex-basis: 100%; margin: 0; font-size: 13px; color: var(--error, #c53030); }
@media (pointer: coarse) { .proto-dep button { height: 32px; } .proto-line-input { height: 32px; } }
</style>
