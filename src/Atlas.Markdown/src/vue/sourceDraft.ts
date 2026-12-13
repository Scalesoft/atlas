import { toValue, type ComputedRef, type Ref } from 'vue'
import type { MarkdownRichValue } from '../core'
import type { JSONContent } from '@tiptap/core'
import type { MarkdownSourceDiagnostic, MarkdownSourceProtectedRange, MarkdownSourceSession } from '../source'
import { sourceStrings } from '../ui/strings/source'
import type { MarkdownSourceBackup, MarkdownSourceBackupOffer, MarkdownSourceDraftOptions, MarkdownSourceDraftStatus, MarkdownSourceNotice, MarkdownSourceSaveResult } from './useMarkdownSourceDraft'

// The page source draft's behaviour, loaded on the first `open()` (docs/page-source-editor.md). The
// eager `useMarkdownSourceDraft` shell owns the reactive state; this module drives it.
export interface SourceDraftState {
  text: Ref<string>
  baseText: Ref<string>
  protectedBlocks: Ref<readonly MarkdownSourceProtectedRange[]>
  diagnostics: Ref<readonly MarkdownSourceDiagnostic[]>
  status: Ref<MarkdownSourceDraftStatus>
  notice: Ref<MarkdownSourceNotice | undefined>
  stale: Ref<boolean>
  busy: Ref<boolean>
  revision: Ref<number>
  /** Only a moved base blocks Apply; with 'live-edits' the same draft may simply be retried. */
  staleReason: Ref<'changed' | 'conflict' | 'live-edits' | undefined>
  /**
   * The reader works in the source editor (focus inside, reported by `MarkdownSourcePanel`). A clean
   * draft then does not follow a moved base, which would reset their cursor, scroll and undo; it
   * follows when they leave, and turns stale if they start editing first.
   */
  viewActive: Ref<boolean>
  dirty: ComputedRef<boolean>
  canApply: ComputedRef<boolean>
  /** A kept draft found on open (options.backup). */
  backup: Ref<MarkdownSourceBackupOffer | undefined>
}
export interface SourceDraftController {
  open(): Promise<boolean>
  apply(): Promise<boolean>
  discard(): void
  reload(): Promise<boolean>
  merge(): Promise<boolean>
  close(): void
  reconcile(): void
  restoreBackup(): void
  dropBackup(): void
  /** The text changed: written to the backup once typing pauses. */
  textChanged(): void
  /** Writes a pending backup now (the tab is closing). */
  flushBackup(): void
}

const loadSource = () => import('../source')

// Rich values are immutable snapshots, so each one is serialized at most once (the base is compared on
// every host change, a large page must not be re-stringified per keystroke of a collaborator).
const canonicalCache = new WeakMap<object, string>()
/** Key-order independent JSON identity: a server round trip may reorder keys of the same page. */
function canonical(value: MarkdownRichValue): string {
  let key = canonicalCache.get(value)
  if (key === undefined) {
    key = JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item)
    canonicalCache.set(value, key)
  }
  return key
}
const sameValue = (left: MarkdownRichValue | undefined, right: MarkdownRichValue | undefined) =>
  left === right || (!!left && !!right && canonical(left) === canonical(right))

