<script setup lang="ts">
import { computed } from "vue";
import { accountPersonHref, personHref } from "../../contacts/personHref";
import { isPlainNavigationClick } from "../../pageLinks";

/**
 * A person's name (or avatar) wherever Atlas shows one (docs/people-interaction-model.md §4): a real link to the person page, so Ctrl or
 * the middle button opens it in a new tab, while a plain click opens the person dock beside the work (showPersonDetail). Give the contact
 * when the surface has it, else the account; without either the slot is plain text. `open` fires after a plain click, so a modal that
 * holds the name (Historie, Čtenost) closes and the dock is seen. Use it for a name that stands alone; a name inside a bigger link
 * (a change row, a notification) stays text.
 */
const props = defineProps<{ contactId?: string | null; accountId?: string | null; label?: string }>();
const emit = defineEmits<{ open: [] }>();
const href = computed(() => (props.contactId ? personHref(props.contactId) : props.accountId ? accountPersonHref(props.accountId) : undefined));
function open(event: MouseEvent) {
  if (!isPlainNavigationClick(event)) return;
  event.preventDefault();
  emit("open");
  const person = props.contactId ? { contactId: props.contactId } : { accountId: props.accountId! };
  // The dock's code loads with the first click, not with every list that names a person.
  void import("../../contacts/contactDock").then(dock => dock.showPersonDetail(person));
}
</script>

<template>
  <a v-if="href" class="person-link" :href="href" :aria-label="label" :title="label" data-person-link @click="open"><slot /></a>
  <slot v-else />
</template>

<style scoped>
.person-link { min-width: 0; border-radius: 4px; color: inherit; text-decoration: none; transition: color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) {
  .person-link:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
}
.person-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
