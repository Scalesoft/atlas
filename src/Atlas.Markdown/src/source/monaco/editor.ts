// The generic Monaco source editor: the one lazy chunk behind `mountSourceEditor` in `src/source/index.ts`
// (with slim.ts, styles.ts, environment.ts and protectedBlocks.ts; vite.config.ts keeps them together).
// View-specific language services arrive through `options.setup`, loaded by the view in its own chunk.
import { monaco } from './slim'
import { installMonacoStyles, registerMonacoStyle } from './styles'
import { acquireMonacoEnvironment, registerWorker } from './environment'
import { attachProtectedBlocks, type ProtectedBlocksHandle } from './protectedBlocks'
import { minimalEdit } from './minimalEdit'
import type { SourceDiagnostic, SourceDisposable, SourceEditor, SourceEditorOptions, SourceLanguage, SourceProtectedBlock } from '../index'
import type { ProtectedFenceSyntax } from '../protectedFence'
// Type only: the eager entry's modules stay out of this chunk.
import type { SourceLook } from '../skeleton'
import { insideFence, markdownCompletions, SOURCE_COMPLETION_LABELS } from '../markdownCompletion'

// Collaborators' carets (setPeers): a bar in the person's colour as tall as a line, the name above it, as on the page (collaboration.css).
registerMonacoStyle(`
.monaco-editor .md-source-peer { --caret-color: var(--caret-light); position: relative; width: 0; margin-left: -1px; border-inline: 1px solid var(--caret-color); pointer-events: none; }
.monaco-editor.vs-dark .md-source-peer { --caret-color: var(--caret-dark); }
.monaco-editor .md-source-peer-label { position: absolute; bottom: 100%; left: -1px; padding: 1px 6px; border-radius: 4px 4px 4px 0; font: 600 10px/1.4 var(--font-mono, monospace); white-space: nowrap; color: #fff; background-color: var(--caret-color); user-select: none; }
.monaco-editor .md-source-peer[data-first-line] .md-source-peer-label { bottom: auto; top: 100%; border-radius: 0 4px 4px 4px; }
`)

const extensions: Record<SourceLanguage, string> = { yaml: 'yaml', json: 'json', markdown: 'md', mermaid: 'mmd' }
const severities = { error: monaco.MarkerSeverity.Error, warning: monaco.MarkerSeverity.Warning, info: monaco.MarkerSeverity.Info }
let nextModelId = 0
type SourceViewOptions = monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions

// Markdown needs no language worker: without word-based and quick suggestions nothing asks for
// `editorWorkerService`, so opening a page source starts no worker at all.
// Markdown's own completion (markdownCompletion.ts) answers its trigger characters, typing (a page title after `[[`) and
// Ctrl+Space in the main thread; it offers nothing elsewhere, so typing text shows no list.
const markdownOptions: SourceViewOptions = {
  wordBasedSuggestions: 'off', quickSuggestions: { other: 'on', comments: 'on', strings: 'on' }, suggestOnTriggerCharacters: true,
}

