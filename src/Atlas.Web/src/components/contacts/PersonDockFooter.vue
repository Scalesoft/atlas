<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { personHref } from "../../contacts/personHref";
import { liveObjects, type LiveObjects } from "../../objects/liveObjects";
import { hideObjectDetail } from "../../objects/objectDetail";
import { isPlainNavigationClick } from "../../pageLinks";
import { plainTitle, type DetailRow } from "../../objects/relationsApi";
import type { InviteDraft } from "../settings/people/types";
import { personAccountSource, type PersonAccountSource } from "../settings/people/PersonAccount.vue";
import InviteAccountWizard from "../settings/people/InviteAccountWizard.vue";
import AppDialog from "../AppDialog.vue";
import AtlasIcon from "../AtlasIcon.vue";
import { Button } from "../ui/button";
import t from "../../i18n/components-objects";
import people from "../../i18n/settings-people";

defineOptions({ inheritAttrs: false });
/**
 * The person dock's fixed footer (WorkspaceSidePanel `footer` slot, shown by objectDetail.ts for a contact; docs/people-interaction-model.md
 * §3.4), at most two actions: „Otevřít profil“ (the person page › Přehled) for everyone, and for a wiki administrator „Spravovat účet“
 * (› Účet) for the contact of an account, or „Vytvořit účet“ for a contact without one: the invitation of Lidé (InviteAccountWizard) with the
 * contact's name, the new account linked to this contact in the same request, after which the contact is read again. The panel binds the
 * content's props to it too; it takes `row` only. `store` and `source` are replaced by tests and the gallery.
 */
const props = withDefaults(defineProps<{ row: DetailRow; store?: Pick<LiveObjects, "get" | "refresh">; source?: Pick<PersonAccountSource, "me" | "create"> }>(),
  { store: () => liveObjects, source: () => personAccountSource });
const admin = ref(false);
onMounted(async () => {
  // Without an answer the reader is no wiki administrator here: the footer keeps Otevřít profil only.
  try { admin.value = (await props.source.me()).isWikiAdmin; } catch { admin.value = false; }
});
const object = computed(() => props.store.get(props.row.id));
const account = computed(() => (object.value?.available ? (object.value.data?.directoryId as string | undefined) ?? null : undefined));
const name = computed(() => object.value?.title || plainTitle(props.row.title));
const creating = ref(false);
const create = (draft: InviteDraft, proof?: string | null) => props.source.create({ ...draft, contactId: props.row.id }, proof);
// The page shows the person in full: the dock beside it would only say the same twice. A new tab leaves this one as it is.
function leave(event: MouseEvent) {
  if (isPlainNavigationClick(event)) hideObjectDetail();
}
function created() {
  creating.value = false;
  void props.store.refresh(props.row.id);
}
</script>

<template>
  <div class="person-dock-footer" role="group" :aria-label="t.detail.personActions" data-person-dock-footer>
    <Button as="a" size="sm" :href="personHref(row.id, 'overview')" data-person-dock-profile @click="leave"><AtlasIcon name="user" :size="15" />{{ t.detail.openProfile }}</Button>
    <Transition name="person-dock-action" mode="out-in">
      <Button v-if="admin && account" as="a" size="sm" variant="outline" :href="personHref(row.id, 'account')" data-person-dock-account @click="leave">
        <AtlasIcon name="shield-check" :size="15" />{{ people.peek.openCard }}</Button>
      <Button v-else-if="admin && account === null" size="sm" variant="outline" type="button" data-person-dock-create @click="creating = true">
        <AtlasIcon name="plus" :size="15" />{{ people.peek.createAccount }}</Button>
    </Transition>
    <AppDialog :open="creating" :title="people.peek.createAccountOf(name)" @close="creating = false">
      <InviteAccountWizard v-if="creating" :submit="create" :initial="{ displayName: name }" @done="created" @cancel="creating = false" />
    </AppDialog>
  </div>
</template>

<style scoped>
.person-dock-footer { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.person-dock-footer a { text-decoration: none; }
/* The administrator's action comes once the reader and the contact are known: it fades in instead of appearing. */
.person-dock-action-enter-active { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.person-dock-action-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-in) both; }
</style>
