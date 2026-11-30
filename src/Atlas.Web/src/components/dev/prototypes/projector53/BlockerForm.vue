<script setup lang="ts">
import { onMounted, ref } from "vue";
import PartyInput from "../../../../projector/PartyInput.vue";
import { parseDate } from "../../../../projector/requirementModel";
import { historyStampText } from "@atlas/markdown/core";
import { suggestContacts, type Blocker, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3, the blocker as fields. Variant A („fields“): why, who blocks (a person or organisation of the directory, PartyInput)
 * and since when, stored on the requirement; „Odblokovat“ returns the state it had. Variant B („obstacle“): what has to happen and who
 * does it, which becomes a requirement of its own under this one. No free-text heading the user could delete.
 */
const props = defineProps<{ item: ProtoRequirement; variant: "fields" | "obstacle"; today: string }>();
const emit = defineEmits<{ save: [blocker: Blocker]; unblock: []; obstacle: [title: string, who: string, whoContactId: string]; close: [] }>();

const reason = ref(props.item.blocker?.reason ?? "");
const who = ref(props.item.blocker?.who ?? "");
const whoContactId = ref(props.item.blocker?.whoContactId ?? "");
const since = ref(historyStampText({ date: props.item.blocker?.since || props.today }));
const sinceError = ref("");
const first = ref<HTMLInputElement>();
const blocked = props.item.state === "blocked" && !!props.item.blocker;

function submit() {
  if (props.variant === "obstacle") {
    if (!reason.value.trim()) return;
    emit("obstacle", reason.value.trim(), who.value.trim(), whoContactId.value);
    emit("close");
    return;
  }
  const date = parseDate(since.value, props.today);
  if (date === null) { sinceError.value = "Datum zadejte jako den. měsíc. rok, třeba 25. 11. 2026."; return; }
  emit("save", { reason: reason.value.trim(), who: who.value.trim(), whoContactId: whoContactId.value, since: date || props.today });
  emit("close");
}
onMounted(() => first.value?.focus());
</script>

<template>
  <form class="md-context-fields proto-blocker" data-proto-blocker-form @submit.prevent="submit">
    <label class="md-context-field md-context-field-wide">{{ variant === 'obstacle' ? 'Co je potřeba udělat' : 'Co blokuje' }}
      <input ref="first" v-model="reason" class="md-input" maxlength="200" :placeholder="variant === 'obstacle' ? 'Například Schválit texty souhlasů' : 'Například Chybí schválené šablony'" />
    </label>
    <label class="md-context-field" :class="{ 'md-context-field-wide': variant === 'obstacle' }">{{ variant === 'obstacle' ? 'Kdo to udělá' : 'Kdo blokuje' }}
      <PartyInput v-model="who" v-model:contact-id="whoContactId" :suggest="suggestContacts" placeholder="Osoba nebo organizace" :label="variant === 'obstacle' ? 'Kdo to udělá' : 'Kdo blokuje'" />
    </label>
    <label v-if="variant === 'fields'" class="md-context-field">Blokováno od
      <input v-model="since" class="md-input" :aria-invalid="!!sinceError" @input="sinceError = ''" />
      <span v-if="sinceError" class="proto-blocker-error" role="alert">{{ sinceError }}</span>
    </label>
    <p v-if="variant === 'obstacle'" class="md-context-field-wide proto-blocker-hint">Vznikne vnořený požadavek „čeká na vstup“. Až bude hotový, blokace skončí sama.</p>
    <div class="md-context-field-wide proto-blocker-actions">
      <button v-if="blocked && variant === 'fields'" type="button" class="md-btn" @click="emit('unblock'); emit('close')">Odblokovat</button>
      <span class="proto-blocker-spacer" />
      <button type="button" class="md-btn" @click="emit('close')">Zrušit</button>
      <button type="submit" class="md-btn-primary">{{ variant === 'obstacle' ? 'Přidat překážku' : blocked ? 'Uložit' : 'Blokovat' }}</button>
    </div>
  </form>
</template>

<style scoped>
/* Its own room decides: two fields side by side where they fit, one under the other in a phone's popover. */
.proto-blocker { width: min(26rem, calc(100vw - 48px)); grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); }
.proto-blocker-actions { display: flex; gap: 8px; align-items: center; }
.proto-blocker-spacer { flex: 1; }
.proto-blocker-hint { margin: 0; font-size: 12px; color: var(--text-dim, var(--muted)); }
.proto-blocker-error { color: var(--error, #c53030); }</style>
