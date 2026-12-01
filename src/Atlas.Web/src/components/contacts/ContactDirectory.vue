<script setup lang="ts">
import t from "../../i18n/contacts-ui";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { errorMessage } from "../../api";
import { contactData, contactTypeId, duplicateContactId, type ContactData, type ContactPatch } from "../../contacts/contactData";
import { emptyContactForm, validateContactForm, type ContactFormErrors } from "../../contacts/contactForm";
import { createDebouncedLookup } from "../../lib/debouncedLookup";
import { liveObjects as defaultStore, type LiveObjects } from "../../objects/liveObjects";
import { placesText, usageApi, type UsageApi } from "../../objects/relationsApi";
import { objectApi, type ObjectApi, type ObjectList } from "../../objects/objectApi";
import AtlasIcon from "../AtlasIcon.vue";
import type { ActionMenuItem } from "../ActionMenu.vue";
import RowActionsMenu from "../RowActionsMenu.vue";
import LoadingSkeleton from "../LoadingSkeleton.vue";
import ConfirmDialog from "../settings/ConfirmDialog.vue";
import UsagePanel from "../objects/UsagePanel.vue";
import EmptyState from "../settings/EmptyState.vue";
import ErrorState from "../settings/ErrorState.vue";
import InlineReveal from "../settings/InlineReveal.vue";
import SearchField from "../settings/SearchField.vue";
import { useSearchKeys } from "../../lib/searchKeys";
import { useToast } from "../../composables/useToast";
import { rowKeys } from "../../keyboard/navigation";
import { leaveInPlace } from "../library/leaveInPlace";
import { Button } from "../ui/button";
import ContactCard from "./ContactCard.vue";
import { uploadContactPhoto } from "../../contacts/contactPhoto";
import ContactForm from "./ContactForm.vue";
import ContactTrash from "./ContactTrash.vue";
import ContactDuplicates from "./ContactDuplicates.vue";
import PeopleResults from "./PeopleResults.vue";
import SkillClusters from "./SkillClusters.vue";
import FilterMenu from "../settings/FilterMenu.vue";
import knowledge from "../../i18n/knowledge";
import { useTopicCategories } from "../../contacts/knowledge";
import { showTopicDock } from "../../contacts/topicDock";
import { skillApi as defaultSkills, type PeopleResult, type PersonMatch, type SkillApi, type SkillMap } from "../../contacts/skillApi";
import type { ContactApi } from "../../contacts/contactApi";
import "../settings/settings.css";
import LoadMoreButton from "../LoadMoreButton.vue";
import { showContactDetail } from "../../contacts/contactDock";
import { personHref } from "../../contacts/personHref";
import { isPlainNavigationClick } from "../../pageLinks";

/**
 * Knihovna → Lidé (5.3 plan §4.2; Kontakty before): one field „Hledat podle znalostí“ and no views. Empty, it shows the knowledge clusters by
 * category (SkillClusters); a topic (a name, an alias, a Czech form, a product beside it, „expert“, by meaning) shows the people who know it,
 * exact ones before related ones (PeopleResults, filters Úroveň and Organizace), a person opening the person dock with why they match; a
 * name, function or organization shows the directory below. The directory (objects spec §2.3) is the wiki's contacts. Every contact once, whether a page or a board shows it or
 * not; found by any of its fields, newest change first, 50 at a time. Who may add a contact (a WikiAdmin, anyone who writes in a
 * space) adds one with the contact form revealed under the toolbar (InlineReveal) and edits a row's fields in place (ContactCard) after F2 or
 * its menu's „Upravit“, until the keyboard leaves the row (or in the person dock);
 * an address the directory has already brings up that contact instead. Moving a contact to the trash asks first when it is used (it
 * leaves every board that shows it too); one nobody uses goes at once, both with the toast „Kontakt … je v koši“ whose Zpět restores
 * it. Typing preselects the first contact (`data-first`) and Enter opens it in the person dock; the first Esc empties the
 * search. Rows rise in staggered, a trashed one fades out; the rows are the tab's live objects (liveObjects),
 * so what a board changes shows here and the other way round. Koš (for who may add contacts) swaps the directory for its trash
 * (ContactTrash) and back, focus on the Koš button again; Možné duplicity (ContactDuplicates) the same way, for merging two contacts
 * of one person. A row is a link to the person page (Ctrl or the middle button: a new tab) that a plain click or Enter opens in the person
 * dock (contactDock.ts; docs/people-interaction-model.md §4); ↑/↓ walk the rows, F2 edits, Delete moves to the trash (RowActionsMenu).
 * `source`, `store` and `contacts` are replaced by the gallery.
 */
