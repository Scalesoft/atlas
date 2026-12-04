import { markdownStrings, addMarkdownReadActions, animateMarkdownMotion, copyMarkdownText, markdownMotion, zoomMarkdownBlock, createMarkdownModuleLoader, isMarkdownComposition, retainMarkdownDraft, takeMarkdownDraft, trackMarkdownComposition, type MarkdownModuleRuntime } from '../../core'
import { mountSourceEditor, prefetchSourceEditor, type SourceEditor } from '../../source'
import { diagramsStrings } from './runtimeStrings'
import { DIAGRAM_SOURCE_LIMIT, normalizeDiagram, type MarkdownDiagramData } from './index'
import { cleanPaste, describeParseError, sourceProblem, unsafeProblem, type DiagramProblem } from './problems'
import { diagramDrawing } from './drawing'
import { flowLine, readFlowchart, setDirection } from './flowchart'
import { attachFlowchartHandles } from './handles'
import styles from './style.css?inline'
import drawingStyles from './drawing.css?inline'

export { naturalSizeSvg } from './drawing'

const loadMermaid = createMarkdownModuleLoader(async () => (await import('mermaid')).default)
let nextDiagram = 0
let rendering: Promise<unknown> = Promise.resolve()
const editors = new WeakMap<HTMLElement, (anchor?: HTMLElement) => void>()

/** One 1-px canvas per document turns a computed colour the browser keeps as oklch() or color-mix() into sRGB; false without one. */
const pixels = new WeakMap<Document, CanvasRenderingContext2D | false>()
function pixelOf(doc: Document) {
  let pixel = pixels.get(doc)
  if (pixel === undefined) pixels.set(doc, pixel = doc.createElement('canvas').getContext?.('2d', { willReadFrequently: true }) ?? false)
  return pixel
}

/** Inline custom properties of a style attribute (`--accent: …`): the only part of an inline style a theme lives in. */
const customProperties = (style: string | null) => (style ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith('--')).join(';')
/**
 * Whether a change of an ancestor can change the diagram's theme: its class or data-theme, or a custom property of its inline style.
 * A board pans, zooms and drags by restyling ancestors (transform, position) on every frame; reading the theme after each of those
 * forced a full style recalculation per diagram, tens of milliseconds each on a board of components (owner, 28. 10.: slow boards).
 */
function themeMutation(record: MutationRecord) {
  if (record.attributeName !== 'style') return true
  return customProperties(record.oldValue) !== customProperties((record.target as Element).getAttribute('style'))
}

const hex = (channels: ArrayLike<number>) => `#${Array.from(channels).slice(0, 3).map(channel => Math.min(255, Number(channel)).toString(16).padStart(2, '0')).join('')}`

