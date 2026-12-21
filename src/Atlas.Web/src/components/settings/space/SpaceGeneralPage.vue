<script setup lang="ts">
import t from "../../../i18n/settings-space";
import tv from "../../../i18n/verification";
import shell from "../../../i18n/settings-shell";
import { computed, onMounted, reactive, ref, toRefs } from "vue";
import { errorMessage, type SpacePinPolicy } from "../../../api";
import { spaceSettingsApi, spaceTrashApi, type SpaceSettings } from "../../../spaceSettings";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Switch } from "../../ui/switch";
import AtlasIcon from "../../AtlasIcon.vue";
import OptionPills from "../OptionPills.vue";
import { publicationLabels, type PublicationMode } from "../../../publishing/pagePublication";
import { verificationIntervals } from "../../../verification/pageVerification";
import ConfirmDialog from "../ConfirmDialog.vue";
import SettingsRow from "../SettingsRow.vue";
import SettingsSection from "../SettingsSection.vue";
import type { SpaceCover } from "../../../spaceCover";
import type { SpacePageHeaderImage } from "../../../pageHeader/pageHeaderImage";
import ConflictNote from "../ConflictNote.vue";
import ErrorState from "../ErrorState.vue";
import LoadingSkeleton from "../../LoadingSkeleton.vue";
import SaveBar from "../SaveBar.vue";
import SettingsPage from "../SettingsPage.vue";
import { useSettingsContext } from "../context";
import { useDraftGuard } from "../dirtyGuard";
import { useSettingsDocument } from "../useSettingsDocument";
import SpaceProfileFields from "./SpaceProfileFields.vue";

// Obecné of a space: name, description, icon, colour and pin policy, a versioned document (useSettingsDocument);
// the sidebar learns the saved value. The fields are SpaceProfileFields, shared with Nový prostor; the image of the
// space is saved on its own, at once (SpaceCoverField), outside the draft and its save bar.
const props = defineProps<{ spaceId: string }>();
const context = useSettingsContext();

const nameError = ref("");
const draft = reactive({ name: "", icon: "book-open", color: "blue", description: "", pinPolicy: "None" as SpacePinPolicy, commentsEnabled: true, publicationMode: "Manual" as PublicationMode, verificationIntervalMonths: null as number | null, pageHeaderImage: "Off" as SpacePageHeaderImage });
// Ověřování obsahu (5.2): Vypnuto (the default) or the interval of the space's pages; the pills carry strings, the draft the months.
const verificationOptions = [{ value: "0", label: tv.general.off }, ...verificationIntervals.map((months) => ({ value: String(months), label: tv.months(months) }))];
const verificationChoice = computed({ get: () => String(draft.verificationIntervalMonths ?? 0), set: (value: string) => { draft.verificationIntervalMonths = Number(value) || null; } });
/** The server keeps the interval when the key is null or missing: off is sent as 0. */
const savedInterval = () => draft.verificationIntervalMonths ?? 0;
const publicationOptions = (Object.keys(publicationLabels) as PublicationMode[]).map((value) => ({ value, label: publicationLabels[value] }));
/** The draft's fields of a stored document. An older server leaves the comments switch out: comments are on. */
const draftOf = (value: SpaceSettings): typeof draft => ({ name: value.name, icon: value.icon, color: value.color, description: value.description, pinPolicy: value.pinPolicy, commentsEnabled: value.commentsEnabled ?? true, publicationMode: value.publicationMode ?? "Manual", verificationIntervalMonths: value.verificationIntervalMonths ?? null, pageHeaderImage: value.pageHeaderImage ?? "Off" });
const labels = (): Record<keyof typeof draft, string> => ({ name: t.profile.name, icon: t.profile.appearance, color: t.profile.appearance, description: t.profile.description, pinPolicy: t.profile.pin, commentsEnabled: t.general.comments, publicationMode: t.general.publication, verificationIntervalMonths: tv.general.row, pageHeaderImage: t.profile.pageHeader });
const { saved: baseline, loading, loadError, saving, saveError, conflict, dirty, load, save: saveDocument, reset, discardAfterConflict } = useSettingsDocument<SpaceSettings>({
  load: (signal) => spaceSettingsApi.get(props.spaceId, signal),
  save: async (current): Promise<SpaceSettings> => {
    const value = await spaceSettingsApi.save(props.spaceId, { ...draft, verificationIntervalMonths: savedInterval(), name: draft.name.trim(), expectedVersion: current.version });
    // The form never sends the image; keep the one saved meanwhile if the answer leaves it out.
    return { ...value, cover: value.cover ?? cover.value };
  },
  fill: (current) => {
    Object.assign(draft, draftOf(current));
    nameError.value = "";
  },
  dirty: (current) => JSON.stringify(draft) !== JSON.stringify(draftOf(current)),
  draft: toRefs(draft),
  label: ([field]) => labels()[field as keyof typeof draft],
  beforeSave: () => {
    nameError.value = draft.name.trim() ? "" : t.general.nameRequired;
    return nameError.value ? t.general.fixField : undefined;
  },
  onSaved: (saved) => context.spaceChanged(saved),
});
/** The image is no part of the draft: it is saved on its own and only reported to the shell. */
const cover = computed<SpaceCover | undefined>(() => baseline.value?.cover ?? undefined);
const pageCount = computed(() => context.spaces?.find((space) => space.id === props.spaceId)?.pageCount ?? 0);
function coverChanged(value: SpaceCover) {
  if (!baseline.value) return;
  baseline.value = { ...baseline.value, cover: value };
  context.spaceChanged(baseline.value);
}
function save() {
  if (dirty.value) return saveDocument();
}
onMounted(load);

