<script setup lang="ts">
import t from "../i18n/components-b";
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { lazyComponent } from '../lazyComponent';
import { Button } from './ui/button';
import { api, ApiError, errorMessage, type Space } from '../api';
import type { PageDecoration } from '../pageDecorations';
import { headerDraftOf, headerRequestOf, type PageHeaderDraft } from '../pageHeader/pageHeaderImage';
import AtlasIcon from './AtlasIcon.vue';
import InlineReveal from './settings/InlineReveal.vue';
import '../page-icons.css';
// The picker (the whole icon catalog) opens on demand, so it stays out of the eager bundle. Pointing at or
// focusing the button fetches it, so the click itself does not wait.
const loadAppearance = () => import('./settings/AppearancePicker.vue');
const loadHeader = () => import('./PageHeaderImageField.vue');
const loadPicker = () => Promise.all([loadAppearance(), loadHeader()]);
const AppearancePicker = lazyComponent(loadAppearance);
const PageHeaderImageField = lazyComponent(loadHeader);

/**
 * The appearance of a page („Vzhled“): its icon from the shared appearance catalog (AppearancePicker, variant ink): every icon
 * of the set with search and 60 colours; and its header image (5.3, PageHeaderImageField). It unfolds in place under the page title
 * instead of a dialog (owner, 2026-09-28) and saves only on Použít (Ctrl+Enter, P5); the page content does not change. While it is open
 * the page shows the draft (`preview`), Zrušit returns the saved look; the focus goes back to the Vzhled button when it closes.
 */
const props = defineProps<{ pageId: string; userId: string; canEdit: boolean; decoration?: PageDecoration | null; title?: string;
  space?: Pick<Space, 'id' | 'icon' | 'color' | 'pageHeaderImage'> }>();
const emit = defineEmits<{ saved: [decoration: PageDecoration | null]; preview: [decoration: PageDecoration | undefined] }>();
const panelId = `page-appearance-${useId()}`;
const open = ref(false), busy = ref(false), conflict = ref(false), error = ref('');
const icon = ref<string | null>(null), color = ref<string | null>(null), original = ref<PageDecoration | null>(null);
const header = ref<PageHeaderDraft>(headerDraftOf(null));
const headerRequest = computed(() => headerRequestOf(header.value));
const panel = ref<HTMLElement>(), trigger = ref<HTMLButtonElement>();
let request: AbortController | undefined, generation = 0, refreshAfterInterrupt = false;
// The picker needs a value; a page without an icon shows none selected until one is picked.
const pickIcon = computed({ get: () => icon.value ?? '', set: (value: string) => { icon.value = value || null; color.value ??= 'slate-2'; } });
const pickColor = computed({ get: () => color.value ?? 'slate-2', set: (value: string) => { color.value = value; } });
const savedHeader = computed(() => headerRequestOf(headerDraftOf(original.value)));
const changed = computed(() => icon.value !== (original.value?.icon ?? null) || color.value !== (original.value?.color ?? null)
  || JSON.stringify(headerRequest.value) !== JSON.stringify(savedHeader.value));
function copySelection(value: PageDecoration | null | undefined) {
  original.value = value ?? null; icon.value = value?.icon ?? null; color.value = value?.color ?? null; header.value = headerDraftOf(value);
}
// The page shows the draft while the panel is open; an unfinished custom image keeps the saved one.
watch([open, icon, color, headerRequest], () => emit('preview', open.value
  ? { ...(original.value ?? { revisionId: '' }), icon: icon.value, color: color.value, ...(headerRequest.value ?? savedHeader.value) }
  : undefined));