export function createSourceDraftController(state: SourceDraftState, options: MarkdownSourceDraftOptions): SourceDraftController {
  const { text, baseText, protectedBlocks, diagnostics, status, notice, stale, busy, revision, staleReason, viewActive, dirty, canApply, backup } = state
  let session: MarkdownSourceSession | undefined
  let base: MarkdownRichValue | undefined
  let generation = 0
  let pendingOpen: Promise<boolean> | undefined
  let saving: AbortController | undefined
  // The page before our own successful save, while the host has not shown the saved one yet.
  let superseded: MarkdownRichValue | undefined
  let refresh: ReturnType<typeof setTimeout> | undefined
  // The backup (options.backup): the kept draft offered on open, the pause before writing, and the text of the page a restored
  // stale draft was made from (it stays its base in the backup, so it is never offered as current).
  let offered: MarkdownSourceBackup | undefined
  let backupTimer: ReturnType<typeof setTimeout> | undefined
  let backupBase: string | undefined
  /** The text last written to the backup: closing writes a newer one even when the pause has not started yet. */
  let backedUp: string | undefined
  const BACKUP_PAUSE = 400

  function writeBackup() {
    clearTimeout(backupTimer); backupTimer = undefined
    // Until the reader decides about a kept draft, it is not overwritten by what they type meanwhile.
    if (!options.backup || status.value !== 'ready' || offered) return
    backedUp = dirty.value ? text.value : undefined
    options.backup.save(dirty.value ? { text: text.value, base: backupBase ?? baseText.value, savedAt: Date.now() } : undefined)
  }
  function textChanged() {
    if (!options.backup || status.value !== 'ready' || offered) return
    clearTimeout(backupTimer); backupTimer = setTimeout(writeBackup, BACKUP_PAUSE)
  }
  function flushBackup() { if (backupTimer !== undefined || (dirty.value && backedUp !== text.value)) writeBackup() }
  /** Nothing unsaved any more (applied or discarded): the backup goes, unless a kept draft still waits for the reader. */
  function clearBackup() {
    clearTimeout(backupTimer); backupTimer = undefined; backupBase = undefined; backedUp = undefined
    if (!offered) options.backup?.save(undefined)
  }
  function offerBackup() {
    const kept = options.backup?.load()
    if (!kept) return
    // Nothing to give back: the kept text is the page itself.
    if (kept.text === kept.base || kept.text === text.value) { options.backup!.save(undefined); return }
    offered = kept
    backup.value = { savedAt: kept.savedAt, current: kept.base === baseText.value }
  }
  function restoreBackup() {
    const kept = offered
    if (!kept || status.value !== 'ready' || busy.value) return
    offered = undefined; backup.value = undefined
    text.value = kept.text; diagnostics.value = []
    revision.value++
    // Made on a page changed since: readable, never applied over those changes (Načíst aktuální verzi drops it).
    if (kept.base !== baseText.value) { backupBase = kept.base; markStale('changed'); notice.value = { kind: 'changed' } }
    writeBackup()
  }
  function dropBackup() {
    if (!offered) return
    offered = undefined; backup.value = undefined
    options.backup?.save(undefined)
    textChanged()
  }

  const current = () => toValue(options.value)
  const create = async (value: MarkdownRichValue) => (await loadSource()).createMarkdownSourceSession({ value, plugins: toValue(options.plugins) })
  function markStale(reason: 'changed' | 'conflict' | 'live-edits') {
    // A moved base outranks a retryable failure.
    if (reason === 'live-edits' && staleReason.value) return
    stale.value = true; staleReason.value = reason
  }
  function install(next: MarkdownSourceSession, value: MarkdownRichValue) {
    session?.destroy()
    session = next; base = value; backupBase = undefined
    baseText.value = next.text; text.value = next.text; protectedBlocks.value = next.protectedBlocks
    stale.value = false; staleReason.value = undefined
    status.value = 'ready'
    revision.value++
    reconcile()
  }
  // The value may have moved while a session was being built or a save was in flight. A clean draft
  // follows it (debounced: someone may be typing in the document) unless the reader is in the editor;
  // a dirty one becomes stale.
  function reconcile() {
    clearTimeout(refresh)
    if (status.value !== 'ready' || busy.value) return
    const value = current()
    if (sameValue(value, base)) { superseded = undefined; return }
    if (superseded && sameValue(value, superseded)) return
    superseded = undefined
    if (dirty.value) {
      // A conflict already explains the moved base; keep its message.
      if (staleReason.value !== 'conflict') notice.value = { kind: 'changed' }
      markStale('changed')
    }
    else if (!viewActive.value) refresh = setTimeout(() => { if (!dirty.value && !viewActive.value && !sameValue(current(), base)) void regenerate() }, 250)
  }
  async function regenerate(value = current()): Promise<boolean> {
    const token = ++generation
    const draftAtStart = text.value
    try {
      const next = await create(value)
      if (token !== generation) { next.destroy(); return false }
      // The user typed while it was built: keep the draft on its old base and say so.
      if (text.value !== draftAtStart && text.value !== baseText.value) {
        next.destroy(); markStale('changed'); notice.value = { kind: 'changed' }
        return false
      }
      install(next, value)
      return true
    } catch {
      if (token === generation) notice.value = { kind: 'unavailable' }
      return false
    }
  }

  function open(): Promise<boolean> {
    if (status.value === 'ready') return Promise.resolve(true)
    if (pendingOpen) return pendingOpen
    status.value = 'loading'; notice.value = undefined
    // Opening the source is the user's intent: fetch the editor while the session is built.
    loadSource().then(source => source.prefetchSourceEditor(), () => { /* create() reports it */ })
    const token = ++generation
    const value = current()
    const opening = pendingOpen = create(value).then(next => {
      if (token !== generation) { next.destroy(); return false }
      install(next, value)
      offerBackup()
      return true
    }, () => {
      if (token === generation) status.value = 'error'
      return false
    }).finally(() => { if (pendingOpen === opening) pendingOpen = undefined })
    return opening
  }

  /**
   * `[[Název]]` as Markdown written over MCP reads it (RichMarkdownMerge `PageLink`): the one page the reader may link whose title it
   * is, whatever the case, as a page reference; several or none leave it text with a warning. Written as that page's link, which the
   * session takes back as the reference.
   */
  async function linkPageTitles(source: string, signal: AbortSignal) {
    const pages = toValue(options.pages)
    const links = pages && session ? session.pageTitleLinks(source) : []
    const pageReferences: JSONContent[] = [], warnings: MarkdownSourceDiagnostic[] = []
    if (!pages || !links.length) return { text: source, pageReferences, warnings }
    const lookups = new Map<string, Promise<readonly { id: string; title: string; url: string }[]>>()
    const matches = async (title: string) => {
      const key = title.toLocaleLowerCase()
      if (!lookups.has(key)) lookups.set(key, pages.search(title, { signal }).then(found => found.filter(page => page.title.toLocaleLowerCase() === key)))
      return lookups.get(key)!
    }
    let result = '', at = 0
    for (const link of links) {
      const found = await matches(link.title)
      result += source.slice(at, link.index)
      at = link.index + link.length
      if (found.length === 1) {
        const page = found[0]!
        pageReferences.push({ type: 'pageReference', attrs: { id: page.id, title: page.title, url: page.url } })
        const address = /^[^\s()<>]+$/u.test(page.url) ? page.url : `<${page.url}>`
        // Every character the editor's dialect reads (marks, ==, $math$, :emoji:) escaped: the link's text is the title as it is.
        result += `[${page.title.replace(/[\\`*_~<>&[\]!=$:]/g, '\\$&')}](${address})`
      } else {
        result += source.slice(link.index, at)
        warnings.push({ line: link.line, severity: 'warning',
          message: found.length ? sourceStrings.pageLinkAmbiguous(link.title) : sourceStrings.pageLinkMissing(link.title) })
      }
    }
    return { text: result + source.slice(at), pageReferences, warnings }
  }

  async function apply(): Promise<boolean> {
    if (!canApply.value || !session) return false
    const typed = text.value
    let linked: Awaited<ReturnType<typeof linkPageTitles>>
    if (toValue(options.pages) && session.pageTitleLinks(typed).length) {
      const token = generation
      const controller = saving = new AbortController()
      busy.value = true
      try { linked = await linkPageTitles(typed, controller.signal) }
      catch {
        // The pages could not be asked (offline): the links stay text, and the source says so on their lines.
        linked = { text: typed, pageReferences: [], warnings: session.pageTitleLinks(typed).map(link => ({ line: link.line, severity: 'warning' as const,
          message: sourceStrings.pageLinkUnchecked(link.title) })) }
      }
      finally { if (saving === controller) saving = undefined; busy.value = false }
      if (controller.signal.aborted || token !== generation || !session || text.value !== typed) return false
    } else linked = { text: typed, pageReferences: [], warnings: [] }
    const result = session.apply(linked.text, { pageReferences: linked.pageReferences })
    diagnostics.value = [...result.diagnostics, ...linked.warnings].sort((left, right) => left.line - right.line)
    if (!result.ok) { notice.value = { kind: 'invalid' }; return false }
    if (!result.changed) {
      // Same page, other spelling (e.g. whitespace): nothing to save.
      baseText.value = text.value
      notice.value = { kind: 'unchanged' }
      return true
    }
    const token = generation
    const submitted = text.value
    const controller = saving = new AbortController()
    busy.value = true; notice.value = undefined
    let outcome: Exclude<MarkdownSourceSaveResult, void>
    try {
      outcome = (await options.save(result.value, submitted, { signal: controller.signal, base: base! })) ?? { ok: true }
    } catch (error) {
      const failure = error as { status?: unknown; message?: unknown } | undefined
      outcome = { ok: false, reason: failure?.status === 409 ? 'conflict' : 'error', message: typeof failure?.message === 'string' ? failure.message : undefined }
    } finally {
      if (saving === controller) saving = undefined
      busy.value = false
    }
    // Closed (tab gone, permission lost) while the request ran: nothing is left to update.
    if (controller.signal.aborted || token !== generation) return false
    if (outcome.ok) {
      superseded = base
      notice.value = { kind: 'saved' }
      clearBackup()
      // The saved page is the new base. It regenerates the text, so the editor starts a fresh history.
      await regenerate(result.value)
      notice.value = { kind: 'saved' }
      return true
    }
    if (outcome.reason !== 'error') markStale(outcome.reason)
    notice.value = { kind: outcome.reason, detail: outcome.message }
    reconcile()
    return false
  }

  function discard() {
    // A save in flight owns the text it submitted; its outcome decides what happens next.
    if (status.value !== 'ready' || busy.value) return
    text.value = baseText.value
    diagnostics.value = []; notice.value = undefined
    revision.value++
    clearBackup()
    const value = current()
    if (!sameValue(value, base) && !(superseded && sameValue(value, superseded))) void regenerate(value)
    else if (staleReason.value === 'live-edits') { stale.value = false; staleReason.value = undefined }
  }

  async function reload(): Promise<boolean> {
    if (status.value !== 'ready' || busy.value) return false
    diagnostics.value = []; notice.value = undefined
    return regenerate()
  }

  async function merge(): Promise<boolean> {
    if (status.value !== 'ready' || busy.value) return false
    const value = current()
    // Refused (409) on a version that has not arrived yet: merging with the same page would only lift the block, and Apply would
    // then overwrite the version that won.
    if (staleReason.value === 'conflict' && sameValue(value, base)) return false
    const token = ++generation
    try {
      const next = await create(value)
      if (token !== generation) { next.destroy(); return false }
      // The draft as it is now, from the page text it was written on (a restored backup keeps its own).
      const merged = next.mergeDraft(backupBase ?? baseText.value, text.value)
      install(next, value)
      text.value = merged.text; diagnostics.value = merged.diagnostics
      revision.value++
      notice.value = { kind: merged.diagnostics.length ? 'merge-conflicts' : 'merged' }
      // The page may have moved again while the session was built: now dirty, the draft turns stale.
      reconcile()
      return true
    } catch {
      if (token === generation) notice.value = { kind: 'unavailable' }
      return false
    }
  }

  function close() {
    // Closing with unsaved text (the tab, a lost permission) keeps it for the next open.
    flushBackup()
    offered = undefined; backup.value = undefined; backupBase = undefined
    generation++; clearTimeout(refresh); superseded = undefined
    saving?.abort(); saving = undefined
    session?.destroy(); session = undefined; base = undefined; pendingOpen = undefined
    text.value = ''; baseText.value = ''; protectedBlocks.value = []; diagnostics.value = []
    status.value = 'closed'; notice.value = undefined
    stale.value = false; staleReason.value = undefined; busy.value = false
  }

  return { open, apply, discard, reload, merge, close, reconcile, restoreBackup, dropBackup, textChanged, flushBackup }
}
