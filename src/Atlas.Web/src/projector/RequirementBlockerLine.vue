<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../components/AtlasIcon.vue";
import t from "../i18n/projector";
import PartyInput from "./PartyInput.vue";
import type { PartySuggest } from "./partySuggestions";
import type { Blocker } from "./requirementLines";
import { parseDate } from "./requirementModel";
import { partyName, unknownParty } from "./requirementSummary";

/**
 * The „Blokováno“ line of a blocked requirement (5.3, variant A): „Blokováno: kdo — co · od“, the label drawn. Who is one free field
 * (PartyInput: the directory offered, any text taken, R4), what is text, since a date. Tab walks the parts, Enter saves and leaves, Esc
 * returns what was there and leaves, leaving the line saves it; × („Odblokovat“) ends the blocker. Stored as today's history record
 * „25. 11. 2026 — Blokováno: kdo — co“ (R3, requirementLines.ts blockerRecord); `save` writes it. The same line under the heading
 * (Detail M) and in the blocker chip's panel (S).
 */
const props = defineProps<{ blocker: Blocker | null; today: string; suggest: PartySuggest; editable: boolean; autofocus?: boolean;
  /** The panel around it (openVuePopover): leaving the line closes it. */
  close?: () => void }>();
const emit = defineEmits<{ save: [blocker: Blocker]; unblock: []; leave: [how: "enter" | "escape" | "away"] }>();

const who = ref(""), contactId = ref(""), reason = ref(""), since = ref(""), sinceError = ref("");
const form = ref<HTMLFormElement>();
function load() {
  who.value = props.blocker?.who ?? ""; contactId.value = ""; reason.value = props.blocker?.reason ?? "";
  since.value = historyStampText({ date: props.blocker?.since || props.today }); sinceError.value = "";
}
load();
watch(() => props.blocker, load);
let done = false;
function save(how: "enter" | "away") {
  if (done) return true;
  const date = parseDate(since.value, props.today);
  if (date === null) { sinceError.value = t.lines.sinceRule; return false; }
  const next = { who: who.value.trim(), reason: reason.value.trim().replace(/\s+/g, " "), since: date || props.today };
  if (next.who !== (props.blocker?.who ?? "") || next.reason !== (props.blocker?.reason ?? "") || next.since !== props.blocker?.since) emit("save", next);
  done = true;
  emit("leave", how); props.close?.();
  setTimeout(() => { done = false; });
  return true;
}
function onKeydown(event: KeyboardEvent) {
  // Several fields and no submit button: the browser does not submit on Enter itself. A pick from the names list handled it already;
  // Enter on the × is the ×.
  if (event.key === "Enter" && !event.defaultPrevented && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); save("enter"); return; }
  if (event.key === "Escape" && !event.defaultPrevented) {
    event.preventDefault(); event.stopPropagation();
    load(); done = true; emit("leave", "escape"); props.close?.(); setTimeout(() => { done = false; });
  }
}
// Leaving the line by Tab or a click saves it, as text is kept when the caret leaves it.
// The window losing the keys (another application) is no leaving.
function onFocusout(event: FocusEvent) { if (!event.relatedTarget && !form.value?.ownerDocument.hasFocus()) return; if (!form.value?.contains(event.relatedTarget as Node | null)) save("away"); }
function unblock() { done = true; emit("unblock"); props.close?.(); setTimeout(() => { done = false; }); }
const focus = () => form.value?.querySelector<HTMLInputElement>("[data-requirement-party-input]")?.focus({ preventScroll: true });
onMounted(() => { if (props.autofocus) focus(); });
defineExpose({ focus });
</script>

<template>
  <form v-if="editable" ref="form" class="rq-blocker-line" :data-label="t.lines.blocked" :aria-label="t.lines.blockerQuestion" @submit.prevent="save('enter')" @keydown="onKeydown" @focusout="onFocusout">
    <span class="rq-blocker-who" :title="t.lines.whoBlocks">
      <PartyInput v-model="who" v-model:contact-id="contactId" :suggest="suggest" :placeholder="t.lines.whoBlocksPlaceholder" :label="t.lines.whoBlocks" />
    </span>
    <span class="rq-blocker-sep is-dash" aria-hidden="true">—</span>
    <input v-model="reason" class="rq-blocker-reason" maxlength="200" :placeholder="t.lines.whatBlocksPlaceholder" :aria-label="t.lines.whatBlocks" />
    <span class="rq-blocker-sep" aria-hidden="true">{{ t.lines.sinceWord }}</span>
    <input v-model="since" class="rq-blocker-since" :aria-label="t.lines.since" :aria-invalid="!!sinceError" :title="sinceError || t.lines.since" @input="sinceError = ''" />
    <button type="button" class="rq-blocker-end" :aria-label="t.lines.unblock" :title="t.lines.unblock" @mousedown.prevent @click="unblock"><AtlasIcon name="x" :size="13" /></button>
    <span v-if="sinceError" class="rq-blocker-error" role="alert">{{ sinceError }}</span>
  </form>
  <span v-else class="rq-blocker-line" :data-label="t.lines.blocked">
    <strong>{{ partyName(blocker?.who || unknownParty) }}</strong><template v-if="blocker?.reason"> — {{ blocker.reason }}</template>
    <span class="rq-blocker-sep"> {{ t.lines.sinceWord }} {{ historyStampText({ date: blocker?.since || today }) }}</span>
  </span>
</template>
