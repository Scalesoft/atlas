<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import PartyInput from "../../../../projector/PartyInput.vue";
import { partyLabel, partyName, unknownParty } from "../../../../projector/requirementSummary";
import { suggestContacts, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3, „Kdo“ as a line of the requirement: the field's name is drawn („Kdo“, „Od koho“, „Komu“, „Na koho čekáme“; it cannot be deleted, unlike
 * today's note „Kdo: …“), after it the party field (a person or organisation of the directory, or any text). Enter saves and leaves,
 * Esc returns what was there, leaving the line saves it. The same line sits under the heading in Detail M and in the chip's panel in S.
 */
const props = defineProps<{ item: ProtoRequirement; editable: boolean; autofocus?: boolean }>();
const emit = defineEmits<{ save: [party: string, contactId: string]; leave: [] }>();

// The product's field name: „Kdo“, „Od koho“, „Komu“, and „Na koho čekáme“ while it waits for input.
const label = computed(() => partyLabel(props.item.direction, props.item.state));
const party = ref(""), contactId = ref("");
const form = ref<HTMLFormElement>();
function load() { party.value = props.item.party; contactId.value = props.item.partyContactId; }
load();
watch(() => [props.item.party, props.item.partyContactId], load);
function save(leave = false) {
  emit("save", party.value.trim(), contactId.value);
  if (leave) { (document.activeElement as HTMLElement | null)?.blur(); emit("leave"); }
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); load(); (document.activeElement as HTMLElement | null)?.blur(); emit("leave"); }
}
function onFocusout(event: FocusEvent) { if (!form.value?.contains(event.relatedTarget as Node | null)) { save(); emit("leave"); } }
onMounted(() => { if (props.autofocus) form.value?.querySelector<HTMLInputElement>("[data-requirement-party-input]")?.focus(); });
watch(() => props.autofocus, focus => { if (focus) form.value?.querySelector<HTMLInputElement>("[data-requirement-party-input]")?.focus(); });
</script>

<template>
  <!-- One field: the browser submits on Enter itself (PartyInput takes a highlighted name first). -->
  <form ref="form" class="proto-party-line" :data-label="label" :aria-label="label" @submit.prevent="save(true)" @keydown="onKeydown" @focusout="onFocusout">
    <PartyInput v-if="editable" v-model="party" v-model:contact-id="contactId" :suggest="suggestContacts" placeholder="osoba nebo organizace" :label="label" />
    <strong v-else>{{ partyName(party || unknownParty) }}</strong>
  </form>
</template>

<style scoped>
/* Drawn as today's „Závislosti:“ (requirementHeading.css): the smaller muted label, then the name as the paragraph's text. */
.proto-party-line { display: flex; align-items: baseline; gap: 4px; margin: 6px 0 0; font-size: 1rem; line-height: 1.7; color: var(--muted, var(--text-dim)); }
.proto-party-line::before { content: attr(data-label) ":"; padding-right: 2px; font-size: .8125rem; pointer-events: none; user-select: none; }
.proto-party-line :deep(.party-input) { position: relative; width: min(18rem, 100%); }
.proto-party-line :deep(input.md-input) {
  width: 100%; height: 1.7em; padding: 0 4px; border: 0; border-radius: 4px; background: transparent; color: var(--text); font: inherit; caret-color: var(--text);
}
.proto-party-line :deep(input.md-input::placeholder) { color: var(--text-dimmer, var(--muted)); }
.proto-party-line :deep(input.md-input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-party-line :deep(.party-input-list) { position: absolute; z-index: 5; top: calc(100% + 2px); left: 0; width: 20rem; }
@media (pointer: coarse) { .proto-party-line :deep(input.md-input) { height: 32px; } }
</style>
