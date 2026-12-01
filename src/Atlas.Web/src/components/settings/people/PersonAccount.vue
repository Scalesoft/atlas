<script lang="ts">
import { api, type User } from "../../../api";
import { adminApi, type DirectoryUser, type Invitation } from "../../../administration";
import { accessApi } from "../../../accessApi";
import type { PrincipalAccess } from "../access/accessModel";
import type { InviteDraft } from "./types";

/** What the part reads and writes; the gallery and tests pass their own. */
export interface PersonAccountSource {
  me: () => Promise<Pick<User, "id" | "isWikiAdmin">>;
  account: (id: string) => Promise<DirectoryUser | undefined>;
  principal: (id: string) => Promise<PrincipalAccess>;
  create: (draft: InviteDraft & { contactId: string }, proof?: string | null) => Promise<Invitation>;
}
/** The live endpoints; the person dock's footer (PersonDockFooter) makes an account through the same `create`. */
export const personAccountSource: PersonAccountSource = {
  me: () => api<User>("/auth/me"),
  account: id => adminApi.users({ id }).then(users => users[0]),
  principal: id => accessApi.principal("user", id),
  create: (draft, proof) => adminApi.createUser(draft, proof),
};
</script>

<script setup lang="ts">
import { locale } from "../../../i18n";
import t from "../../../i18n/settings-people";
import ui from "../../../i18n/contacts-ui";
import pt from "../../../i18n/people";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import AtlasIcon from "../../AtlasIcon.vue";
import PersonMoreLink from "../../contacts/PersonMoreLink.vue";
import { disclosureHooks } from "../disclosure";
import { errorMessage } from "../../../api";
import { formatDateTime } from "../../../formatDate";
import LoadingNote from "../LoadingNote.vue";
import StatusBadge from "../StatusBadge.vue";
import AccountStatusBadge from "./AccountStatusBadge.vue";
import { accountSourceLabels, wikiAdminLabel } from "./accountStatus";

/**
 * Účet, the wiki administrator's part of the person dock's Přehled (ContentDetail; docs/people-interaction-model.md §3.4): the account of
 * the contact (`accountId`, its directoryId) in two lines, read only: its name and source, its state, Správce wiki with the Hub group it
 * comes from, and the last sign-in. Its groups and spaces are on the person page (Přístupy, Skupiny), reached by „Vše →“ (`more`) or the
 * dock's „Spravovat účet“; a contact without an account says so, and the dock's footer offers „Vytvořit účet“. Anyone but a wiki
 * administrator sees nothing and the admin endpoints are not asked (they refuse anyone else anyway).
 */
const props = withDefaults(defineProps<{ accountId?: string; more?: string; source?: PersonAccountSource }>(),
  { accountId: undefined, more: undefined, source: () => personAccountSource });
const me = ref<Pick<User, "id" | "isWikiAdmin">>();
const account = ref<DirectoryUser>();
const access = ref<PrincipalAccess>();
const error = ref("");
let request = 0;
async function load() {
  const current = ++request;
  account.value = undefined; access.value = undefined; error.value = "";
  try {
    me.value ??= await props.source.me();
    if (current !== request || !me.value.isWikiAdmin || !props.accountId) return;
    account.value = await props.source.account(props.accountId);
    const next = await props.source.principal(props.accountId);
    if (current === request) access.value = next;
  } catch (failure) {
    if (current === request) error.value = errorMessage(failure);
  }
}
watch(() => props.accountId, load, { immediate: true });
onBeforeUnmount(() => request++);

const adminLabel = computed(() => (account.value ? wikiAdminLabel(account.value, access.value?.principal) : undefined));
// The loading note keeps `min-height: 20px`, which would hold its box open for the whole fold and drop the card by its height at the end.
const loadingHooks = {
  ...disclosureHooks,
  onLeave(element: Element, done: () => void) {
    (element as HTMLElement).style.minHeight = "0";
    disclosureHooks.onLeave(element, done);
  },
};
</script>

<template>
  <section v-if="me?.isWikiAdmin" class="person-peek" :aria-label="t.peek.title" data-person-account>
    <header class="person-peek-heading"><h4>{{ t.peek.title }}</h4><PersonMoreLink v-if="more && accountId" :href="more" :label="ui.more.account" /></header>
    <p v-if="!accountId" class="person-peek-empty">{{ t.peek.noAccount }}</p>
    <template v-else>
      <template v-if="account">
        <p class="person-peek-meta">{{ account.username }} · {{ accountSourceLabels[account.source].label.toLocaleLowerCase(locale) }}</p>
        <div class="person-peek-badges">
          <AccountStatusBadge :account="account" size="sm" />
          <StatusBadge v-if="adminLabel" tone="accent" icon="shield-check" :label="adminLabel" size="sm" data-person-account-admin />
          <StatusBadge v-if="account.id === me.id" tone="info" icon="account" :label="t.peek.you" size="sm" />
        </div>
      </template>
      <!-- An account Lidé does not list (the placeholder author of restored content): say so instead of an empty block. -->
      <p v-else-if="access" class="person-peek-empty" data-person-account-unlisted>{{ pt.page.accountMissingText }}</p>
      <!-- What loads last unfolds under the header (height and opacity) instead of making the card grow in one frame. -->
      <Transition :css="false" v-bind="loadingHooks"><LoadingNote v-if="!access && !error" :label="t.common.loadingAccess" /></Transition>
      <p v-if="error" class="person-peek-error" role="alert"><AtlasIcon name="triangle-alert" :size="15" />{{ error }}</p>
      <Transition :css="false" v-bind="disclosureHooks">
        <p v-if="access?.principal.lastSignInAt" class="person-peek-meta">{{ t.peek.lastSignIn(formatDateTime(access.principal.lastSignInAt)) }}</p>
      </Transition>
    </template>
  </section>
</template>

<style scoped>
.person-peek > * { flex-shrink: 0; min-width: 0; }
/* A column and not a grid: a note that unfolds under the header (disclosureHooks) takes its gap with it, a grid track cannot. */
.person-peek { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding-top: 12px; border-top: 1px solid var(--st-line-soft, var(--line)); }
.person-peek-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.person-peek-heading h4 { margin: 0; color: var(--muted); font-size: 13px; font-weight: 600; }
.person-peek-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.person-peek-meta, .person-peek-empty { margin: 0; color: var(--muted); font-size: 12.5px; }
.person-peek-error { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--error); font-size: 12.5px; }
</style>
