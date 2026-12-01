<script setup lang="ts">
import t from "../i18n/components-b";
import { computed, nextTick, ref, watch } from "vue";
import { RadioGroupItem, RadioGroupRoot } from "reka-ui";
import { api, errorMessage, type Space } from "../api";
import type { PageHeaderDraft } from "../pageHeader/pageHeaderDraft";
import { spaceCoverApi, type SpaceCoverChoice } from "../spaceCover";
import { spaceCoverEntries } from "../spaceCoverCatalog";
import SpaceCoverGallery from "./library/SpaceCoverGallery.vue";
import { useStageHeight } from "./library/stageHeight";
import ErrorState from "./settings/ErrorState.vue";
import InlineReveal from "./settings/InlineReveal.vue";
import LoadingNote from "./settings/LoadingNote.vue";
import OptionPills from "./settings/OptionPills.vue";
import SettingsRow from "./settings/SettingsRow.vue";
import { Switch } from "./ui/switch";

/**
 * „Obrázek v záhlaví“ of the page's Vzhled panel (5.3), under its icon and colour: Podle prostoru, Vlastní obrázek or Bez obrázku, with
 * progressive disclosure for the custom image: a drawing of the cover catalogue (SpaceCoverGallery, as the space chooses its own) or an
 * image already attached to the page, optionally blended into the space's colours. It edits a draft only; PageIconPicker saves it on Použít.
 */
export interface ImageAttachment { id: string; name: string; isImage: boolean; url: string }
/** `attachments`: the page's attachments when the host has them already (the gallery); otherwise they are fetched when needed. */
const props = defineProps<{ pageId: string; title: string; icon: string | null; space?: Pick<Space, "id" | "icon" | "color" | "pageHeaderImage">; disabled?: boolean;
  attachments?: ImageAttachment[] }>();
const draft = defineModel<PageHeaderDraft>({ required: true });
const tt = t.icon.header;

const modeOptions = computed(() => [
  { value: "Inherit", label: tt.inherit },
  { value: "Custom", label: tt.custom },
  { value: "None", label: tt.none },
]);
const sourceOptions = [{ value: "Catalog", label: tt.catalog }, { value: "Attachment", label: tt.attachments }];
const tintSpace = computed(() => ({ id: props.space?.id ?? "", icon: props.space?.icon ?? "image", color: props.space?.color ?? "slate" }));
const update = (change: Partial<PageHeaderDraft>) => { draft.value = { ...draft.value, ...change }; };
const mode = computed({ get: () => draft.value.mode, set: (value: string) => update({ mode: value as PageHeaderDraft["mode"] }) });
const source = computed({ get: () => draft.value.source, set: (value: string) => update({ source: value as PageHeaderDraft["source"] }) });
const tinted = computed({ get: () => draft.value.tinted, set: (value: boolean) => update({ tinted: value }) });

// „Automaticky“ of the gallery picks a drawing by the page's title, as the space's picks by its name: asked for once a custom image shows.
const autoKey = ref<string | null>(null);
let matched = false;
async function match() {
  if (matched) return;
  matched = true;
  try { autoKey.value = (await spaceCoverApi.match({ name: props.title, description: "", icon: props.icon ?? "" })).catalogKey; } catch { /* no pick: Automaticky stays without a drawing */ }
  if (draft.value.mode === "Custom" && !draft.value.catalogKey) update({ catalogKey: autoKey.value ?? spaceCoverEntries[0]?.id ?? null });
}

const attachments = ref<ImageAttachment[] | undefined>(props.attachments?.filter(item => item.isImage));
const attachmentsError = ref("");
/** Fetched once; the first image is preselected, so Použít has a choice to save. */
async function loadAttachments() {
  if (!attachments.value) {
    attachmentsError.value = "";
    try { attachments.value = (await api<{ items: ImageAttachment[] }>(`/pages/${encodeURIComponent(props.pageId)}/attachments`)).items.filter(item => item.isImage); }
    catch (failure) { attachmentsError.value = errorMessage(failure); return; }
  }
  const first = attachments.value[0];
  if (draft.value.mode === "Custom" && draft.value.source === "Attachment" && !draft.value.attachmentId && first) update({ attachmentId: first.id });
}
watch(() => [draft.value.mode, draft.value.source] as const, ([value, from]) => {
  if (value !== "Custom") return;
  if (from === "Catalog") void match();
  else void loadAttachments();
}, { immediate: true });

// Katalog / Přílohy and the attachments arriving cross-fade in one grid cell that eases its height, so Použít below never jumps.
const stage = ref<HTMLElement>();
const { onBeforeLeave, onEnter } = useStageHeight(stage);