async function show() {
  if (!props.canEdit || busy.value) return;
  if (open.value) { close(); return; }
  copySelection(props.decoration); error.value = ''; conflict.value = false; open.value = true;
  await nextTick(); panel.value?.querySelector<HTMLInputElement>('[data-appearance-search]')?.focus();
}
function close() { if (!busy.value) open.value = false; }
function clear() { icon.value = null; color.value = null; }
async function save() {
  if (!props.canEdit || busy.value || !changed.value || conflict.value || !headerRequest.value) return;
  const controller = request = new AbortController(), current = ++generation;
  // The disabled Použít loses the focus while saving: the panel gives it back to Vzhled once it closes.
  const hadFocus = !!panel.value?.contains(document.activeElement);
  let saved = false;
  busy.value = true; error.value = '';
  try {
    const result = await api<{ decoration: PageDecoration | null }>(`/pages/${props.pageId}/decoration`, {
      method: 'PUT', signal: controller.signal,
      body: JSON.stringify({ icon: icon.value, color: color.value, expectedRevisionId: original.value?.revisionId ?? null, ...headerRequest.value }),
    });
    if (current !== generation || controller.signal.aborted) return;
    emit('saved', result.decoration); open.value = false; saved = true;
  } catch (failure) {
    if (current !== generation || controller.signal.aborted) return;
    error.value = errorMessage(failure); conflict.value = failure instanceof ApiError && failure.status === 409;
  } finally { if (current === generation) busy.value = false; }
  if (saved && hadFocus) { await nextTick(); trigger.value?.focus({ preventScroll: true }); }
}
async function reload() {
  const controller = request = new AbortController(), current = ++generation;
  busy.value = true; error.value = '';
  try {
    const result = await api<{ decoration: PageDecoration | null }>(`/pages/${props.pageId}/decoration`, { signal: controller.signal });
    if (current !== generation || controller.signal.aborted) return;
    copySelection(result.decoration); emit('saved', result.decoration); conflict.value = false; refreshAfterInterrupt = false;
  } catch (failure) { if (current === generation && !controller.signal.aborted) error.value = errorMessage(failure); }
  finally { if (current === generation) busy.value = false; }
}
function stop() { generation++; request?.abort(); busy.value = false; open.value = false; }
watch([() => props.pageId, () => props.userId], () => { stop(); error.value = ''; refreshAfterInterrupt = false; });
watch(() => props.canEdit, value => {
  if (!value) { refreshAfterInterrupt ||= busy.value; stop(); }
  else if (refreshAfterInterrupt) void reload();
});
onBeforeUnmount(() => { stop(); emit('preview', undefined); });
</script>
<template>
  <button v-if="canEdit" ref="trigger" type="button" class="page-icon-edit" :aria-expanded="open" :aria-controls="panelId" :disabled="busy" @pointerenter="loadPicker" @focus="loadPicker" @click="show"><AtlasIcon name="palette" :size="14" />{{ t.icon.appearance }}</button>
  <span v-if="error && !open" class="page-icon-error" role="alert">{{ error }} <Button variant="outline" type="button" :disabled="busy || !canEdit" @click="reload">{{ t.icon.retry }}</Button></span>
  <InlineReveal :id="panelId" :open="open">
    <section ref="panel" class="page-icon-picker settings-ui" :aria-label="t.icon.appearanceLabel" @keydown.esc.stop="close" @keydown.ctrl.enter.prevent="save">
      <AppearancePicker v-model:icon="pickIcon" v-model:color="pickColor" variant="ink" :name="title || t.icon.sample" :description="icon ? t.icon.customIcon : t.icon.noIcon" :icons-label="t.icon.pageIcon" :disabled="busy" />
      <PageHeaderImageField v-model="header" :page-id="pageId" :title="title || ''" :icon="icon" :space="space" :disabled="busy" />
      <p v-if="error" class="page-icon-failure" role="alert"><AtlasIcon name="triangle-alert" :size="15" />{{ error }}</p>
      <div class="page-icon-actions">
        <Button variant="default" type="button" class="page-icon-save" :disabled="busy || !changed || conflict || !headerRequest" @click="save"><AtlasIcon name="check" :size="15" />{{ busy ? t.icon.saving : t.icon.apply }}</Button>
        <Button variant="ghost" type="button" class="page-icon-cancel" :disabled="busy" @click="close">{{ t.icon.cancel }}</Button>
        <Button variant="outline" type="button" class="page-icon-clear" :disabled="busy || !icon" @click="clear"><AtlasIcon name="close" :size="14" />{{ t.icon.clear }}</Button>
        <Button variant="outline" v-if="conflict" type="button" class="page-icon-reload" :disabled="busy" @click="reload"><AtlasIcon name="refresh" :size="14" />{{ t.icon.reload }}</Button>
        <span class="page-icon-help">{{ t.icon.help }}</span>
      </div>
    </section>
  </InlineReveal>
</template>

<style>
/* The icon button and the picker come with this lazy part, not with the eager page-icons.css. */
.atlas .document-meta .page-icon-edit { display: inline-flex; align-items: center; gap: 5px; border: 0; background: transparent; color: var(--muted); padding: 2px 4px; font-size: 12px; border-radius: 5px; }
@media (hover: hover) and (pointer: fine) { .atlas .document-meta .page-icon-edit:hover { color: var(--accent); background: var(--accent-soft); } }
.atlas .page-icon-error { color: var(--error); font-size: 12px; }
.atlas .page-icon-picker { display: grid; gap: 14px; max-width: 760px; margin: 10px 0 6px; padding: 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg); background: var(--surface); box-shadow: 0 1px 2px color-mix(in srgb, var(--text) 5%, transparent); font-size: 13px; }
/* While editing the title above it already leaves 14 px: the card keeps the same room below, before the state chip (it was 24 px above and 6 px below). */
.atlas .page-icon-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.atlas .page-icon-help { margin-left: auto; color: var(--muted); font-size: 12px; }
.atlas .page-icon-failure { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--error); font-size: 13px; }
</style>