/** Mermaid derives further colors from hex values, so normalize editor CSS colors first. */
function diagramTheme(container: HTMLElement) {
  const doc = container.ownerDocument, view = doc.defaultView
  const style = view?.getComputedStyle(container)
  const probe = doc.createElement('span'); probe.hidden = true; container.append(probe)
  const color = (token: string, fallback: string) => {
    const value = style?.getPropertyValue(token).trim() || fallback
    if (/^#[\da-f]{6}$/i.test(value)) return value
    if (/^#[\da-f]{3}$/i.test(value)) return `#${value.slice(1).split('').map(character => character.repeat(2)).join('')}`
    probe.style.color = value
    const computed = view?.getComputedStyle(probe).color ?? ''
    const rgb = computed.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
    if (rgb) return hex(rgb.slice(1, 4).map(Number))
    // A browser keeps a computed oklch() or color-mix() colour as it is, not as rgb(): one painted pixel gives it in sRGB.
    const pixel = computed ? pixelOf(doc) : false
    if (!pixel) return fallback
    pixel.clearRect(0, 0, 1, 1)
    pixel.fillStyle = computed
    pixel.fillRect(0, 0, 1, 1)
    const painted = pixel.getImageData(0, 0, 1, 1).data
    return painted[3] ? hex(painted) : fallback
  }
  const background = color('--paper', '#ffffff'), primary = color('--accent-soft', '#e3f4f7')
  const secondary = color('--bg-2', '#edf5f6'), border = color('--accent-line', '#9dcbd6')
  const text = color('--text', '#102f36'), muted = color('--text-dim', '#49676e')
  probe.remove()
  return {
    fontFamily: style?.getPropertyValue('--font-sans').trim() || 'Inter, ui-sans-serif, sans-serif', fontSize: '14px',
    background, primaryColor: primary, primaryBorderColor: border, primaryTextColor: text,
    secondaryColor: secondary, secondaryBorderColor: border, secondaryTextColor: text,
    tertiaryColor: background, tertiaryBorderColor: border, tertiaryTextColor: text,
    textColor: text, lineColor: muted, edgeLabelBackground: background,
    clusterBkg: secondary, clusterBorder: border, nodeBorder: border,
    actorBkg: primary, actorBorder: border, actorTextColor: text, actorLineColor: border,
    signalColor: muted, signalTextColor: text, labelBoxBkgColor: secondary, labelBoxBorderColor: border,
    labelTextColor: text, loopTextColor: text, noteBkgColor: secondary, noteTextColor: text, noteBorderColor: border,
    activationBkgColor: primary, activationBorderColor: border,
  }
}

/** A drawing of its own: an element whose shadow root holds the SVG and its stylesheet, away from the page's styles. */
function drawingHost(doc: Document) {
  const host = doc.createElement('div'); host.className = 'md-diagram-drawing'
  const root = host.attachShadow({ mode: 'open' })
  const style = doc.createElement('style'); style.textContent = drawingStyles
  const stage = doc.createElement('div'); stage.className = 'stage'; stage.setAttribute('part', 'stage')
  root.append(style, stage)
  return { host, root, stage }
}

/** What in the drawing a click names: an id Mermaid gave the element, or its text. */
function clickedNames(target: Element): string[] {
  const names: string[] = []
  const withId = target.closest('[data-id]')?.getAttribute('data-id')
  if (withId) names.push(withId)
  // `md-diagram-3-flowchart-A-0`, `state-Navrh-2`, `classId-Zakaznik-0`, `entity-Zakaznik-…`
  const id = target.closest('g[id]')?.id.match(/(?:flowchart|state|classId|entity)-(.+?)-\d+$/)?.[1]
  if (id) names.push(id)
  const text = target.closest('text, tspan, span, p')?.textContent?.trim()
  if (text) names.push(text)
  return names
}

/** The 1-based line a clicked part of the drawing is written on: a flowchart's node or edge, else the first line with its name. */
export function drawingLine(source: string, names: readonly string[]): number | undefined {
  const lines = source.split('\n')
  for (const name of names) {
    const line = flowLine(source, name)
    if (line) return line
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const word = new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'u')
    const found = lines.findIndex((text, index) => index > 0 && word.test(text))
    if (found > 0) return found + 1
  }
  return undefined
}

export const diagramRuntime: MarkdownModuleRuntime<MarkdownDiagramData> = {
  // The drawing is read: a click selects the block, Enter or a click on its source opens the source panel.
  editOnClick: false,
  render(initial) {
    let context = initial
    const { container, signal } = context, doc = container.ownerDocument, view = doc.defaultView
    const style = doc.createElement('style'); style.textContent = styles
    const figure = doc.createElement('figure'); figure.className = 'md-diagram'
    const visual = doc.createElement('div'); visual.className = 'md-diagram-visual'
    const fallback = doc.createElement('pre'); fallback.textContent = context.data.source; visual.append(fallback)
    const drawing = drawingHost(doc)
    const caption = doc.createElement('figcaption')
    const status = doc.createElement('p'); status.className = 'md-diagram-status'; status.setAttribute('role', 'status')
    // The sentence under the diagram unfolds and folds (height and opacity), keeping its last text while it folds.
    const message = doc.createElement('div'); message.className = 'md-diagram-message'
    const fixButton = doc.createElement('button'); fixButton.type = 'button'; fixButton.className = 'md-diagram-fix'; fixButton.hidden = true
    const messageBody = doc.createElement('div'); messageBody.append(status, fixButton); message.append(messageBody)
    const details = doc.createElement('details'), summary = doc.createElement('summary'), sourcePreview = doc.createElement('pre')
    summary.textContent = diagramsStrings.sourceSummary; details.append(summary, sourcePreview)
    const panel = doc.createElement('div'); panel.className = 'md-diagram-source-editor'; panel.hidden = true
    // A click inside the open panel neither reselects the block nor toggles the panel (block.ts edits on a block click).
    panel.dataset.mdNoSelect = ''
    const panelHead = doc.createElement('div'); panelHead.className = 'md-diagram-editor-head'
    const sourceLabel = doc.createElement('label'); sourceLabel.textContent = diagramsStrings.sourceLabel
    const close = doc.createElement('button'); close.type = 'button'; close.textContent = diagramsStrings.hideSource
    // The textarea holds the source at all times: the field on touch and while Monaco loads, its mirror once Monaco is there.
    const textarea = doc.createElement('textarea'); textarea.rows = 8; textarea.maxLength = DIAGRAM_SOURCE_LIMIT; textarea.spellcheck = false
    textarea.setAttribute('aria-label', diagramsStrings.sourceLabel); textarea.autocapitalize = 'off'; textarea.autocomplete = 'off'; sourceLabel.append(textarea)
    const code = doc.createElement('div'); code.className = 'md-diagram-code'; code.hidden = true
    const title = doc.createElement('span'); title.textContent = diagramsStrings.sourceEditorTitle
    const tools = doc.createElement('div'); tools.className = 'md-diagram-editor-tools'
    // A flowchart's direction, one press away (the first line of the source).
    const directions = doc.createElement('div'); directions.className = 'md-diagram-pills'; directions.setAttribute('role', 'group'); directions.setAttribute('aria-label', diagramsStrings.directionLabel)
    const directionButtons = (['LR', 'TD', 'RL', 'BT'] as const).map(direction => {
      const button = doc.createElement('button'); button.type = 'button'; button.dataset.direction = direction
      button.textContent = { LR: '→', TD: '↓', RL: '←', BT: '↑' }[direction]
      const label = { LR: diagramsStrings.directionLR, TD: diagramsStrings.directionTD, RL: diagramsStrings.directionRL, BT: diagramsStrings.directionBT }[direction]
      button.title = label; button.setAttribute('aria-label', label)
      button.onclick = () => { const next = setDirection(context.data.source, direction); if (next !== undefined) setSource(next) }
      directions.append(button)
      return button
    })
    tools.append(directions, close); panelHead.append(title, tools)
    const captionLabel = doc.createElement('label'); captionLabel.textContent = diagramsStrings.captionLabel
    const captionInput = doc.createElement('input'); captionInput.maxLength = 500; captionInput.placeholder = diagramsStrings.captionPlaceholder; captionLabel.append(captionInput)
    const hint = doc.createElement('p'); hint.className = 'md-diagram-editor-hint'; hint.textContent = diagramsStrings.editHint
    panel.append(panelHead, sourceLabel, code, captionLabel, hint)
    const composition = trackMarkdownComposition(panel)
    // The source disclosure and the read actions share a line (outside <details>, whose closed content is not rendered); the open panel replaces both.
    const foot = doc.createElement('div'); foot.className = 'md-diagram-foot'; foot.append(details)
    figure.append(visual, caption, message, foot, panel); container.append(style, figure)
    // What a reader may do with the diagram too (J1.3): enlarge the drawing, take its source.
    const current = () => drawing.stage.querySelector<SVGSVGElement>(':scope > svg:not([data-leaving])')
    const zoom = (opener: HTMLElement) => {
      const drawn = current(); if (!drawn) return
      zoomMarkdownBlock({ opener, editor: context.editor, signal, label: context.data.caption || diagramsStrings.title, render(body) {
        const copy = drawingHost(doc); copy.stage.append(drawn.cloneNode(true)); copy.host.dataset.zoomed = ''; body.append(copy.host)
      } })
    }
    visual.addEventListener('dblclick', event => { if (panel.hidden || !event.composedPath().some(node => node instanceof Element && node.matches('.node, .edgeLabel'))) zoom(visual.closest<HTMLElement>('[data-md-module]') ?? visual) })
    addMarkdownReadActions(foot, signal, [
      { label: markdownStrings.modules.zoomBlock, icon: 'maximize-2', run: zoom },
      { label: markdownStrings.modules.copyWhat(diagramsStrings.sourceSummary.toLowerCase()), icon: 'copy', run: button => copyMarkdownText(button, context.data.source) },
    ])
    let stopped = false, generation = 0, timer: number | undefined, hasVisual = false, anchor: HTMLElement | undefined
    const renderLifetime = new AbortController()
    let preparation: Promise<boolean> = Promise.resolve(false), finishTimer: ((ready: boolean) => void) | undefined
    let themeSignature = JSON.stringify(diagramTheme(container))
    let monaco: SourceEditor | undefined, mounting = false, problem: DiagramProblem | undefined
    let handles: { refresh(): void; destroy(): void } | undefined
    const editable = () => !stopped && !signal.aborted && !!context.editor?.isEditable && !!context.update
    // Monaco is weak on touch, and a narrow phone has no room for it: the textarea stays there (§ 4.1).
    const wantsMonaco = () => !!view?.matchMedia && !view.matchMedia('(pointer: coarse)').matches
    let fix: (() => void) | undefined
    /** The sentence under the diagram: a problem at its line with its fix, a note, or nothing. */
    const say = (text: string, problemFix?: DiagramProblem['fix']) => {
      if (text) { status.textContent = text; message.dataset.shown = '' } else delete message.dataset.shown
      fixButton.hidden = !text || !problemFix || !editable()
      fixButton.textContent = problemFix?.label ?? ''
      fix = problemFix && (() => setSource(problemFix.source))
    }
    const mark = (next: DiagramProblem | undefined) => {
      problem = next
      monaco?.setDiagnostics(next ? [{ line: next.line, message: next.message, severity: 'error', source: 'Mermaid' }] : [], 'diagram')
    }
    const sayProblem = (next: DiagramProblem) => { mark(next); say(diagramsStrings.problemAt(next.line, next.message), next.fix) }
    fixButton.onclick = () => fix?.()
    const showEditor = (show: boolean) => {
      if (panel.hidden === show) context.closeHistory?.()
      // The panel closes with the keyboard in it (a second Enter on the selected block): the focus goes back to the block, not to a hidden field.
      const keyboardInside = !show && !panel.hidden && panel.contains(doc.activeElement)
      const before = panel.hidden !== show ? visual.getBoundingClientRect() : undefined
      panel.hidden = !show; foot.hidden = show; anchor?.setAttribute('aria-expanded', String(show))
      figure.toggleAttribute('data-editing', show); drawing.host.toggleAttribute('data-interactive', show)
      // While the source is open the drawing is a tool (click → line, handles): its clicks do not reselect the block.
      visual.toggleAttribute('data-md-no-select', show)
      // The sentence about the source sits under the field while it is open, so it never pushes the field away while typing.
      if (show) panel.insertBefore(message, captionLabel); else figure.insertBefore(message, foot)
      if (before) glide(before)
      if (show) { if (wantsMonaco()) mountMonaco(); (monaco ?? textarea).focus(); handles?.refresh() }
      else if (keyboardInside) returnFocus()
    }
    /** The drawing moves to its place beside or above the source instead of jumping there (the panel opens beside it on a wide block). */
    const glide = (before: DOMRect) => {
      const after = visual.getBoundingClientRect()
      if (!before.width || !after.width || (Math.abs(before.left - after.left) < 1 && Math.abs(before.width - after.width) < 1)) return
      const motion = markdownMotion(visual)
      animateMarkdownMotion(visual, [
        { transformOrigin: 'top left', transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width})` },
        { transformOrigin: 'top left', transform: 'none' },
      ], { duration: motion.duration('base'), easing: motion.easeInOut, fill: 'none' }, motion)
    }
    editors.set(figure, nextAnchor => { if (editable()) { anchor = nextAnchor; showEditor(panel.hidden === true) } })
    sourcePreview.addEventListener('click', event => { const block = figure.closest<HTMLElement>('[data-md-module]'); if (block && editable() && panel.hidden) { event.preventDefault(); editors.get(figure)?.(block) } })
    // The source editor downloads when the reader shows that they may open it, never with the page.
    foot.addEventListener('pointerenter', () => { if (editable() && wantsMonaco()) prefetchSourceEditor() })
    // The block itself (a click or Enter opened the panel) is no focus target: back to the editor and its node selection.
    const returnFocus = () => { anchor?.focus(); if (anchor && doc.activeElement !== anchor) context.editor?.view.focus() }
    close.onclick = () => { showEditor(false); returnFocus() }
    const syncContent = () => {
      caption.textContent = context.data.caption; caption.hidden = !context.data.caption
      sourcePreview.textContent = context.data.source
      drawing.host.setAttribute('aria-label', context.data.caption || diagramsStrings.title)
      const chart = readFlowchart(context.data.source), direction = chart?.direction === 'TB' ? 'TD' : chart?.direction ?? 'TD'
      directions.hidden = !chart
      for (const button of directionButtons) button.setAttribute('aria-pressed', String(button.dataset.direction === direction))
    }
    drawing.host.setAttribute('role', 'img')
    // A draft kept when writing stopped (text the node does not accept) comes back into the fields once the page is writable again.
    const kept = context.editor?.isEditable ? takeMarkdownDraft<MarkdownDiagramData>(context.editor, 'diagram', context.data) : undefined
    textarea.value = kept?.source ?? context.data.source; captionInput.value = kept?.caption ?? context.data.caption; syncContent()
    /** The new drawing fades in over the old one, and the height between them eases instead of jumping (nothing flashes). */
    const show = (next: SVGSVGElement) => {
      next.setAttribute('part', 'drawing')
      const motion = markdownMotion(visual), duration = motion.duration('base')
      const from = hasVisual ? drawing.stage.getBoundingClientRect().height : 0
      for (const leaving of drawing.stage.querySelectorAll(':scope > svg:not([data-leaving])')) {
        leaving.setAttribute('data-leaving', '')
        void animateMarkdownMotion(leaving, [{ opacity: 1 }, { opacity: 0 }], { duration }, motion).finished.then(() => leaving.remove(), () => leaving.remove())
      }
      if (drawing.host.parentElement !== visual) visual.replaceChildren(drawing.host)
      drawing.stage.append(next)
      const to = drawing.stage.getBoundingClientRect().height
      animateMarkdownMotion(next, [{ opacity: 0 }, { opacity: 1 }], { duration, fill: 'none' }, motion)
      if (from && Math.abs(to - from) >= 1) animateMarkdownMotion(drawing.stage, [{ height: `${from}px` }, { height: `${to}px` }], { duration, fill: 'none' }, motion)
      hasVisual = true
      handles?.refresh()
    }
    const paint = (delay = 200) => {
      if (timer !== undefined) { view?.clearTimeout(timer); finishTimer?.(false); finishTimer = undefined }
      const current = ++generation, data = context.data
      const run = async (): Promise<boolean> => {
        if (stopped || signal.aborted || current !== generation) return false
        if (!data.source.trim()) { visual.replaceChildren(); drawing.stage.replaceChildren(); hasVisual = false; mark(undefined); say(diagramsStrings.emptySource); return false }
        const found = sourceProblem(data.source)
        if (found) { sayProblem(found); return false }
        try {
          const mermaid = await loadMermaid()
          if (stopped || signal.aborted || current !== generation) return false
          const render = async () => {
            if (stopped || signal.aborted || current !== generation) return false
            const scratch = doc.createElement('div'); scratch.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'; doc.body.append(scratch)
            const removeScratch = () => scratch.remove()
            renderLifetime.signal.addEventListener('abort', removeScratch, { once: true })
            try {
              normalizeDiagram(data)
              const themeVariables = diagramTheme(container); themeSignature = JSON.stringify(themeVariables)
              // layout/look: Mermaid 12 defaults to ELK and the "neo" look; stored diagrams keep the drawing they had.
              mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', maxTextSize: DIAGRAM_SOURCE_LIMIT, maxEdges: 500,
                layout: 'dagre', look: 'classic', theme: 'base', themeVariables, themeCSS: '.node rect, .actor { rx: 8; ry: 8; }', suppressErrorRendering: true, htmlLabels: false,
                flowchart: { htmlLabels: false, curve: 'basis', padding: 16, nodeSpacing: 38, rankSpacing: 48 },
                sequence: { actorMargin: 48, boxMargin: 12, messageMargin: 34 },
                secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'htmlLabels', 'flowchart', 'theme', 'themeVariables', 'themeCSS'],
              })
              // The parser's error, at its line in Czech, instead of a raw render failure; the last good drawing stays.
              try { await mermaid.parse(data.source) } catch (cause) {
                if (!stopped && !signal.aborted && current === generation) sayProblem(describeParseError(cause, data.source))
                return false
              }
              if (stopped || signal.aborted || current !== generation) return false
              let id: string
              do { id = `md-diagram-${++nextDiagram}` } while (doc.getElementById(id))
              const { svg } = await mermaid.render(id, data.source, scratch)
              if (stopped || signal.aborted || current !== generation) return false
              const drawn = diagramDrawing(svg, doc)
              if (!drawn) throw new Error(diagramsStrings.invalidSource)
              show(drawn); mark(undefined); say('')
              return true
            } finally { renderLifetime.signal.removeEventListener('abort', removeScratch); scratch.remove() }
          }
          const painted = rendering.catch(() => undefined).then(render)
          rendering = painted
          return await painted
        } catch (cause) {
          if (stopped || signal.aborted || current !== generation) return false
          say(diagramsStrings.renderFailed(cause instanceof Error ? cause.message : diagramsStrings.invalidSource, hasVisual))
          if (!hasVisual) { fallback.textContent = data.source; visual.replaceChildren(fallback) }
          return false
        }
      }
      if (delay && view) preparation = new Promise(resolve => {
        finishTimer = resolve
        timer = view.setTimeout(() => { timer = undefined; finishTimer = undefined; void run().then(resolve) }, delay)
      })
      else preparation = run()
    }
    const save = () => {
      if (!editable()) return
      try {
        const next = normalizeDiagram({ version: 1, source: textarea.value, caption: captionInput.value })
        context.update!(next, { history: 'typing' })
      } catch (cause) {
        const unsafe = unsafeProblem(textarea.value)
        if (unsafe) sayProblem(unsafe); else say(cause instanceof Error ? cause.message : diagramsStrings.saveFailed)
      }
    }
    /** A whole new source from a fix or a gesture: one step of the document's history, shown in the field at once. */
    const setSource = (source: string) => {
      if (!editable()) return
      context.closeHistory?.()
      textarea.value = source; monaco?.syncValue(source); save()
      context.closeHistory?.()
    }
    const undo = () => { if (editable()) context.editor?.commands.undo() }
    const redo = () => { if (editable()) context.editor?.commands.redo() }
    const pasted = (text: string, value: string) => {
      const { text: clean, replace } = cleanPaste(text, value)
      if (!replace && clean === text) return undefined
      if (replace) say(diagramsStrings.pasteReplaced)
      return { text: clean, replaceAll: replace }
    }
    const mountMonaco = () => {
      if (monaco || mounting || stopped) return
      mounting = true
      sourceLabel.hidden = true; code.hidden = false
      mountSourceEditor(code, {
        language: 'mermaid', value: textarea.value, ariaLabel: diagramsStrings.sourceLabel, modelScope: 'diagram', labels: markdownStrings.source,
        readonly: !editable(),
        onChange: value => { textarea.value = value; save() },
        onEscape: () => { showEditor(false); returnFocus() },
        history: { undo, redo },
        transformPaste: pasted,
        setup: async api => (await import('./monacoSetup')).setupMermaidSource(api),
      }).then(editor => {
        mounting = false
        if (stopped) { editor.destroy(); return }
        monaco = editor
        if (editor.getValue() !== textarea.value) editor.syncValue(textarea.value)
        mark(problem)
        if (!panel.hidden && panel.contains(doc.activeElement) || doc.activeElement === textarea) editor.focus()
      }, () => {
        // Monaco did not load (offline, a blocked chunk): the textarea stays the field.
        mounting = false; code.hidden = true; sourceLabel.hidden = false
      })
    }
    code.addEventListener('focusin', () => context.closeHistory?.()); code.addEventListener('focusout', () => context.closeHistory?.())
    // A click in the drawing while the source is open finds its line (§ 4.5).
    const reveal = (line: number) => {
      if (monaco) { monaco.revealLine(line); return }
      const start = textarea.value.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0)
      textarea.focus(); textarea.setSelectionRange(start, start + (textarea.value.split('\n')[line - 1]?.length ?? 0))
    }
    // ProseMirror would take a press in the open drawing as a click on the block and pull the focus back to the page.
    visual.addEventListener('mousedown', event => { if (!panel.hidden) event.stopPropagation() })
    drawing.root.addEventListener('click', event => {
      if (panel.hidden || !(event.target instanceof Element) || event.defaultPrevented) return
      const line = drawingLine(context.data.source, clickedNames(event.target))
      if (line) reveal(line)
    })
    handles = attachFlowchartHandles({
      root: drawing.root, stage: drawing.stage, doc,
      active: () => !panel.hidden && editable(),
      source: () => context.data.source,
      write: setSource,
    })
    textarea.oninput = save; captionInput.oninput = save
    // A copied block brings its fence or text projection, and a whole diagram pasted into one replaces it (§ 4.3).
    textarea.addEventListener('paste', event => {
      const text = event.clipboardData?.getData('text/plain')
      if (!text || !editable()) return
      const result = pasted(text, textarea.value)
      if (!result) return
      event.preventDefault()
      if (result.replaceAll) textarea.value = result.text
      else textarea.setRangeText(result.text, textarea.selectionStart, textarea.selectionEnd, 'end')
      save()
    })
    if (kept) { save(); showEditor(true) }
    textarea.onfocus = captionInput.onfocus = () => context.closeHistory?.()
    textarea.onblur = captionInput.onblur = () => context.closeHistory?.()
    const keyboard = (event: KeyboardEvent) => {
      if (composition.active() || isMarkdownComposition(event, context.editor)) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); showEditor(false); returnFocus(); return }
      if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault(); event.stopPropagation()
        if (event.shiftKey || event.key.toLowerCase() === 'y') redo(); else undo()
      }
    }
    textarea.onkeydown = keyboard; captionInput.onkeydown = keyboard
    const beforeInput = (event: InputEvent) => {
      if (event.isComposing || composition.active()) return
      if (!editable() || !['historyUndo', 'historyRedo'].includes(event.inputType)) return
      event.preventDefault(); event.stopPropagation()
      if (event.inputType === 'historyRedo') redo(); else undo()
    }
    textarea.addEventListener('beforeinput', beforeInput); captionInput.addEventListener('beforeinput', beforeInput)
    // A theme change can come in a burst (a class and tokens set one by one): the theme is read once it has settled.
    let themeCheck: number | undefined
    const themeObserver = view?.MutationObserver ? new view.MutationObserver(records => {
      if (stopped || signal.aborted || !records.some(themeMutation)) return
      if (themeCheck !== undefined) view.clearTimeout(themeCheck)
      themeCheck = view.setTimeout(() => {
        themeCheck = undefined
        if (stopped || signal.aborted) return
        const next = JSON.stringify(diagramTheme(container))
        if (next !== themeSignature) { themeSignature = next; paint() }
      }, 150)
    }) : undefined
    for (let ancestor = container.parentElement; ancestor; ancestor = ancestor.parentElement) {
      themeObserver?.observe(ancestor, { attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'data-theme'] })
    }
    const stop = () => {
      if (stopped) return
      stopped = true; generation++; if (timer !== undefined) view?.clearTimeout(timer); if (themeCheck !== undefined) view?.clearTimeout(themeCheck)
      finishTimer?.(false); finishTimer = undefined; renderLifetime.abort()
      // Writing stopped with fields the node does not hold (the text was not accepted): kept for the next edit, announced.
      if (context.editor && (textarea.value !== context.data.source || captionInput.value !== context.data.caption)) {
        retainMarkdownDraft(context.editor, 'diagram', diagramsStrings.title, context.data, { version: 1, source: textarea.value, caption: captionInput.value })
      }
      composition.destroy(); themeObserver?.disconnect(); editors.delete(figure); signal.removeEventListener('abort', stop); showEditor(false)
      handles?.destroy(); monaco?.destroy(); monaco = undefined
    }
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop(); else paint(0)
    return {
      fallback: 'runtime',
      async prepare() {
        while (!stopped && !signal.aborted) {
          const current = preparation, ready = await current
          if (current === preparation) return ready && !stopped && !signal.aborted
        }
        return false
      },
      update(next) {
        if (stopped || signal.aborted) return
        const sourceChanged = context.data.source !== next.data.source
        // A collaborator's change or the document's undo: the field follows without moving the cursor.
        if (sourceChanged && textarea.value !== next.data.source) { textarea.value = next.data.source; monaco?.syncValue(next.data.source) }
        if (context.data.caption !== next.data.caption && captionInput.value !== next.data.caption) captionInput.value = next.data.caption
        context = next; syncContent()
        if (!editable()) showEditor(false)
        monaco?.setReadonly(!editable())
        if (sourceChanged) paint()
      },
      // The diagram stays drawn (contract J1.2). Writing stopped: the panel closes, and text the node does not hold stays in the fields,
      // kept and announced as when the render is replaced; writing again drops the kept copy.
      editable(on) {
        if (stopped || signal.aborted || !context.editor) return
        monaco?.setReadonly(!on)
        if (on) { takeMarkdownDraft(context.editor, 'diagram', context.data); return }
        showEditor(false)
        if (textarea.value !== context.data.source || captionInput.value !== context.data.caption) {
          retainMarkdownDraft(context.editor, 'diagram', diagramsStrings.title, context.data, { version: 1, source: textarea.value, caption: captionInput.value })
        }
      },
      destroy: stop,
    }
  },
  edit(context) {
    const figure = context.container.querySelector<HTMLElement>('.md-diagram')
    if (figure) editors.get(figure)?.(context.anchor)
  },
}
