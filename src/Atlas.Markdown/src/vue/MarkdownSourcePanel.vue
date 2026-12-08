<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
// The tiny `./source` entry: `mountSourceEditor` loads Monaco through its own cached import().
import { mountSourceEditor, type MarkdownSourceDiagnostic, type SourceEditor, type SourcePageSearch } from '../source'
import { markdownStrings } from '../ui/strings'
import { panelsStrings as t } from '../ui/strings/panels'
import { sourceStrings } from '../ui/strings/source'
import MarkdownDraftConfirmation from './MarkdownDraftConfirmation.vue'
import { markdownSourceDraftViewActivity, type MarkdownSourceDraft, type MarkdownSourceNoticeKind, type MarkdownSourceToolbar, type MarkdownSourceToolbarTone } from './useMarkdownSourceDraft'

// The „Zdroj“ view of a page (docs/page-source-editor.md): Monaco with protected blocks over a
// `useMarkdownSourceDraft` draft. Presentation only; the draft owns the session and the host save. A
// replaced `draft` prop remounts the editor on the new draft.
// `pages`: the host's pages, offered after `[[` in the text.
const props = withDefaults(defineProps<{ draft: MarkdownSourceDraft; ariaLabel?: string; pages?: SourcePageSearch }>(), { ariaLabel: () => t.sourceAriaLabel })
// `escape`: Esc in the editor with nothing of its own to dismiss; a host may take it as leaving the view.
const emit = defineEmits<{ applied: []; escape: [] }>()

const NOTICES = computed<Record<MarkdownSourceNoticeKind, string>>(() => ({
  saved: t.noticeSaved,
  unchanged: t.noticeUnchanged,
  invalid: t.noticeInvalid,
  conflict: t.noticeConflict,
  'live-edits': t.noticeLiveEdits,
  changed: t.noticeChanged,
  error: t.noticeError,
  unavailable: t.noticeUnavailable,
  merged: t.noticeMerged,
  'merge-conflicts': t.noticeMergeConflicts,
}))

