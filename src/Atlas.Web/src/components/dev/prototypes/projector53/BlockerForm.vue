<script setup lang="ts">
import { onMounted, ref } from "vue";
import PartyInput from "../../../../projector/PartyInput.vue";
import { suggestContacts, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3, the blocker's other way (variant B): what has to happen and who does it, which becomes a requirement of its own
 * under this one (data.ts addObstacle). Opened from the state menu's „Přidat překážku…“.
 */
defineProps<{ item: ProtoRequirement; today: string }>();
const emit = defineEmits<{ obstacle: [title: string, who: string, whoContactId: string]; close: [] }>();

const title = ref(""), who = ref(""), whoContactId = ref("");
const first = ref<HTMLInputElement>();
function submit() {
  if (!title.value.trim()) return;
  emit("obstacle", title.value.trim(), who.value.trim(), whoContactId.value);
  emit("close");
}
onMounted(() => first.value?.focus());
</script>

<template>
  <form class="md-context-fields proto-blocker" data-proto-obstacle-form @submit.prevent="submit">
    <label class="md-context-field md-context-field-wide">Co je potřeba udělat
      <input ref="first" v-model="title" class="md-input" maxlength="200" placeholder="Například Schválit texty souhlasů" />
    </label>
    <label class="md-context-field md-context-field-wide">Kdo to udělá
      <PartyInput v-model="who" v-model:contact-id="whoContactId" :suggest="suggestContacts" placeholder="Osoba nebo organizace" label="Kdo to udělá" />
    </label>
    <p class="md-context-field-wide proto-blocker-hint">Vznikne vnořený požadavek „čeká na vstup“. Až bude hotový, blokace skončí sama.</p>
    <div class="md-context-field-wide proto-blocker-actions">
      <button type="button" class="md-btn" @click="emit('close')">Zrušit</button>
      <button type="submit" class="md-btn-primary">Přidat překážku</button>
    </div>
  </form>
</template>

<style scoped>
.proto-blocker { width: min(26rem, calc(100vw - 48px)); }
.proto-blocker-actions { display: flex; justify-content: flex-end; gap: 8px; }
.proto-blocker-hint { margin: 0; font-size: 12px; color: var(--text-dim, var(--muted)); }
</style>