const props = defineProps<{ source?: Pick<ObjectApi, "list" | "create" | "trash" | "trashList" | "restore" | "purge">; store?: LiveObjects; contacts?: Pick<ContactApi, "duplicates" | "merge" | "accountSuggestions" | "resolveAccount">; usage?: Pick<UsageApi, "count">;
  /** The search from the address (`#/library/people?q=C%23`: who knows a topic). */ initialQuery?: string; skills?: Pick<SkillApi, "people" | "map" | "categories">;
  /** The reader's account: their own card is theirs to edit even where they create no contacts (people model 5.3.2). */ userId?: string }>();
const toaster = useToast();
const source = computed(() => props.source ?? objectApi);
const store = computed(() => props.store ?? defaultStore);

const query = ref("");
const skills = computed(() => props.skills ?? defaultSkills);
useTopicCategories(skills.value);
/** The knowledge clusters of the empty search, loaded once. */
const map = ref<SkillMap | null>(null);
/** What the search names by knowledge; with a topic its people replace the directory's rows. */
const people = ref<PeopleResult | null>(null), searchingPeople = ref(false);
const minLevel = ref(""), organization = ref("");
const topicResult = computed(() => (query.value.trim() && people.value?.topic ? people.value : null));
const levelOptions = computed(() => [{ value: "", label: knowledge.anyLevel }, ...[2, 3, 4, 5].map(level => ({ value: String(level), label: knowledge.levelAtLeast(level) }))]);
const organizationOptions = computed(() => [{ value: "", label: knowledge.anyOrganization },
  ...(people.value?.organizations ?? []).map(facet => ({ value: facet.value, label: `${facet.value} (${facet.count})` }))]);
/** The one preselected result of the whole screen: the first exact person, else the first related one. */
const firstPerson = computed<PersonMatch | undefined>(() => topicResult.value?.exact[0] ?? topicResult.value?.related[0]);
const peopleLookup = createDebouncedLookup<PeopleResult | null>({
  find: async (text, signal) => {
    try { return await skills.value.people({ q: text.trim(), minLevel: Number(minLevel.value) || undefined, organization: organization.value || undefined, limit: 50 }, signal); }
    catch (failure) { if (signal.aborted) throw failure; return null; }
  },
  onResult: result => { people.value = result; searchingPeople.value = false; },
  empty: () => null,
  delayMs: 200,
  minLength: 1,
});
watch([query, minLevel, organization], ([text]) => { searchingPeople.value = !!text.trim(); peopleLookup.update(text); });
const openPerson = (match: PersonMatch) => showContactDetail(match.contactId, store.value, { match });
const ids = ref<string[]>([]);
const total = ref(0), page = ref(1), canCreate = ref(false);
const loading = ref(true), loaded = ref(false), error = ref("");
const creating = ref(false), saving = ref(false);
const form = ref(emptyContactForm());
const errors = ref<ContactFormErrors>({});
const note = ref("");
const highlighted = ref("");
const used = ref(0);
const trashing = ref<string | null>(null), trashBusy = ref(false), trashError = ref("");
const trashOpen = ref(false), duplicatesOpen = ref(false);
const restored = ref(false);