/** What the Markdown completion of one model needs: the host's words and pages. */
const completionHosts = new WeakMap<monaco.editor.ITextModel, Pick<SourceEditorOptions, 'pages' | 'labels'>>()
let completionRegistered = false
function registerMarkdownCompletion() {
  if (completionRegistered) return
  completionRegistered = true
  const { CompletionItemKind: Kind, CompletionItemInsertTextRule: InsertTextRule, CompletionTriggerKind } = monaco.languages
  const kinds = { component: Kind.Module, language: Kind.Value, callout: Kind.EnumMember, block: Kind.Snippet }
  monaco.languages.registerCompletionItemProvider('markdown', {
    triggerCharacters: ['`', '~', '[', '!'],
    async provideCompletionItems(model, position, context, token) {
      const host = completionHosts.get(model)
      if (!host) return { suggestions: [] }
      const labels = host.labels?.completion
      const result = markdownCompletions(model.getLineContent(position.lineNumber), position.column, {
        explicit: context.triggerKind === CompletionTriggerKind.Invoke, labels,
        insideFence: () => insideFence(line => model.getLineContent(line), position.lineNumber),
      })
      if (!result) return { suggestions: [] }
      const range = (from: number, to = position.column) => new monaco.Range(position.lineNumber, from, position.lineNumber, to)
      if (!('query' in result)) {
        return { suggestions: result.map((item, index) => ({
          label: { label: item.label, description: item.detail }, kind: kinds[item.kind], insertText: item.insert,
          insertTextRules: InsertTextRule.InsertAsSnippet, range: range(item.from), sortText: String(index).padStart(3, '0'),
          // A word typed after the fence filters by the name (the fence is outside the range); the bare fence then drops out.
          filterText: item.label.replace(/^[`~]+/, ''),
        })) }
      }
      if (!host.pages) return { suggestions: [] }
      const controller = new AbortController()
      token.onCancellationRequested(() => controller.abort())
      const pages = await host.pages.search(result.query, { signal: controller.signal }).catch(() => [])
      const typed = model.getValueInRange(range(result.from))
      return { incomplete: true, suggestions: pages.map((page, index) => ({
        label: { label: page.title, description: page.detail }, detail: (labels ?? SOURCE_COMPLETION_LABELS).page, kind: Kind.Reference,
        // Brackets in a title would end the link text early.
        insertText: `[${page.title.replace(/[[\]\\]/g, '\\$&')}](${page.url})`,
        filterText: typed + page.title, sortText: String(index).padStart(3, '0'), range: range(result.from, result.to),
      })) }
    },
  })
}
// Monaco's defaults, restated so a language switch away from Markdown restores them.
const codeOptions: SourceViewOptions = {
  wordBasedSuggestions: 'matchingDocuments', quickSuggestions: { other: 'on', comments: 'off', strings: 'off' },
  suggestOnTriggerCharacters: true,
}

// Mermaid: the view's own completion, no word suggestions (they would start the editor worker).
const mermaidOptions: SourceViewOptions = { ...codeOptions, wordBasedSuggestions: 'off' }

function editorOptions(language: SourceLanguage): SourceViewOptions {
  return language === 'markdown' ? markdownOptions : language === 'mermaid' ? mermaidOptions : codeOptions
}

/**
 * Monaco's light or dark theme with the host's surface: its paper, text, line, accent and selection colours, so the editor
 * reads as part of the page. Token (syntax) colours stay Monaco's. Defined again on every mount: the theme is page-wide and
 * the last host wins, which is the one the reader looks at. Without a canvas (tests) the plain theme stays.
 */
let definedTheme = ''
function hostTheme(host: HTMLElement): string {
  const view = host.ownerDocument.defaultView
  const dark = !!view?.getComputedStyle(host).colorScheme.includes('dark')
  const base = dark ? 'vs-dark' : 'vs'
  const canvas = host.ownerDocument.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = view && 'CanvasRenderingContext2D' in view ? canvas.getContext('2d', { willReadFrequently: true }) : null
  if (!context) return base
  const probe = host.ownerDocument.createElement('span')
  probe.style.display = 'none'
  host.append(probe)
  // Any CSS colour the host gives (a variable, color-mix) as #rrggbbaa: the browser resolves it, a pixel reads it back.
  const hex = (css: string) => {
    probe.style.color = ''
    probe.style.color = css
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = view!.getComputedStyle(probe).color
    context.fillRect(0, 0, 1, 1)
    return '#' + [...context.getImageData(0, 0, 1, 1).data].map(part => part.toString(16).padStart(2, '0')).join('')
  }
  const paper = 'var(--paper, Canvas)', text = 'var(--text, CanvasText)', accent = 'var(--accent, #58a9b9)'
  const colors: Record<string, string> = {
    'editor.background': hex(paper), 'editorGutter.background': hex(paper),
    'editor.foreground': hex(text),
    'editorLineNumber.foreground': hex(`color-mix(in srgb, var(--text-dim, GrayText) 70%, transparent)`),
    'editorLineNumber.activeForeground': hex(text),
    'editor.lineHighlightBackground': hex(`color-mix(in srgb, ${text} 4%, transparent)`), 'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': hex(`color-mix(in srgb, ${accent} 24%, transparent)`),
    'editor.inactiveSelectionBackground': hex(`color-mix(in srgb, ${accent} 14%, transparent)`),
    'editorCursor.foreground': hex(accent),
    'editorIndentGuide.background1': hex('var(--line, #d4e4e7)'),
    'editorWidget.background': hex(paper), 'editorWidget.border': hex('var(--line, #d4e4e7)'),
    'editorSuggestWidget.background': hex(paper), 'editorSuggestWidget.border': hex('var(--line, #d4e4e7)'),
    'editorSuggestWidget.foreground': hex(text),
    'editorSuggestWidget.selectedBackground': hex(`color-mix(in srgb, ${accent} 16%, ${paper})`),
    'editorSuggestWidget.selectedForeground': hex(text), 'editorSuggestWidget.selectedIconForeground': hex(text),
    'editorSuggestWidget.highlightForeground': hex(accent), 'editorSuggestWidget.focusHighlightForeground': hex(accent),
    'editorHoverWidget.background': hex(paper), 'editorHoverWidget.border': hex('var(--line, #d4e4e7)'),
    'scrollbarSlider.background': hex(`color-mix(in srgb, ${text} 14%, transparent)`),
    'scrollbarSlider.hoverBackground': hex(`color-mix(in srgb, ${text} 22%, transparent)`),
    'scrollbarSlider.activeBackground': hex(`color-mix(in srgb, ${text} 30%, transparent)`),
    'focusBorder': '#00000000',
  }
  probe.remove()
  // Defined only when it changed: setting a theme repaints every editor on the page.
  const key = base + JSON.stringify(colors)
  if (key !== definedTheme) {
    definedTheme = key
    monaco.editor.defineTheme('atlas-source', { base, inherit: true, rules: [], colors })
  }
  return 'atlas-source'
}


/**
 * Mounts Monaco into `host`. Loaded only through `mountSourceEditor` (the skeleton lives there), which
 * also hands over the protected-fence syntax it shares with the headless session.
 */
export async function mountSourceEditor(host: HTMLElement, options: SourceEditorOptions, fence: ProtectedFenceSyntax, look: SourceLook): Promise<SourceEditor> {
  installMonacoStyles(host)
  const releaseEnvironment = acquireMonacoEnvironment()
  const owned: SourceDisposable[] = []
  let model: monaco.editor.ITextModel | undefined
  let editor: monaco.editor.IStandaloneCodeEditor | undefined
  let protection: ProtectedBlocksHandle | undefined
  let destroyed = false
  const cleanup = () => {
    protection?.dispose()
    for (const item of owned.splice(0).reverse()) { try { item.dispose() } catch { /* keep releasing the rest */ } }
    editor?.dispose(); model?.dispose(); releaseEnvironment()
  }
  try {
    const setup = await options.setup?.(monaco, {
      registerWorker(label, create, workerOptions) { const registration = registerWorker(label, create, workerOptions); owned.push(registration); return registration },
    })
    if (setup) owned.push(setup)
    let language = options.language
    const scope = (options.modelScope ?? 'source').replace(/[^\w-]/g, '_')
    const uri = monaco.Uri.parse(`file:///__atlas_${scope}__/${Date.now()}-${++nextModelId}/source.${extensions[language]}`)
    model = monaco.editor.createModel(options.value, language, uri)
    const readonlyMessage = (message?: string) => message ? { value: message } : undefined
    editor = monaco.editor.create(host, {
      model,
      ariaLabel: options.ariaLabel, accessibilitySupport: 'on',
      readOnly: options.readonly === true, readOnlyMessage: readonlyMessage(options.readOnlyMessage),
      automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false,
      theme: hostTheme(host),
      // The host's type and rhythm (the skeleton is laid out the same) and a quiet frame: no ruler border, no scroll shadows.
      fontFamily: look.fontFamily, fontSize: look.fontSize, lineHeight: look.lineHeight, padding: { top: look.padding, bottom: look.padding },
      lineNumbersMinChars: 3 /* skeleton.ts SOURCE_LINE_NUMBER_DIGITS */, overviewRulerBorder: false, hideCursorInOverviewRuler: true,
      scrollbar: { useShadows: false, verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
      // Suggestions and hovers are not clipped by a rounded host that hides its overflow.
      fixedOverflowWidgets: true,
      wordWrap: 'on', tabSize: 2, insertSpaces: true, glyphMargin: false,
      ...editorOptions(language),
    })
    const mountedModel = model, mountedEditor = editor
    // The eager entry finds the surface by this mark to fade it in (it never names Monaco's classes: bundle-report.mjs).
    const surface = mountedEditor.getDomNode()
    if (surface) surface.dataset.sourceSurface = ''
    // The page switches light and dark on its root (an attribute or class) or follows the system: the theme follows, once per frame.
    const view = host.ownerDocument.defaultView
    if (view) {
      let frame = 0
      const retheme = () => { view.cancelAnimationFrame(frame); frame = view.requestAnimationFrame(() => { const before = definedTheme; const theme = hostTheme(host); if (definedTheme !== before) monaco.editor.setTheme(theme) }) }
      const observer = new view.MutationObserver(retheme)
      for (const root of [host.ownerDocument.documentElement, host.ownerDocument.body]) observer.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-mode', 'data-theme'] })
      const scheme = view.matchMedia?.('(prefers-color-scheme: dark)')
      scheme?.addEventListener('change', retheme)
      owned.push({ dispose: () => { observer.disconnect(); scheme?.removeEventListener('change', retheme); view.cancelAnimationFrame(frame) } })
    }
    // Esc with nothing of the editor's own to dismiss (the find box, suggestions, a selection, more cursors, a message,
    // marker navigation, a snippet, a running format) goes to the host. Monaco prevents the default of every Esc itself,
    // so a host cannot tell the two apart from outside.
    // Actions, not commands: `addCommand` binds its key in the page-wide keybinding service for every editor and is never released,
    // so with several editors mounted (a page of diagrams) the last one's handler took every editor's key. An action is this editor's.
    const bind = (id: string, keybinding: number, run: () => void, keybindingContext?: string) =>
      owned.push(mountedEditor.addAction({ id: `atlas.source.${id}`, label: id, keybindings: [keybinding], keybindingContext, run }))
    if (options.onEscape) bind('escape', monaco.KeyCode.Escape, () => options.onEscape!(),
      '!findWidgetVisible && !suggestWidgetVisible && !editorHasSelection && !editorHasMultipleSelections && !messageVisible && !markersNavigationVisible && !inSnippetMode && !cancellableOperation')
    let original = options.value
    let changed = false
    let programmatic = false
    const enableProtection = (blocks: readonly SourceProtectedBlock[]) => {
      protection ??= attachProtectedBlocks(monaco, mountedEditor, mountedModel, host, { fence, onRejected: block => options.onProtectedEditRejected?.(block), labels: options.labels })
      protection.set(blocks)
    }
    if (options.protectedBlocks) enableProtection(options.protectedBlocks)
    registerMarkdownCompletion()
    completionHosts.set(mountedModel, { pages: options.pages, labels: options.labels })
    const { history, transformPaste } = options
    if (history) {
      bind('undo', monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => history.undo())
      bind('redo', monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, () => history.redo())
      bind('redoShift', monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, () => history.redo())
    }
    if (transformPaste) {
      // Capture: the host sees the paste before Monaco's own textarea takes it.
      const paste = (event: ClipboardEvent) => {
        const text = event.clipboardData?.getData('text/plain')
        if (!text || mountedEditor.getOption(monaco.editor.EditorOption.readOnly)) return
        const result = transformPaste(text, mountedModel.getValue())
        if (!result) return
        event.preventDefault(); event.stopPropagation()
        const ranges = result.replaceAll ? [mountedModel.getFullModelRange()] : mountedEditor.getSelections() ?? []
        mountedEditor.pushUndoStop()
        mountedEditor.executeEdits('paste', ranges.map(range => ({ range, text: result.text, forceMoveMarkers: true })))
        mountedEditor.pushUndoStop()
      }
      host.addEventListener('paste', paste, true)
      owned.push({ dispose: () => host.removeEventListener('paste', paste, true) })
    }
    // The own caret for the host to share, and collaborators' carets as widgets: a bar as tall as a line and the name above it.
    const onCaret = options.onCaret
    if (onCaret) {
      const report = () => {
        const selection = mountedEditor.getSelection()
        if (!selection || !mountedEditor.hasTextFocus()) return
        onCaret({ anchor: mountedModel.getOffsetAt({ lineNumber: selection.selectionStartLineNumber, column: selection.selectionStartColumn }), head: mountedModel.getOffsetAt(selection.getPosition()) })
      }
      owned.push(mountedEditor.onDidChangeCursorSelection(report), mountedEditor.onDidFocusEditorText(report), mountedEditor.onDidBlurEditorText(() => onCaret(undefined)))
    }
    const peers = new Map<string, { widget: monaco.editor.IContentWidget; node: HTMLElement; label: HTMLElement; position: monaco.IPosition }>()
    owned.push({ dispose: () => { for (const peer of peers.values()) mountedEditor.removeContentWidget(peer.widget); peers.clear() } })
    owned.push(mountedModel.onDidChangeContent(() => {
      if (programmatic) return
      changed = true
      options.onChange?.(mountedModel.getValue())
    }))
    const setLanguage = (next: SourceLanguage) => {
      if (next === language) return
      language = next
      monaco.editor.setModelLanguage(mountedModel, next)
      mountedEditor.updateOptions(editorOptions(next))
    }
    return {
      // The exact original text (line endings included) until the user edits.
      getValue: () => changed ? mountedModel.getValue() : original,
      setValue(value, valueOptions = {}) {
        if (destroyed) return
        programmatic = true
        try {
          mountedModel.setValue(value)
          original = value; changed = false
          if (valueOptions.language) setLanguage(valueOptions.language)
        } finally { programmatic = false }
        // Without new blocks the known ones stay; the content change already re-scanned them.
        if (valueOptions.protectedBlocks) enableProtection(valueOptions.protectedBlocks)
      },
      syncValue(value) {
        if (destroyed) return
        const edit = minimalEdit(mountedModel.getValue(), value)
        if (edit) {
          programmatic = true
          try {
            const start = mountedModel.getPositionAt(edit.start), end = mountedModel.getPositionAt(edit.end)
            mountedModel.applyEdits([{ range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column), text: edit.text }])
          } finally { programmatic = false }
        }
        original = value; changed = false
      },
      setLanguage(next) { if (!destroyed) setLanguage(next) },
      setDiagnostics(diagnostics: readonly SourceDiagnostic[], owner = 'atlas-source') {
        if (destroyed) return
        const lines = mountedModel.getLineCount()
        const clamp = (line: number) => Math.min(Math.max(Math.trunc(line) || 1, 1), lines)
        monaco.editor.setModelMarkers(mountedModel, owner, diagnostics.map(item => {
          const startLineNumber = clamp(item.line)
          const endLineNumber = clamp(item.endLine ?? item.line)
          return {
            severity: severities[item.severity] ?? monaco.MarkerSeverity.Error,
            message: item.message,
            source: item.source,
            startLineNumber, startColumn: item.column ?? 1,
            endLineNumber, endColumn: item.endColumn ?? mountedModel.getLineMaxColumn(endLineNumber),
          }
        }))
      },
      setReadonly(readonly, message) {
        if (!destroyed) mountedEditor.updateOptions({ readOnly: readonly, readOnlyMessage: readonlyMessage(message) })
      },
      setPeers(list) {
        if (destroyed) return
        const ids = new Set(list.map(peer => peer.id))
        for (const [id, peer] of peers) if (!ids.has(id)) { mountedEditor.removeContentWidget(peer.widget); peers.delete(id) }
        for (const item of list) {
          const position = mountedModel.getPositionAt(item.offset)
          let peer = peers.get(item.id)
          if (!peer) {
            const node = host.ownerDocument.createElement('div'), label = host.ownerDocument.createElement('div')
            node.className = 'md-source-peer'; label.className = 'md-source-peer-label'; node.append(label)
            const shown = { node, label, position, widget: undefined as unknown as monaco.editor.IContentWidget }
            // Inside the editor: Monaco places an EXACT widget that may overflow relative to the editor, but fixedOverflowWidgets makes it
            // position: fixed, so the caret landed off by the editor's own offset. The first line has no room above it; its name goes below.
            shown.widget = { getId: () => `atlas.source.peer.${item.id}`, getDomNode: () => node,
              getPosition: () => ({ position: shown.position, preference: [monaco.editor.ContentWidgetPositionPreference.EXACT] }) }
            peer = shown; peers.set(item.id, peer); mountedEditor.addContentWidget(peer.widget)
          }
          peer.position = position; peer.label.textContent = item.name; peer.node.toggleAttribute('data-first-line', position.lineNumber === 1)
          peer.node.style.setProperty('--caret-light', item.light); peer.node.style.setProperty('--caret-dark', item.dark)
          peer.node.style.height = `${mountedEditor.getOption(monaco.editor.EditorOption.lineHeight)}px`
          mountedEditor.layoutContentWidget(peer.widget)
        }
      },
      revealLine(line, revealOptions = {}) {
        if (destroyed) return
        const lineNumber = Math.min(Math.max(Math.trunc(line) || 1, 1), mountedModel.getLineCount())
        mountedEditor.revealLineInCenterIfOutsideViewport(lineNumber)
        mountedEditor.setPosition({ lineNumber, column: 1 })
        if (revealOptions.focus !== false) mountedEditor.focus()
      },
      focus() { if (!destroyed) mountedEditor.focus() },
      layout() { if (!destroyed) mountedEditor.layout() },
      destroy() {
        if (destroyed) return
        destroyed = true
        cleanup()
      },
    }
  } catch (error) {
    destroyed = true
    cleanup()
    throw error
  }
}
