<script setup lang="ts">
import { onMounted, ref } from "vue";
import t from "../../i18n/projector";
import tk from "../../i18n/projector-kanban";
import PartyInput from "../PartyInput.vue";
import type { PartySuggest } from "../partySuggestions";
import { blockerRecord } from "../requirementKanban";

/**
 * The question a card moved into „Blokováno“ asks (owner's decision 5), in the editor's panel at its state chip: who blocks (a name of
 * the directory or text) and what. Enter saves the record „Blokováno: kdo — co“ (the PM's „Blokuje…“ writes the same); Esc closes the
 * panel, which takes the move back (the board decides, RequirementKanban.vue). The requirement lines of 5.3 read the same record.
 */
const props = defineProps<{ suggest: PartySuggest; save: (record: string) => void; close: () => void }>();
const who = ref(""), contactId = ref(""), reason = ref("");
const form = ref<HTMLFormElement>();
onMounted(() => form.value?.querySelector<HTMLInputElement>("input")?.focus());
function submit() {
  props.save(blockerRecord(who.value, reason.value));
  props.close();
}
</script>

<template>
  <form ref="form" class="md-context-fields kb-blocker" data-md-apply data-kanban-blocker @submit.prevent="submit">
    <label class="md-context-field md-context-field-wide">{{ tk.blockerWho }}
      <PartyInput v-model="who" v-model:contact-id="contactId" :suggest="suggest" :label="tk.blockerWho" :placeholder="t.stateMenu.partyExample" />
    </label>
    <label class="md-context-field md-context-field-wide">{{ tk.blockerReason }}
      <input v-model="reason" class="md-input" maxlength="200" data-kanban-blocker-reason />
    </label>
    <div class="md-context-field-wide requirement-actions">
      <small class="kb-blocker-hint">{{ tk.blockerHint }}</small>
      <button type="submit" class="md-btn-primary">{{ t.stateMenu.save }}</button>
    </div>
  </form>
</template>

<style scoped>
.kb-blocker { min-width: min(22rem, calc(100vw - 48px)); }
.kb-blocker-hint { margin-right: auto; color: var(--muted, var(--text-dim)); }
</style>