function show(list: ObjectList, more: boolean) {
  // The list says whether the reader writes contacts at all; their own card they always do (the server's rule, ContactObjectType).
  const own = (item: ObjectList["items"][number]) => !!props.userId && item.data?.directoryId === props.userId;
  for (const item of list.items) store.value.seed({ id: item.id, typeId: item.typeId, version: item.version, title: item.title, data: item.data, canEdit: list.canCreate || own(item), available: true });
  ids.value = more ? [...new Set([...ids.value, ...list.items.map(item => item.id)])] : list.items.map(item => item.id);
  total.value = list.total; page.value = list.page; canCreate.value = list.canCreate;
}
const lookup = createDebouncedLookup<ObjectList | null>({
  find: async (text, signal) => {
    try {
      const list = await source.value.list({ type: contactTypeId, scope: "wiki", q: text.trim() }, signal);
      error.value = "";
      return list;
    } catch (failure) {
      if (signal.aborted) throw failure;
      error.value = errorMessage(failure);
      return null;
    }
  },
  onResult: list => { if (list) show(list, false); loading.value = false; loaded.value = true; },
  empty: () => null,
  delayMs: 250,
  minLength: 0,
});
let typed = false;
watch(query, text => { typed = true; loading.value = true; lookup.update(text); });
// The address's search (`#/library/people?q=`) is typed in for the reader, now and when the address changes.
watch(() => props.initialQuery, text => { if (text) query.value = text; }, { immediate: true });
const root = ref<HTMLElement>();
// The whole directory at once, without the typing delay; what is typed meanwhile wins.
onMounted(async () => {
  // Arrived by G, pak C (focus on the page's heading or nowhere): the search takes the typing (PR-10). The directory loads after the
  // app has landed the focus, so it does it itself; a tab clicked keeps its focus.
  const active = document.activeElement;
  if (!active || active === document.body || active.matches("h1")) root.value?.querySelector<HTMLInputElement>("input[data-contact-search]")?.focus({ preventScroll: true });
  void skills.value.map().then(result => { map.value = result; }).catch(() => { map.value = { categories: [], clusters: [] }; });
  try { const list = await source.value.list({ type: contactTypeId, scope: "wiki" }); if (!typed) show(list, false); }
  catch (failure) { if (!typed) error.value = errorMessage(failure); }
  finally { if (!typed) { loading.value = false; loaded.value = true; } }
});
onBeforeUnmount(() => { lookup.cancel(); peopleLookup.cancel(); });

async function more() {
  loading.value = true;
  try { show(await source.value.list({ type: contactTypeId, scope: "wiki", q: query.value.trim(), page: page.value + 1 }), true); error.value = ""; }
  catch (failure) { error.value = errorMessage(failure); }
  finally { loading.value = false; }
}

const rows = computed(() => ids.value.flatMap(id => { const object = store.value.get(id); return object?.available && object.data ? [{ id, object, contact: object.data as unknown as ContactData }] : []; }));
/** The contact Enter takes once something is typed: the first one shown, marked `data-first`. */
const first = computed(() => (query.value.trim() ? rows.value[0] : undefined));
/** Taking a contact is opening it, as its row does: the person dock. */
function openFirst() {
  if (topicResult.value) { if (firstPerson.value) void openPerson(firstPerson.value); return !!firstPerson.value; }
  if (!first.value) return false;
  void showContactDetail(first.value.id, store.value);
}
// Enter takes the first contact (one typed while the list still loads waits for it); the first Esc empties the search (P3, P8). Tab goes on to the cards.
const keys = useSearchKeys({ text: () => query.value, clear: () => { query.value = ""; }, waiting: () => loading.value || searchingPeople.value, tab: false, take: openFirst });
/** ↓ in the search goes to the first contact shown (keyboard pass); the rest is every search's. */
function searchKeys(event: KeyboardEvent) {
  if (keys.onKeydown(event) || event.key !== "ArrowDown") return;
  const directory = (event.currentTarget as HTMLElement).closest(".contact-directory");
  if (!directory?.querySelector("[data-contact-row]")) return;
  event.preventDefault();
  // Not focusFirst: the row marked `data-first` is the li, which takes no focus; the keyboard goes to its first control.
  directory.querySelector<HTMLElement>('[data-contact-row] [tabindex="0"], [data-contact-row] a[href], [data-contact-row] button')?.focus();
}

async function create() {
  note.value = "";
  const { normalizeContact } = await import("@atlas/markdown/plugins/contacts");
  const result = validateContactForm(form.value, normalizeContact);
  errors.value = result.errors;
  if (!result.contact) return;
  saving.value = true;
  try {
    const created = await source.value.create(contactTypeId, "wiki", { ...contactData(result.contact) });
    store.value.seed({ id: created.id, typeId: created.typeId, version: created.version, title: created.title, data: created.data, canEdit: created.canEdit, available: true });
    reveal(created.id);
    form.value = emptyContactForm();
    creating.value = false;
  } catch (failure) {
    const existing = duplicateContactId(failure);
    if (!existing) { note.value = errorMessage(failure); return; }
    // The directory has the person already: that contact comes up instead of a second one.
    await store.value.load(existing);
    reveal(existing);
    note.value = t.directory.duplicateEmail;
  } finally {
    saving.value = false;
  }
}
function reveal(id: string) {
  ids.value = [id, ...ids.value.filter(other => other !== id)];
  highlighted.value = id;
}

async function change(id: string, patch: ContactPatch) {
  note.value = "";
  try { await store.value.edit(id, patch); }
  catch (failure) { note.value = errorMessage(failure); }
}