const modeRow = ref<{ $el: HTMLElement }>();
// „Bez obrázku“ in the gallery closes it, so arrows only walk over it (they select in a radio group): a click, Enter or Space takes it,
// and the focus moves to the mode it switched instead of falling out of the collapsed gallery.
async function chooseNone() {
  update({ mode: "None" });
  await nextTick();
  modeRow.value?.$el.querySelector<HTMLElement>('[role="radio"][data-state="checked"]')?.focus();
}
function chooseDrawing(choice: SpaceCoverChoice, byKey: boolean) {
  if (choice.source === "None") { if (!byKey) void chooseNone(); return; }
  const key = choice.source === "Auto" ? autoKey.value : choice.catalogKey;
  if (key) update({ catalogKey: key });
}
</script>

<template>
  <div class="page-header-field" data-page-header-field>
    <SettingsRow ref="modeRow" :label="tt.label" :help="space?.pageHeaderImage === 'SpaceCover' ? tt.inheritOn : tt.inheritOff" stacked :label-for="false">
      <OptionPills v-model="mode" :options="modeOptions" :label="tt.label" hide-label :disabled="disabled" data-page-header-mode />
    </SettingsRow>
    <InlineReveal :open="draft.mode === 'Custom'">
      <div class="page-header-custom">
        <OptionPills v-model="source" :options="sourceOptions" :label="tt.source" hide-label segmented :disabled="disabled" data-page-header-source />
        <div ref="stage" class="page-header-stage">
          <Transition name="st-fade" @before-leave="onBeforeLeave" @enter="onEnter">
            <SpaceCoverGallery v-if="draft.source === 'Catalog'" :space="tintSpace" :cover="{ source: 'Catalog', catalogKey: draft.catalogKey }" :auto-key="autoKey" :disabled="disabled"
              @choose="chooseDrawing" @confirm="(choice) => choice.source === 'None' && chooseNone()" />
            <LoadingNote v-else-if="!attachments && !attachmentsError" :label="tt.loadingAttachments" />
            <ErrorState v-else-if="attachmentsError" :title="attachmentsError" @retry="loadAttachments" />
            <div v-else class="page-header-attachments">
              <RadioGroupRoot v-if="attachments?.length" :model-value="draft.attachmentId ?? ''" class="page-header-attachment-options" :aria-label="tt.attachments" :disabled="disabled" loop
                data-page-header-attachments @update:model-value="update({ attachmentId: String($event) })">
                <RadioGroupItem v-for="file in attachments" :key="file.id" :value="file.id" class="page-header-attachment" :data-value="file.id" :title="file.name">
                  <img :src="file.url" alt="" loading="lazy" decoding="async" /><span>{{ file.name }}</span>
                </RadioGroupItem>
              </RadioGroupRoot>
              <p class="page-header-note">{{ attachments?.length === 0 ? tt.noAttachments : tt.attachmentsHelp }}</p>
              <label v-if="attachments?.length" class="page-header-tint"><Switch v-model="tinted" :disabled="disabled" data-page-header-tinted />{{ tt.tinted }}</label>
            </div>
          </Transition>
        </div>
      </div>
    </InlineReveal>
  </div>
</template>

<style scoped>
.page-header-field { display: grid; gap: 10px; min-width: 0; }
.page-header-custom { display: grid; gap: 10px; padding-top: 2px; min-width: 0; }
.page-header-stage { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.page-header-stage > * { grid-area: 1 / 1; align-self: start; min-width: 0; }
.page-header-stage > .st-fade-leave-active { pointer-events: none; }
.page-header-attachments { display: grid; gap: 10px; min-width: 0; }
.page-header-attachment-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; min-width: 0; }
.page-header-attachment {
  display: grid; gap: 4px; min-width: 0; padding: 4px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--text);
  font: inherit; font-size: 12px; text-align: left; cursor: pointer;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out);
}
.page-header-attachment img { width: 100%; aspect-ratio: 32 / 11; object-fit: cover; border-radius: 7px; background: var(--line); }
.page-header-attachment span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 2px 2px; }
.page-header-attachment[data-state="checked"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.page-header-attachment:active:not([data-disabled]) { scale: var(--atlas-press); }
@media (hover: hover) and (pointer: fine) { .page-header-attachment:hover:not([data-disabled]):not([data-state="checked"]) { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); } }
.page-header-attachment:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.page-header-note { margin: 0; color: var(--muted); font-size: 12px; }
.page-header-tint { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
</style>
