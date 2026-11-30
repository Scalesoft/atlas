<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../../../AtlasIcon.vue";
import PartyInput from "../../../../projector/PartyInput.vue";
import { parseDate } from "../../../../projector/requirementModel";
import { partyName, unknownParty } from "../../../../projector/requirementSummary";
import { suggestContacts, type Blocker, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3, blocker variant A: one line of the document under the heading, written as text. „Blokováno“ is drawn (it cannot be
 * deleted); after it who blocks (the party field: a person or organisation of the directory, or any text), why, and since when. Tab
 * walks the three parts, Enter saves and leaves, Esc returns what was there. The × ends the blocker (the state it had comes back).
 */
const props = defineProps<{ item: ProtoRequirement; today: string; editable: boolean; autofocus?: boolean }>();
const emit = defineEmits<{ save: [blocker: Blocker]; unblock: []; leave: [] }>();

const who = ref(""), whoContactId = ref(""), reason = ref(""), since = ref(""), sinceError = ref("");
const form = ref<HTMLFormElement>();
function load() {
  who.value = props.item.blocker?.who ?? ""; whoContactId.value = props.item.blocker?.whoContactId ?? "";
  reason.value = props.item.blocker?.reason ?? ""; since.value = historyStampText({ date: props.item.blocker?.since || props.today }); sinceError.value = "";
}
load();
watch(() => props.item.blocker, load);
function save(leave = false) {
  const date = parseDate(since.value, props.today);
  if (date === null) { sinceError.value = "Datum zadejte jako den. měsíc. (letos) nebo den. měsíc. rok, třeba 25. 11. 2026."; return; }
  emit("save", { who: who.value.trim(), whoContactId: whoContactId.value, reason: reason.value.trim(), since: date || props.today });
  if (leave) { (document.activeElement as HTMLElement | null)?.blur(); emit("leave"); }
}
function onKeydown(event: KeyboardEvent) {
  // Several fields and no submit button: the browser does not submit on Enter itself. A pick from the names list handled it already;
  // Enter on the × is the ×.
  if (event.key === "Enter" && !event.defaultPrevented && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); save(true); return; }
  if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); load(); (document.activeElement as HTMLElement | null)?.blur(); emit("leave"); }
}
// Leaving the line by Tab or a click saves it, as text is kept when the caret leaves it.
function onFocusout(event: FocusEvent) { if (!form.value?.contains(event.relatedTarget as Node | null)) save(); }
onMounted(() => { if (props.autofocus) form.value?.querySelector<HTMLInputElement>("[data-requirement-party-input]")?.focus(); });
</script>

<template>
  <form ref="form" class="proto-blocker-line" :class="{ 'is-readonly': !editable }" aria-label="Kdo a co blokuje" @submit.prevent="save(true)" @keydown="onKeydown" @focusout="onFocusout">
    <span class="proto-blocker-who" title="Kdo blokuje">
      <PartyInput v-if="editable" v-model="who" v-model:contact-id="whoContactId" :suggest="suggestContacts" placeholder="kdo blokuje" label="Kdo blokuje" />
      <strong v-else>{{ partyName(who || unknownParty) }}</strong>
    </span>
    <span class="proto-blocker-sep is-dash" aria-hidden="true">—</span>
    <input v-if="editable" v-model="reason" class="proto-blocker-reason" maxlength="200" placeholder="co blokuje" aria-label="Co blokuje" />
    <span v-else class="proto-blocker-reason">{{ reason }}</span>
    <span class="proto-blocker-sep" aria-hidden="true">· od</span>
    <input v-if="editable" v-model="since" class="proto-blocker-since" aria-label="Blokováno od" :aria-invalid="!!sinceError" :title="sinceError || 'Blokováno od'" @input="sinceError = ''" />
    <span v-else>{{ since }}</span>
    <button v-if="editable" type="button" class="proto-blocker-end" aria-label="Odblokovat" title="Odblokovat" @click="emit('unblock')"><AtlasIcon name="x" :size="13" /></button>
    <span v-if="sinceError" class="proto-blocker-error" role="alert">{{ sinceError }}</span>
  </form>
</template>

<style scoped>
.proto-blocker-line { --proto-blocked: color-mix(in srgb, var(--rq-tone-blocked) 82%, var(--text)); display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; margin: 6px 0 0; font-size: 1rem; line-height: 1.7; color: var(--muted, var(--text-dim)); }
/* Drawn as today's „Závislosti:“ (requirementHeading.css): the smaller label before the text, in the blocked tone. */
.proto-blocker-line::before { content: "Blokováno:"; padding-right: 2px; font-size: .8125rem; color: var(--proto-blocked); pointer-events: none; user-select: none; }
.proto-blocker-who { min-width: 8rem; max-width: 14rem; }
/* The parts read as text of the paragraph: no boxes, the placeholder says what goes there, the focus ring where the keys go. */
.proto-blocker-line input, .proto-blocker-who :deep(input.md-input) {
  height: 1.7em; padding: 0 4px; border: 0; border-radius: 4px; background: transparent; color: var(--text); font: inherit; caret-color: var(--text);
}
.proto-blocker-who :deep(input.md-input) { width: 100%; }
.proto-blocker-line input::placeholder, .proto-blocker-who :deep(input.md-input::placeholder) { color: var(--text-dimmer, var(--muted)); }
.proto-blocker-line input:focus-visible, .proto-blocker-who :deep(input.md-input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-blocker-who :deep(.party-input) { position: relative; }
.proto-blocker-who :deep(.party-input-list) { position: absolute; z-index: 5; top: calc(100% + 2px); left: 0; width: 20rem; }
.proto-blocker-reason { flex: 1 1 12rem; min-width: 10rem; }
.proto-blocker-since { width: 7.5rem; }
.proto-blocker-sep { color: var(--muted, var(--text-dim)); }
.proto-blocker-end { display: inline-grid; place-items: center; align-self: center; width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent; color: var(--text-dim, var(--muted)); cursor: pointer; }
@media (hover: hover) and (pointer: fine) { .proto-blocker-end:hover { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); } }
.proto-blocker-end:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-blocker-end:active { scale: var(--atlas-press); }
.proto-blocker-error { flex-basis: 100%; font-size: 13px; color: var(--error, #c53030); }
@media (pointer: coarse) { .proto-blocker-line input, .proto-blocker-who :deep(input.md-input), .proto-blocker-end { height: 32px; } }
@container proto-page (max-width: 560px) {
  .proto-blocker-who { max-width: none; flex: 1 1 100%; }
  .proto-blocker-reason { flex-basis: 100%; }
  .proto-blocker-sep.is-dash { display: none; }
}
</style>