/** „Co s tím jde dělat“ of a contact's row (P2): editing it in place (F2) and its trash button. */
const rowActions: ActionMenuItem[] = [{ id: "edit", label: t.directory.edit, icon: "pencil", shortcut: "F2" }, { id: "trash", label: t.directory.delete, icon: "trash", shortcut: "Delete", destructive: true, group: "trash" }];
/** The row whose card is being edited in place; the others are links to the person. */
const editingRow = ref<string | null>(null);
async function rowAction(id: string, action: string) {
  if (action === "trash") { void askTrash(id); return; }
  editingRow.value = id;
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-contact-row="${CSS.escape(id)}"] [data-contact-field="name"]`)?.click();
}
/** Editing ends once the keyboard has left the row and no field of it is open. */
function leftRow(id: string, event: FocusEvent) {
  const row = event.currentTarget as HTMLElement;
  setTimeout(() => { if (editingRow.value === id && !row.contains(document.activeElement) && !row.querySelector(".is-editing")) editingRow.value = null; });
}
function openRow(id: string, event: MouseEvent) {
  if (!isPlainNavigationClick(event)) return;
  event.preventDefault();
  void showContactDetail(id, store.value);
}

const trashed = computed(() => (trashing.value ? store.value.get(trashing.value) : undefined));
/** Owner 2026-10-30: a used contact first warns and lists where; an unused one goes to the trash at once. Permanent delete is only in the trash. */
async function askTrash(id: string) {
  trashError.value = ""; note.value = "";
  let count = 0;
  try {
    const usage = await (props.usage ?? usageApi).count(id, undefined, undefined, true);
    // Used only where the reader may not look: asked as an unknown use, the number is not told.
    count = usage?.total || (usage?.hidden ? -1 : 0);
  }
  catch { count = -1; /* unknown use: ask rather than trash silently */ }
  used.value = count;
  trashing.value = id;
  if (!count) await trash();
}
async function trash() {
  const id = trashing.value;
  if (!id) return;
  const title = trashed.value?.title;
  const next = ids.value[ids.value.indexOf(id) + 1] ?? ids.value[ids.value.indexOf(id) - 1];
  trashBusy.value = true; trashError.value = "";
  try {
    await source.value.trash(id);
    store.value.revoke(id);
    ids.value = ids.value.filter(other => other !== id);
    total.value = Math.max(0, total.value - 1);
    trashing.value = null;
    toaster.success(title ? t.directory.trashedNamed(title) : t.directory.trashed, { undo: () => void untrash(id) });
    void focusRow(next);
  } catch (failure) {
    if (used.value) trashError.value = errorMessage(failure); else { note.value = errorMessage(failure); trashing.value = null; }
  } finally {
    trashBusy.value = false;
  }
}

/** Zpět of the toast: the contact comes back from the trash and stands first, as one just found does. */
async function untrash(id: string) {
  try {
    await source.value.restore(id);
    await store.value.refresh(id);
    reveal(id);
    total.value += 1;
    void focusRow(id);
  } catch (failure) { note.value = errorMessage(failure); }
}
/** Where the keyboard goes when its row left or came back (P7, never <body>): the first control of that contact's row, else the search. */
async function focusRow(id: string | undefined) {
  await nextTick();
  const row = id ? root.value?.querySelector(`[data-contact-row="${CSS.escape(id)}"]`) : null;
  (row?.querySelector<HTMLElement>('[tabindex="0"], a[href], button') ?? root.value?.querySelector<HTMLElement>("input[data-contact-search]"))?.focus({ preventScroll: true });
}

async function closeTrash() {
  const button = trashOpen.value ? "[data-contact-trash-open]" : "[data-contact-duplicates-open]";
  trashOpen.value = false; duplicatesOpen.value = false;
  // A contact back from the trash (or merged away) shows where the directory's order puts it.
  if (restored.value) { restored.value = false; loading.value = true; lookup.update(query.value); }
  await nextTick();
  root.value?.querySelector<HTMLElement>(button)?.focus({ preventScroll: true });
}
function merged(id: string) { store.value.revoke(id); restored.value = true; }
</script>

<template>
  <section ref="root" class="contact-directory settings-ui" aria-labelledby="contact-directory-title" :aria-busy="loading">
    <h2 id="contact-directory-title" class="sr-only">{{ t.directory.contacts }}</h2>
    <ContactTrash v-if="trashOpen" :source="source" @close="closeTrash" @restored="restored = true" />
    <ContactDuplicates v-else-if="duplicatesOpen" :api="contacts" @close="closeTrash" @merged="merged" />
    <template v-else>
      <div class="contact-directory-toolbar">
        <SearchField v-model="query" :label="knowledge.searchLabel" :placeholder="knowledge.searchPlaceholder" wide data-contact-search data-focus-landing @keydown="searchKeys" />
        <!-- Their room is kept while something is typed, so the field does not shrink when a topic is found; they fade in then. -->
        <span v-if="query.trim() || minLevel || organization" class="contact-directory-filters" :data-pending="!(topicResult || minLevel || organization) || undefined">
          <FilterMenu v-model="minLevel" :options="levelOptions" :label="knowledge.levelsTitle" icon="gauge" data-people-level />
          <FilterMenu v-model="organization" :options="organizationOptions" :label="knowledge.organization" icon="building" data-people-organization />
        </span>
        <Button v-if="canCreate" type="button" aria-controls="contact-directory-new" :aria-expanded="creating" data-contact-create @click="creating = !creating">
          <AtlasIcon name="plus" :size="15" />{{ t.directory.newContact }}
        </Button>
        <Button v-if="canCreate" variant="outline" type="button" :title="t.directory.trashTitle" data-contact-trash-open @click="trashOpen = true">
          <AtlasIcon name="trash" :size="15" />{{ t.directory.trash }}
        </Button>
        <Button v-if="canCreate" variant="outline" type="button" :title="t.directory.duplicatesTitle" data-contact-duplicates-open @click="duplicatesOpen = true">
          <AtlasIcon name="users" :size="15" />{{ t.directory.duplicates }}
        </Button>
      </div>
      <InlineReveal id="contact-directory-new" v-model:open="creating">
        <div class="contact-directory-new"><ContactForm v-model="form" :errors="errors" :busy="saving" :submit-label="t.directory.saveToDirectory" @submit="create" /></div>
      </InlineReveal>
      <p v-if="note" class="contact-directory-note" role="status" data-contact-note>{{ note }}</p>
      <!-- The last settled result stays, dimmed after a short delay, while the typed one loads (as the search palette's). -->
      <div class="contact-directory-results" :data-stale="searchingPeople || undefined">
      <Transition name="people-swap" mode="out-in">
        <SkillClusters v-if="!query.trim() && map?.clusters.length" key="clusters" :clusters="map.clusters" @pick="query = $event.name" />
        <PeopleResults v-else-if="topicResult" :key="`topic:${topicResult.topic!.id}`" :result="topicResult" :active="firstPerson?.contactId" @open="openPerson"
          @search="query = $event" @topic="showTopicDock" />
      </Transition>
      <!-- A name, function or organization: the directory; nothing known yet about anybody's knowledge: the whole directory. -->
      <template v-if="query.trim() ? !topicResult : map && !map.clusters.length">
      <ErrorState v-if="error && !rows.length" :title="t.directory.loadFailed" :text="error" :retry-label="t.directory.reload" :busy="loading" @retry="lookup.update(query)" />
      <LoadingSkeleton v-else-if="!loaded" :label="t.directory.loading" />
      <EmptyState v-else-if="!rows.length" icon="users" :title="query.trim() ? knowledge.noResults : t.directory.emptyDirectory"
        :text="query.trim() ? t.directory.noMatchText : canCreate ? t.directory.emptyCanCreate : t.directory.emptyReader" />
      <TransitionGroup v-if="rows.length" tag="ul" name="contact-row" class="contact-directory-items" :aria-label="t.directory.contacts" @before-leave="leaveInPlace" @keydown="rowKeys($event, '[data-contact-row]')">
        <li v-for="(row, index) in rows" :key="row.id" :style="{ '--i': Math.min(index, 8) }" :class="{ 'is-highlighted': highlighted === row.id }" :data-contact-row="row.id"
          :data-first="row === first || undefined" :data-editing="editingRow === row.id || undefined" @focusout="leftRow(row.id, $event)">
          <a v-if="editingRow !== row.id" class="contact-directory-open" :href="personHref(row.id)" :aria-label="t.directory.openPerson(row.object.title)"
            data-contact-open @click="openRow(row.id, $event)" />
          <ContactCard :contact="row.contact" :editable="row.object.canEdit && editingRow === row.id" :upload="file => uploadContactPhoto(row.id, file)" @change="change(row.id, $event)" />
          <Button v-if="row.object.canEdit" variant="ghost" size="sm" type="button" class="contact-directory-trash" :aria-label="t.directory.moveToTrashOf(row.object.title)"
            :title="t.directory.moveToTrashOf(row.object.title)" data-contact-trash @click="askTrash(row.id)">
            <AtlasIcon name="trash" :size="15" />
          </Button>
          <RowActionsMenu :items="row.object.canEdit ? rowActions : []" :label="t.directory.actionsOf(row.object.title)" @select="rowAction(row.id, $event)" />
        </li>
      </TransitionGroup>
      <footer v-if="rows.length" class="contact-directory-footer">
        <p class="help" role="status">{{ t.directory.count(rows.length, total) }}</p>
        <LoadMoreButton v-if="total > ids.length" :busy="loading" data-contact-more @click="more" />
      </footer>
      </template>
      </div>
      <ConfirmDialog :open="!!trashing && used !== 0" :title="t.directory.trashDialog" :confirm-label="t.directory.moveToTrash" confirm-icon="trash" :busy="trashBusy" :error="trashError"
        @confirm="trash" @cancel="trashing = null">
        <p>{{ t.directory.contactWord }} <strong>{{ trashed?.title }}</strong> {{ used > 0 ? t.directory.usedIn(placesText(used)) : t.directory.usedUnknown }}. {{ t.directory.trashTail }}</p>
        <UsagePanel v-if="trashing" :object-id="trashing" still />
      </ConfirmDialog>
    </template>
  </section>
</template>

<style scoped>
.contact-directory { display: grid; gap: 14px; min-height: 306px; align-content: start; color: var(--text); }
.contact-directory-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.contact-directory-toolbar :deep(.search-field) { flex: 1 1 280px; }
.contact-directory-filters { display: flex; flex-wrap: wrap; gap: 10px; }
.contact-directory-filters[data-pending] { visibility: hidden; }
.contact-directory-filters:not([data-pending]) { animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.contact-directory-results { display: grid; gap: 14px; transition: opacity var(--atlas-motion-base) var(--atlas-ease-out); }
.contact-directory-results[data-stale] { opacity: .55; transition-delay: var(--atlas-motion-defer); }
.contact-directory-new { padding: 14px 16px 2px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
.contact-directory-note { margin: 0; color: var(--muted); font-size: 13px; animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.contact-directory-items { position: relative; margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); overflow: hidden; }
.contact-directory-items > li { position: relative; display: flex; align-items: flex-start; gap: 8px; padding: 12px 12px 12px 16px; transition: background-color var(--atlas-motion-slow) var(--atlas-ease-out); }
.contact-directory-items > li + li { border-top: 1px solid color-mix(in srgb, var(--line) 50%, var(--surface)); }
.contact-directory-items > li > [data-contact-card] { flex: 1; min-width: 0; }
/* The row is one link to the person (over the whole row, under the card); the card's own links and the row's buttons stay above it. */
.contact-directory-open { position: absolute; inset: 0; z-index: 0; }
.contact-directory-open:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.contact-directory-items > li > :not(.contact-directory-open) { position: relative; z-index: 1; }
.contact-directory-items > li:not([data-editing]) > [data-contact-card] { pointer-events: none; }
.contact-directory-items > li:not([data-editing]) > [data-contact-card] :deep(:is(a, button)) { pointer-events: auto; }
@media (hover: hover) and (pointer: fine) {
  .contact-directory-items > li:has(> .contact-directory-open:hover) { background: var(--hover); }
}
.contact-directory-items > li.is-highlighted { background: var(--accent-soft); }
/* The contact Enter takes, while the search has the focus (P8). */
.contact-directory:has(input[data-contact-search]:focus) .contact-directory-items > li[data-first] { background: var(--state-active-row-bg); box-shadow: var(--state-active-row-mark); }
.contact-directory-trash { flex: none; color: var(--muted); }
/* Rows rise in staggered (first eight), a trashed one fades out where it was while the rest close up. */
.contact-row-enter-active { animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out) backwards; animation-delay: calc(var(--i, 0) * var(--st-stagger)); }
.contact-row-leave-active { position: absolute; animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-in) both; pointer-events: none; }
.contact-row-move { transition: transform var(--atlas-motion-base) var(--atlas-ease-inout); }
.contact-directory-footer { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 18px; }
.contact-directory-footer .help { margin: 0; color: var(--muted); font-size: 13px; }
/* The clusters and the results of a topic cross over: the leaving one fades out, the entering one rises (its own staggered rows). */
.people-swap-leave-active { animation: st-fade-out var(--atlas-motion-fast) var(--atlas-ease-out) both; }
</style>
