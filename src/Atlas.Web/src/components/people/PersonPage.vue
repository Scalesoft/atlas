<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { adminApi, type DirectoryUser } from "../../administration";
import { errorMessage } from "../../api";
import { contactTypeId, type ContactData } from "../../contacts/contactData";
import t from "../../i18n/people";
import { lazyComponent } from "../../lazyComponent";
import { liveObjects as liveStore, type LiveObjects } from "../../objects/liveObjects";
import { plainTitle } from "../../objects/relationsApi";
import { hideObjectDetail, openDetailId } from "../../objects/objectDetail";
import { spaceSettingsHash } from "../../settingsRoutes";
import { buildShellHash } from "../../shellRoute";
import { personHeading } from "../../settingsPlaces";
import AtlasIcon from "../AtlasIcon.vue";
import LoadingSkeleton from "../LoadingSkeleton.vue";
import ResultBanner from "../settings/ResultBanner.vue";
import EmptyState from "../settings/EmptyState.vue";
import ErrorState from "../settings/ErrorState.vue";
import SettingsList from "../settings/SettingsList.vue";
import SettingsListRow from "../settings/SettingsListRow.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsShell from "../settings/SettingsShell.vue";
import { managedSpaces, useSettingsContext } from "../settings/context";
import { useSettingsFlash } from "../settings/flash";
import { usePageSwap } from "../settings/pageSwap";
import type { SettingsNavGroup } from "../settings/types";
import { useSettingsRoute } from "../settings/useSettingsRoute";
import { Button } from "../ui/button";

const section = (loader: Parameters<typeof lazyComponent>[0]) => lazyComponent(loader, { loading: LoadingSkeleton });
const ContentDetail = section(() => import("../objects/ContentDetail.vue"));
const PersonKnowledge = section(() => import("../contacts/PersonKnowledge.vue"));
const PersonActivity = section(() => import("../contacts/PersonActivity.vue"));
const PersonMentions = section(() => import("./PersonMentions.vue"));
const PersonCard = section(() => import("../settings/people/PersonCard.vue"));

/**
 * The person page (`#/people/<contact>/<section>`, docs/people-interaction-model.md §3): everything about one person, in the
 * sections of a settings surface, for every reader. A role only adds sections; one the reader may not see is not listed.
 * Osoba (Přehled, Znalosti, Aktivita, Výskyty) is everyone's; Přístup and Účet are a wiki administrator's (the sections of the
 * former account card, PersonCard `embedded`), a space administrator gets Přístupy as links to the person in each space they
 * manage. One's own person is the profile (App.vue sends `#/people/<own contact>` there). The contact is the directory's live
 * object, so what the page edits is what every card of it shows; the account is the contact's `directoryId`.
 */
// `store` and `accountOf` are replaced by the gallery (no backend there).
const props = withDefaults(defineProps<{ contactId: string; store?: Pick<LiveObjects, "load" | "get">; accountOf?: (id: string) => Promise<DirectoryUser | undefined> }>(),
  { store: () => liveStore, accountOf: undefined });
const readAccount = (id: string) => (props.accountOf ? props.accountOf(id) : adminApi.users({ id }).then((users) => users[0]));
const liveObjects = props.store;
const router = useSettingsRoute();
const context = useSettingsContext();
const flash = useSettingsFlash();

const loading = ref(true);
const failed = ref("");
watch(() => props.contactId, async (id) => {
  loading.value = true;
  failed.value = "";
  try { await liveObjects.load(id); } catch (error) { failed.value = errorMessage(error); } finally { loading.value = false; }
}, { immediate: true });
// The page shows the person in full: a dock of the same person beside it (left open on the way here) would say it twice.
watch(() => props.contactId, (id) => { if (openDetailId() === id) hideObjectDetail(); }, { immediate: true });
const object = computed(() => liveObjects.get(props.contactId));
const contact = computed(() => (object.value?.available && object.value.data ? (object.value.data as unknown as ContactData) : undefined));
const accountId = computed(() => contact.value?.directoryId || undefined);
const name = computed(() => plainTitle(object.value?.title ?? "") || plainTitle(contact.value?.name ?? ""));
// The rail and the breadcrumb name the person (they are the shell's; the page's own heading is for assistive technology).
watch(name, (value) => { personHeading.value = value; }, { immediate: true });
onBeforeUnmount(() => { personHeading.value = ""; });
const subtitle = computed(() => (contact.value ? [contact.value.title, contact.value.organization].map((part) => plainTitle(part ?? "")).filter(Boolean).join(" · ") || (accountId.value ? undefined : t.page.external) : undefined));

// The account as Správa wiki knows it: only a wiki administrator reads it (the sections of the former card need it).
const account = ref<DirectoryUser>();
const accountError = ref("");
// An account the directory does not list (the placeholder author of restored content): nothing to manage, not a load that never ends.
const accountMissing = ref(false);
let accountRequest = 0;
async function loadAccount() {
  const current = ++accountRequest;
  accountError.value = "";
  accountMissing.value = false;
  if (!context.isWikiAdmin || !accountId.value) { account.value = undefined; return; }
  try {
    const found = await readAccount(accountId.value);
    if (current === accountRequest) { account.value = found; accountMissing.value = !found; }
  } catch (error) {
    if (current === accountRequest) accountError.value = errorMessage(error);
  }
}
watch(accountId, () => void loadAccount(), { immediate: true });
onBeforeUnmount(() => accountRequest++);

