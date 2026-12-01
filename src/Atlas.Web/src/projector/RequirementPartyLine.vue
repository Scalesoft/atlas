<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import t from "../i18n/projector";
import PartyInput from "./PartyInput.vue";
import type { PartySuggest } from "./partySuggestions";
import { partyName, unknownParty } from "./requirementSummary";

/**
 * „Kdo“ as a line of a requirement (5.3): the field's name drawn (`label`: „Kdo“, „Od koho“, „Komu“, „Na koho čekáme“, requirementSummary
 * partyLabel), so it cannot be deleted as a note „Kdo: …“ could, then the party field (PartyInput: the directory offered, any text taken,
 * R4). Enter saves and leaves, Esc returns what was there and leaves, leaving the line saves it. The same line under the heading (Detail M)
 * and in the kind chip's panel (S). The party stays the heading's attribute (`party`, `partyContactId`); `save` writes it.
 */
const props = defineProps<{ label: string; party: string; contactId: string; suggest: PartySuggest; editable: boolean; autofocus?: boolean;
  /** The panel around it (openVuePopover): leaving the line closes it. */
  close?: () => void }>();
const emit = defineEmits<{ save: [party: string, contactId: string]; leave: [how: "enter" | "escape" | "away"] }>();

const party = ref(""), contactId = ref("");
const form = ref<HTMLFormElement>();
function load() { party.value = props.party; contactId.value = props.contactId; }
load();
watch(() => [props.party, props.contactId], load);
let done = false;
function finish(how: "enter" | "escape" | "away") {
  if (done) return;
  done = true;
  if (how !== "escape") emit("save", party.value.trim(), party.value.trim() ? contactId.value : "");
  emit("leave", how); props.close?.();
  setTimeout(() => { done = false; });
}
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  event.preventDefault(); event.stopPropagation();
  load();
  finish("escape");
}
// The window losing the keys (another application) is no leaving.
function onFocusout(event: FocusEvent) { if (!event.relatedTarget && !form.value?.ownerDocument.hasFocus()) return; if (!form.value?.contains(event.relatedTarget as Node | null)) finish("away"); }
const focus = () => form.value?.querySelector<HTMLInputElement>("[data-requirement-party-input]")?.focus({ preventScroll: true });
onMounted(() => { if (props.autofocus) focus(); });
defineExpose({ focus });
</script>

<template>
  <!-- One field: the browser submits on Enter itself (PartyInput takes a highlighted name first). -->
  <form v-if="editable" ref="form" class="rq-party-line" :data-label="label" :aria-label="label" @submit.prevent="finish('enter')" @keydown="onKeydown" @focusout="onFocusout">
    <PartyInput v-model="party" v-model:contact-id="contactId" :suggest="suggest" :placeholder="t.lines.partyPlaceholder" :label="label" />
  </form>
  <span v-else class="rq-party-line" :data-label="label"><span class="rq-party-name">{{ partyName(party || unknownParty) }}</span></span>
</template>