const host = ref<HTMLElement>()
const editorReady = ref(false)
const mounting = ref(false)
const editorError = ref('')
const slow = ref(false)
const confirmReload = ref(false)
// Read through the prop on every access: a host may hand over a different draft.
const text = computed(() => props.draft.text.value)
const status = computed(() => props.draft.status.value)
const notice = computed(() => props.draft.notice.value)
const dirty = computed(() => props.draft.dirty.value)
const stale = computed(() => props.draft.stale.value)
const busy = computed(() => props.draft.busy.value)
const readonly = computed(() => props.draft.readonly.value)
const canApply = computed(() => props.draft.canApply.value)
const diagnostics = computed(() => props.draft.diagnostics.value)
const loading = computed(() => status.value === 'loading' || mounting.value)
// The one delayed loading status: session first, then the editor (its skeleton stays silent inside aria-busy).
const loadingMessage = computed(() => slow.value ? (status.value === 'loading' ? t.preparing : sourceStrings.loadingLabel) : '')
const alertKinds = new Set<MarkdownSourceNoticeKind>(['conflict', 'live-edits', 'changed', 'error', 'invalid', 'unavailable', 'merge-conflicts'])
const backup = computed(() => props.draft.backup.value)
/** When the kept draft was written: its time today, its date and time on another day, in the page's language. */
const backupTime = computed(() => {
  const at = backup.value?.savedAt
  if (at === undefined) return ''
  // The editor's own language (Czech) where the page names none: the same words on every machine.
  const date = new Date(at), lang = host.value?.ownerDocument.documentElement.lang || 'cs'
  const today = date.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat(lang, today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
})
/** An alert stays in the panel, over the text; a quiet outcome (saved, unchanged) is the toolbar's status. */
const alert = computed(() => notice.value && alertKinds.has(notice.value.kind) ? notice.value : undefined)
const loadError = computed(() => status.value === 'error' ? t.loadFailed : '')
const errors = computed(() => diagnostics.value.filter(item => item.severity === 'error').length)
let editor: SourceEditor | undefined
let generation = 0
/** The generation whose mount owns `mounting`. */
let mountingToken = 0
let slowTimer: ReturnType<typeof setTimeout> | undefined
let viewActive: Ref<boolean> | undefined

const editorReadonly = () => readonly.value || busy.value
const readonlyMessage = () => busy.value ? t.saving : t.readOnly

function setViewActive(active: boolean) { if (viewActive) viewActive.value = active }
function bindViewActivity() {
  setViewActive(false)
  viewActive = markdownSourceDraftViewActivity(props.draft)
}
function onFocusOut(event: FocusEvent) {
  if (!host.value?.contains(event.relatedTarget as Node | null)) setViewActive(false)
}

function destroyEditor() {
  generation++
  editor?.destroy(); editor = undefined
  editorReady.value = false; setViewActive(false)
}

async function mountEditor() {
  // A mount of the current generation is already under way; a closed or replaced one no longer counts.
  if (editor || (mounting.value && mountingToken === generation) || status.value !== 'ready' || !host.value) return
  const token = ++generation
  const draft = props.draft
  mountingToken = token
  mounting.value = true; editorError.value = ''
  try {
    // Render `aria-busy` first: the skeleton then leaves the loading status to this panel.
    await nextTick()
    if (token !== generation || !host.value) return
    // Shows the real text at once (Monaco's metrics, no layout shift) and swaps in Monaco when it arrives.
    const mounted = await mountSourceEditor(host.value, {
      language: 'markdown', value: draft.text.value, ariaLabel: props.ariaLabel,
      readonly: editorReadonly(), readOnlyMessage: readonlyMessage(),
      protectedBlocks: draft.protectedBlocks.value,
      labels: sourceStrings, pages: props.pages,
      onChange: value => { draft.text.value = value },
      onEscape: () => emit('escape'),
    })
    if (token !== generation) { mounted.destroy(); return }
    editor = mounted
    // The draft may have been regenerated, and permissions or a save may have changed, while Monaco loaded.
    if (mounted.getValue() !== draft.text.value) mounted.setValue(draft.text.value, { protectedBlocks: draft.protectedBlocks.value })
    mounted.setReadonly(editorReadonly(), readonlyMessage())
    mounted.setDiagnostics(diagnostics.value)
    editorReady.value = true
    // Opening the source by its tab or its pressed switch button (or a control that went away) puts the caret into it once it
    // is there (UX ED-13), never away from a field the reader moved to meanwhile.
    const active = host.value?.ownerDocument.activeElement
    if (!active || active === host.value?.ownerDocument.body || active.closest('[role="tab"], [aria-pressed="true"]')) mounted.focus()
  } catch {
    if (token === generation) editorError.value = t.editorFailed
  } finally {
    // Always released, unless a newer mount already took it over.
    if (mountingToken === token) mounting.value = false
  }
}

async function start() {
  const draft = props.draft
  if (await draft.open() && draft === props.draft) { await nextTick(); await mountEditor() }
}
function retry() {
  if (status.value === 'error' || status.value === 'closed') void start()
  else void mountEditor()
}

watch(loading, value => {
  clearTimeout(slowTimer); slow.value = false
  if (value) slowTimer = setTimeout(() => { slow.value = true }, 300)
})
watch(status, value => {
  if (value === 'ready') void mountEditor()
  else if (value === 'closed') destroyEditor()
})
watch(() => props.draft, () => {
  destroyEditor(); bindViewActivity()
  editorError.value = ''; confirmReload.value = false
  void start()
})
watch(() => props.draft.revision.value, () => editor?.setValue(text.value, { protectedBlocks: props.draft.protectedBlocks.value }))
watch([readonly, busy], () => editor?.setReadonly(editorReadonly(), readonlyMessage()))
watch(diagnostics, items => editor?.setDiagnostics(items))

async function apply() {
  if (await props.draft.apply()) emit('applied')
  else if (errors.value) reveal(diagnostics.value.find(item => item.severity === 'error')!)
}
function reveal(item: MarkdownSourceDiagnostic) { editor?.revealLine(item.line) }
function requestReload() {
  if (dirty.value) confirmReload.value = true
  else void props.draft.reload()
}
function confirmDiscardAndReload() { confirmReload.value = false; void props.draft.reload() }

/** What the toolbar shows: one status line and the two actions. A host may render it in its own bar (the `toolbar` slot). */
const toolbar = computed<MarkdownSourceToolbar>(() => {
  const quiet = notice.value && !alertKinds.has(notice.value.kind) ? notice.value : undefined
  const [tone, message]: [MarkdownSourceToolbarTone, string] =
    loading.value ? ['loading', loadingMessage.value]
    : busy.value ? ['busy', t.saving]
    : quiet ? ['saved', NOTICES.value[quiet.kind] + (quiet.detail ? ` ${quiet.detail}` : '')]
    : readonly.value ? ['readonly', t.readOnly]
    : dirty.value ? ['dirty', t.dirtyStatus]
    : ['idle', '']
  return {
    tone, message, readonly: readonly.value, dirty: dirty.value, busy: busy.value,
    canApply: canApply.value && editorReady.value, canDiscard: dirty.value && !busy.value,
    applyLabel: markdownStrings.apply, discardLabel: t.discardChanges, applyHint: t.dirtyHint,
    apply, discard: () => props.draft.discard(),
  }
})
defineSlots<{ toolbar?: (props: MarkdownSourceToolbar) => unknown }>()

onMounted(() => { bindViewActivity(); void start() })
onBeforeUnmount(() => { clearTimeout(slowTimer); destroyEditor() })
</script>


<template>
  <!-- The workspace tab panel („Zdroj“) names this view; no second region here. -->
  <div class="md-source-panel">
    <!-- One status line and the actions, above the text. A host may place them in its own bar (the `toolbar` slot). -->
    <slot name="toolbar" v-bind="toolbar">
      <div class="md-source-toolbar">
        <span class="md-source-state" role="status"><Transition name="md-source-fade" mode="out-in"><span :key="toolbar.message" :data-tone="toolbar.tone">{{ toolbar.message }}</span></Transition></span>
        <template v-if="!readonly">
          <button type="button" class="md-btn" :disabled="!toolbar.canDiscard" @click="toolbar.discard">{{ t.discardChanges }}</button>
          <button type="button" class="md-btn-primary" :disabled="!toolbar.canApply" :title="t.dirtyHint" @click="apply">{{ markdownStrings.apply }}</button>
        </template>
      </div>
    </slot>
    <!-- The notices unfold and fold (height and opacity), so the text below never jumps; a leaving one keeps its words. -->
    <!-- A draft kept from an earlier visit (a crash, a closed tab): offered once, restored or dropped by the reader. -->
    <Transition name="md-source-reveal">
      <div v-if="backup && !readonly" class="md-source-reveal"><div>
        <div class="md-source-notice md-source-notice-backup" role="status">
          <span>{{ backup.current ? t.backupFound(backupTime) : t.backupFoundStale(backupTime) }}</span>
          <button type="button" class="md-btn" @click="draft.dropBackup()">{{ t.dropBackup }}</button>
          <button type="button" class="md-btn-primary" :disabled="busy" @click="draft.restoreBackup()">{{ t.restoreBackup }}</button>
        </div>
      </div></div>
    </Transition>
    <Transition name="md-source-reveal">
      <div v-if="alert" class="md-source-reveal"><div>
        <div class="md-source-notice" :class="'md-source-notice-' + alert.kind" role="alert">
          <span>{{ NOTICES[alert.kind] }}<template v-if="alert.detail"> {{ alert.detail }}</template></span>
          <button v-if="(stale || alert.kind === 'unavailable') && !readonly" type="button" class="md-btn" :disabled="busy" @click="requestReload">{{ t.reloadCurrent }}</button>
          <!-- A draft the page moved under: the current page merged in, conflicts marked in the text. -->
          <button v-if="(alert.kind === 'changed' || alert.kind === 'conflict') && dirty && !readonly" type="button" class="md-btn-primary" :disabled="busy" @click="draft.merge()">{{ t.mergeCurrent }}</button>
        </div>
      </div></div>
    </Transition>
    <div class="md-source-body" :aria-busy="loading || undefined">
      <div ref="host" class="md-source-editor" @focusin="setViewActive(true)" @focusout="onFocusOut" />
      <!-- Work in progress, once it takes a moment: a light passing along the top edge (standing still under reduced motion). -->
      <div v-if="loading && slow" class="md-source-progress" aria-hidden="true" />
      <!-- Monaco failed (offline, CSP): the text stays readable and selectable. -->
      <pre v-if="editorError" class="md-source-fallback" tabindex="0" :aria-label="t.fallbackAriaLabel(ariaLabel)">{{ text }}</pre>
    </div>
    <div v-if="loadError || editorError" class="md-source-error" role="alert">
      <span>{{ loadError || editorError }}</span>
      <button type="button" class="md-btn" @click="retry">{{ markdownStrings.retry }}</button>
    </div>
    <ul v-if="diagnostics.length" class="md-source-diagnostics" :aria-label="t.diagnosticsLabel">
      <li v-for="(item, index) in diagnostics" :key="index" :class="'md-source-diagnostic-' + item.severity">
        <button type="button" @click="reveal(item)">
          <span class="md-source-diagnostic-kind">{{ item.severity === 'error' ? t.errorKind : t.warningKind }}</span>
          {{ t.diagnosticLine(item.line, item.message) }}
        </button>
      </li>
    </ul>
    <MarkdownDraftConfirmation :open="confirmReload" :label="t.reloadCurrent" :message="t.reloadConfirmMessage"
      :discard-label="t.discardDraftAndLoad" @continue="confirmReload = false" @discard="confirmDiscardAndReload" />
  </div>
</template>

<style scoped>
.md-source-panel { container:md-source-panel / inline-size; height:100%; min-height:0; display:flex; flex-direction:column; color:var(--text,#102f36); background:var(--paper,#fff); font-family:var(--font-sans,inherit); }
.md-source-toolbar { display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:1px solid var(--line,#d4e4e7); }
.md-source-state { flex:1; min-width:0; font-size:12.5px; color:var(--text-dim,#49676e); }
.md-source-state > span { display:inline-flex; align-items:center; gap:7px; }
/* Unsaved work: a small accent dot before the words. */
.md-source-state > [data-tone=dirty]::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--accent,#58a9b9); }
.md-source-fade-enter-active, .md-source-fade-leave-active { transition:opacity var(--md-motion-fast) var(--md-motion-ease); }
.md-source-fade-enter-from, .md-source-fade-leave-to { opacity:0; }
/* An alert: a tinted card with a thin outline of its own colour, inside the panel, above the text. */
.md-source-notice { --tone:var(--amber,#b66b12); display:flex; align-items:center; gap:12px; margin:10px 12px 0; padding:9px 12px; font-size:13px; line-height:1.45;
  border:1px solid color-mix(in srgb, var(--tone) 32%, transparent); border-radius:var(--radius-sm,8px); background:color-mix(in srgb, var(--tone) 9%, var(--paper,#fff)); }
.md-source-reveal { display:grid; grid-template-rows:1fr; }
.md-source-reveal > div { min-height:0; overflow:hidden; }
.md-source-reveal-enter-active, .md-source-reveal-leave-active { transition:grid-template-rows var(--md-motion-base) var(--md-motion-ease), opacity var(--md-motion-base) var(--md-motion-ease); }
.md-source-reveal-enter-from, .md-source-reveal-leave-to { grid-template-rows:0fr; opacity:0; }
.md-source-notice > span { flex:1; }
.md-source-notice-error,.md-source-notice-invalid,.md-source-notice-conflict { --tone:var(--red,#b42318); }
.md-source-notice-backup { --tone:var(--accent,#58a9b9); }
.md-source-body { position:relative; flex:1; min-height:0; }
.md-source-editor { position:absolute; inset:0; }
.md-source-progress { position:absolute; inset:0 0 auto; z-index:1; height:2px; pointer-events:none;
  background:linear-gradient(90deg, transparent, var(--accent,#58a9b9), transparent); background-size:200% 100%;
  animation:md-fade-in var(--md-motion-base) var(--md-motion-ease), md-source-progress var(--md-motion-loop) var(--md-motion-ease-io) infinite; }
@keyframes md-source-progress { from { background-position:200% 0; } to { background-position:-200% 0; } }
.md-source-fallback { position:absolute; inset:0; margin:0; padding:12px 14px 12px 26px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere;
  font:13px/20px var(--font-mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace); color:var(--text,#102f36); background:var(--paper,#fff); }
.md-source-fallback:focus-visible { outline:var(--focus-ring,2px solid var(--accent,#58a9b9)); outline-offset:-2px; }
.md-source-error { display:flex; align-items:center; gap:12px; padding:10px 16px; font-size:13px; color:var(--red,#b42318); border-top:1px solid var(--line,#d4e4e7); }
.md-source-error > span { flex:1; }
.md-source-diagnostics { max-height:132px; overflow:auto; margin:0; padding:6px; list-style:none; border-top:1px solid var(--line,#d4e4e7); font-size:12.5px; }
.md-source-diagnostics button { width:100%; display:flex; gap:8px; padding:5px 8px; border:0; border-radius:var(--radius-sm,6px); background:transparent; color:var(--text,#102f36); font:inherit; text-align:left; cursor:pointer;
  transition:background-color var(--md-motion-fast) var(--md-motion-ease); }
@media (hover:hover) and (pointer:fine) { .md-source-diagnostics button:hover { background:var(--bg-3,#e2eef0); } }
.md-source-diagnostics button:focus-visible { outline:var(--focus-ring,2px solid var(--accent,#58a9b9)); outline-offset:-2px; }
.md-source-diagnostic-kind { flex:none; font-weight:600; }
.md-source-diagnostic-error .md-source-diagnostic-kind { color:var(--red,#b42318); }
.md-source-diagnostic-warning .md-source-diagnostic-kind { color:var(--amber,#b66b12); }
@container md-source-panel (max-width:600px) { .md-source-toolbar { flex-wrap:wrap; } .md-source-state { flex-basis:100%; } .md-source-notice { flex-wrap:wrap; } }
</style>