// Přesunout prostor do koše: the wiki admin's, confirmed by typing the name; the space and its pages wait in Koš prostorů.
const trashOpen = ref(false);
const trashName = ref("");
const trashing = ref(false);
const trashError = ref("");
const trashReady = computed(() => !!baseline.value && trashName.value.trim() === baseline.value.name);
function openTrash() {
  trashName.value = "";
  trashError.value = "";
  trashOpen.value = true;
}
async function trash() {
  if (!baseline.value || !trashReady.value || trashing.value) return;
  trashing.value = true;
  trashError.value = "";
  try {
    await spaceTrashApi.trash(props.spaceId, trashName.value);
    trashOpen.value = false;
    context.spaceTrashed(props.spaceId);
  } catch (failure) {
    trashError.value = errorMessage(failure);
  } finally {
    trashing.value = false;
  }
}

useDraftGuard(dirty, { save, discard: reset });
</script>

<template>
  <SettingsPage :title="t.general.title" icon="settings" :description="t.general.description">
    <ConflictNote v-if="conflict" :text="conflict" :reload-label="shell.conflict.discard" :busy="loading || saving" data-space-conflict @reload="discardAfterConflict" @dismiss="conflict = ''" />
    <ErrorState v-if="loadError" :title="t.general.loadFailed" :text="loadError" :busy="loading" @retry="load()" />
    <LoadingSkeleton v-if="loading && !baseline" :label="t.general.loading" />
    <form v-if="baseline" class="space-general" :aria-busy="saving" @submit.prevent="save">
      <SpaceProfileFields
        v-model:name="draft.name" v-model:description="draft.description" v-model:icon="draft.icon" v-model:color="draft.color" v-model:pin-policy="draft.pinPolicy" v-model:page-header-image="draft.pageHeaderImage"
        :space-id="spaceId" :page-count="pageCount" :cover="cover" :disabled="saving" :name-error="nameError" @cover-change="coverChanged"
      />

      <SettingsSection :label="t.general.comments">
        <SettingsRow v-slot="{ id }" :label="t.general.comments" :help="t.general.commentsHelp">
          <Switch :id="id" v-model="draft.commentsEnabled" :disabled="saving" data-space-comments />
        </SettingsRow>
        <SettingsRow :label="t.general.publication" :help="t.general.publicationHelp" :label-for="false">
          <OptionPills v-model="draft.publicationMode" :label="t.general.publication" hide-label :options="publicationOptions" :disabled="saving" data-space-publication />
        </SettingsRow>
        <SettingsRow :label="tv.general.row" :help="tv.general.help" :label-for="false">
          <OptionPills v-model="verificationChoice" :label="tv.general.row" hide-label :options="verificationOptions" :disabled="saving" data-space-verification />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection v-if="context.isWikiAdmin" :title="t.general.trashTitle" icon="trash" data-space-trash>
        <SettingsRow :label="t.general.trashRow" :help="t.general.trashHelp" :label-for="false">
          <Button variant="outline" type="button" class="space-trash-button" :disabled="saving" data-space-trash-open @click="openTrash"><AtlasIcon name="trash" :size="15" />{{ t.general.trashButton }}</Button>
        </SettingsRow>
      </SettingsSection>

      <!-- display: contents keeps the bar sticky to the form while giving tests a stable hook. -->
      <div class="space-save" data-space-save>
        <SaveBar :dirty="dirty" :saving="saving" :error="saveError" :save-label="t.general.save" @save="save" @cancel="reset" />
      </div>
    </form>
    <ConfirmDialog :open="trashOpen" :title="t.general.trashDialog" :confirm-label="t.general.trashConfirm" confirm-icon="trash" :busy="trashing" :error="trashError || undefined" :confirm-disabled="!trashReady" @confirm="trash" @cancel="trashOpen = false">
      <p>{{ t.general.trashLead }} <strong>{{ baseline?.name }}</strong> {{ t.general.trashTail }}</p>
      <SettingsRow v-slot="{ id }" :label="t.general.trashType" stacked>
        <Input :id="id" v-model="trashName" autocomplete="off" :placeholder="baseline?.name" data-space-trash-name @keydown.enter.prevent="trash" />
      </SettingsRow>
    </ConfirmDialog>
  </SettingsPage>
</template>

<style scoped>
.space-general { display: grid; gap: 18px; min-width: 0; }
.space-save { display: contents; }
.space-trash-button { justify-self: end; width: fit-content; color: var(--error); }
</style>