const spacesManaged = computed(() => (context.isWikiAdmin ? [] : managedSpaces(context)));
type Section = keyof typeof t.sections;
const icons: Record<Section, string> = { overview: "layout-dashboard", knowledge: "star", activity: "activity", mentions: "link", access: "key-round", groups: "users", tokens: "code-xml", account: "shield-check", audit: "scroll-text" };
const visible = computed<Section[]>(() => {
  const person: Section[] = accountId.value ? ["overview", "knowledge", "activity", "mentions"] : ["overview", "knowledge", "mentions"];
  if (!accountId.value) return person;
  if (context.isWikiAdmin) return [...person, "access", "groups", "tokens", "account", "audit"];
  return spacesManaged.value.length ? [...person, "access"] : person;
});
const groupOf: Record<Section, keyof typeof t.groups> = { overview: "person", knowledge: "person", activity: "person", mentions: "person", access: "access", groups: "access", tokens: "access", account: "account", audit: "account" };
const groups = computed<SettingsNavGroup[]>(() => (["person", "access", "account"] as const).map((group) => ({
  id: group,
  label: t.groups[group],
  items: visible.value.filter((item) => groupOf[item] === group).map((item) => ({ path: item, label: t.sections[item], icon: icons[item] })),
})).filter((group) => group.items.length));

const segments = computed(() => router.route.value.segments);
const current = computed(() => (segments.value[0] ?? "overview") as Section);
const known = computed(() => visible.value.includes(current.value));
const swap = usePageSwap(() => segments.value.join("/"));
const description = computed(() => (current.value in t.descriptions ? t.descriptions[current.value as keyof typeof t.descriptions] : undefined));
const row = computed(() => ({ id: props.contactId, typeId: contactTypeId, title: object.value?.title ?? "", spaceId: "" }));
function open(id: string, typeId: string) {
  if (typeId === "atlas.page") context.openPage(id);
  else if (typeId === "atlas.board") location.hash = buildShellHash({ view: "board", boardId: id });
}
</script>

<template>
  <SettingsShell :title="name || t.page.eyebrow" :eyebrow="t.page.eyebrow" :subtitle="subtitle" icon="account" :groups="groups" :nav-label="t.page.navLabel">
    <template v-if="flash.message.value" #notice>
      <ResultBanner :key="flash.message.value.key" :message="flash.message.value.text" :icon="flash.message.value.icon" @dismiss="flash.dismiss()" />
    </template>

    <LoadingSkeleton v-if="loading && !object" :rows="4" :label="t.page.loading" />
    <ErrorState v-else-if="failed && !object" :title="t.page.failedTitle" :text="failed" :busy="loading" @retry="liveObjects.load(contactId)" />
    <EmptyState v-else-if="!contact" icon="lock" :title="t.page.missingTitle" :text="t.page.missingText" />
    <!-- A section leaves with a fade while the next one rises in over it (settings.css, st-page), as in Správa wiki and the profile. -->
    <Transition v-else name="st-page" @before-enter="swap.beforeEnter" @before-leave="swap.beforeLeave">
      <PersonCard v-if="account && ['access', 'groups', 'tokens', 'account', 'audit'].includes(current) && known" :key="`card:${segments.join('/')}`" embedded
        :account="account" :part="segments[1] === 'new' ? 'new' : current" :current-user-id="context.userId" :reload="loadAccount" @saved="account = $event" />
      <SettingsPage v-else-if="known" :key="current" :title="t.sections[current]" :icon="icons[current]" :description="current === 'access' ? t.descriptions.spaceAccess : description" :data-person-section="current">
        <ContentDetail v-if="current === 'overview'" :row="row" tab="overview" :graph="false" page @open="open" />
        <PersonKnowledge v-else-if="current === 'knowledge'" :key="`${contactId}:knowledge`" :contact-id="contactId" :contact="contact" />
        <PersonActivity v-else-if="current === 'activity' && accountId" :key="accountId" :account-id="accountId" @open="context.openPage($event)" />
        <PersonMentions v-else-if="current === 'mentions'" :contact-id="contactId" @open="open" />
        <!-- A space administrator: the person's access is managed in each space's settings (ScopedPrincipalPage). -->
        <template v-else-if="current === 'access' && accountId">
          <SettingsList v-if="spacesManaged.length" :label="t.sections.access">
            <SettingsListRow v-for="space in spacesManaged" :key="space.id" title="" :data-person-space="space.id">
              <template #title><a class="st-link" :href="spaceSettingsHash(space.id, `access/people/${accountId}`)">{{ t.spaceAccess.open(space.name) }}</a></template>
            </SettingsListRow>
          </SettingsList>
          <EmptyState v-else compact icon="book" :title="t.spaceAccess.none" />
        </template>
        <ErrorState v-else-if="accountError" :title="t.page.failedTitle" :text="accountError" @retry="loadAccount" />
        <EmptyState v-else-if="accountMissing" compact icon="account" :title="t.page.accountMissingTitle" :text="t.page.accountMissingText" data-person-account-missing />
        <LoadingSkeleton v-else :rows="3" />
      </SettingsPage>
      <EmptyState v-else key="unknown" icon="compass" :title="t.page.unknownTitle" :text="t.page.unknownText">
        <Button as-child variant="outline"><a :href="router.href('overview')"><AtlasIcon name="back" :size="16" />{{ t.page.unknownAction }}</a></Button>
      </EmptyState>
    </Transition>
  </SettingsShell>
</template>
