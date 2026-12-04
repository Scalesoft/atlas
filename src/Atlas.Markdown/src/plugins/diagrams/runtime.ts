import { markdownStrings, addMarkdownReadActions, copyMarkdownOverlayTheme, createIconElement, registerMarkdownOverlay, type MarkdownIconName, animateMarkdownMotion, openMarkdownContextPopover, copyMarkdownText, markdownMotion, zoomMarkdownBlock, createMarkdownModuleLoader, isMarkdownComposition, retainMarkdownDraft, takeMarkdownDraft, trackMarkdownComposition, type MarkdownModuleRuntime } from '../../core'
import { mountSourceEditor, prefetchSourceEditor, type SourceEditor } from '../../source'
import { diagramsStrings } from './runtimeStrings'
import { DIAGRAM_SOURCE_LIMIT, normalizeDiagram, type MarkdownDiagramData } from './index'
import { cleanPaste, describeParseError, twoDiagramsProblem, unsafeProblem, type DiagramProblem } from './problems'
import { diagramDrawing } from './drawing'
import { flowLine, readFlowchart, setDirection } from './flowchart'
import { attachFlowchartHandles } from './handles'
import styles from './style.css?inline'
import drawingStyles from './drawing.css?inline'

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
  const secondary = color('--bg-2', '#edf5f6'), border = color('--accent', '#58a9b9')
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
    container.classList.add('md-diagram-room')
    const style = doc.createElement('style'); style.textContent = styles
    const figure = doc.createElement('figure'); figure.className = 'md-diagram'
    const visual = doc.createElement('div'); visual.className = 'md-diagram-visual'
    const fallback = doc.createElement('pre'); fallback.textContent = context.data.source; visual.append(fallback)
    const drawing = drawingHost(doc)
    const caption = doc.createElement('figcaption')
    const status = doc.createElement('p'); status.className = 'md-diagram-status'; status.setAttribute('role', 'status')
    // The sentence under the diagram unfolds and folds (height and opacity), keeping its last text while it folds.
    const message = doc.createElement('div'); message.className = 'md-diagram-message'
    const fixButton = doc.createElement('button'); fixButton.type = 'button'; fixButton.className = 'md-btn md-diagram-fix'; fixButton.hidden = true
    const messageBody = doc.createElement('div'); messageBody.append(status, fixButton); message.append(messageBody)
    const details = doc.createElement('details'), summary = doc.createElement('summary'), sourcePreview = doc.createElement('pre')
    summary.textContent = diagramsStrings.sourceSummary; details.append(summary, sourcePreview)
    const folds = new WeakMap<HTMLElement, Pick<Animation, 'cancel' | 'finished'>>()
    /**
     * Disclosure (AGENTS.md): the element unfolds from nothing or folds to nothing in height, margin and opacity, then `hidden` lands.
     * A fold reversed midway continues from where it is. Without Web Animations (or `instant`: writing was taken away) it is at once.
     */
    const fold = (element: HTMLElement, open: boolean, instant = false, done?: () => void) => {
      // Where it is now, read before a running fold is cancelled: a fold reversed midway continues from there.
      const style = view?.getComputedStyle(element)
      const from = element.hidden ? { height: 0, opacity: 0 } : { height: element.getBoundingClientRect().height, opacity: Number(style?.opacity ?? 1) }
      folds.get(element)?.cancel(); folds.delete(element)
      if (instant || typeof element.animate !== 'function' || !element.isConnected) { element.hidden = !open; done?.(); return }
      element.hidden = false
      const height = element.getBoundingClientRect().height, box = view?.getComputedStyle(element)
      // Its margin, padding and border fold with it: a box keeps those at height 0, and the last frame would jump by them.
      const shape = { marginTop: box?.marginTop ?? '0px', paddingTop: box?.paddingTop ?? '0px', paddingBottom: box?.paddingBottom ?? '0px',
        borderTopWidth: box?.borderTopWidth ?? '0px', borderBottomWidth: box?.borderBottomWidth ?? '0px' }
      const flat = { marginTop: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' }
      const motion = markdownMotion(element)
      const animation = animateMarkdownMotion(element, [
        { height: `${from.height}px`, opacity: from.opacity, ...from.height ? shape : flat, overflow: 'hidden', boxSizing: 'border-box', minHeight: '0px' },
        { height: `${open ? height : 0}px`, opacity: open ? 1 : 0, ...open ? shape : flat, overflow: 'hidden', boxSizing: 'border-box', minHeight: '0px' },
      ], { duration: motion.duration('base'), fill: 'none' }, motion)
      folds.set(element, animation)
      void animation.finished.then(() => { if (folds.get(element) === animation) { folds.delete(element); if (!open) element.hidden = true; done?.() } }, () => undefined)
    }
    const panel = doc.createElement('div'); panel.className = 'md-diagram-source-editor'; panel.hidden = true
    // A click inside the open panel neither reselects the block nor toggles the panel (block.ts edits on a block click).
    panel.dataset.mdNoSelect = ''
    const panelHead = doc.createElement('div'); panelHead.className = 'md-diagram-editor-head'
    // The panel's head names the field; the textarea carries its name for assistive technology (no second visible title).
    const sourceLabel = doc.createElement('label'); sourceLabel.className = 'md-diagram-source-field'
    const close = doc.createElement('button'); close.type = 'button'; close.textContent = diagramsStrings.hideSource
    // The textarea holds the source at all times: the field on touch and while Monaco loads, its mirror once Monaco is there.
    const textarea = doc.createElement('textarea'); textarea.rows = 8; textarea.maxLength = DIAGRAM_SOURCE_LIMIT; textarea.spellcheck = false
    textarea.setAttribute('aria-label', diagramsStrings.sourceLabel); textarea.autocapitalize = 'off'; textarea.autocomplete = 'off'; sourceLabel.append(textarea)
    const code = doc.createElement('div'); code.className = 'md-diagram-code'; code.hidden = true
    // Esc is Monaco's first (its suggestions, its find box), and the panel's only when Monaco has nothing to dismiss (onEscape).
    code.dataset.mdOwnEscape = ''
    const title = doc.createElement('span'); title.textContent = diagramsStrings.sourceEditorTitle
    const tools = doc.createElement('div'); tools.className = 'md-diagram-editor-tools'
    const fullscreen = doc.createElement('button'); fullscreen.type = 'button'; fullscreen.className = 'md-diagram-fullscreen-toggle'
    tools.append(fullscreen, close); panelHead.append(title, tools)
    const captionLabel = doc.createElement('label'); captionLabel.textContent = diagramsStrings.captionLabel
    const captionInput = doc.createElement('input'); captionInput.maxLength = 500; captionInput.placeholder = diagramsStrings.captionPlaceholder; captionLabel.append(captionInput)
    const hint = doc.createElement('p'); hint.className = 'md-diagram-editor-hint'; hint.textContent = diagramsStrings.editHint
    // The look of the drawing (direction, layout, lines) is secondary: one labelled section under the source, folded until wanted,
    // its button saying what is set. Each row is one choice of buttons and shows only for the kinds that read it.
    const choice = (label: string, options: readonly (readonly [string | undefined, string, MarkdownIconName, boolean?, string?])[], apply: (value: string | undefined) => void) => {
      const row = doc.createElement('div'); row.className = 'md-diagram-choice'
      const name = doc.createElement('span'); name.className = 'md-diagram-choice-name'; name.textContent = label
      const group = doc.createElement('div'); group.className = 'md-diagram-pills'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', label)
      const buttons = options.map(([value, text, icon, iconOnly, hint]) => {
        const button = doc.createElement('button'); button.type = 'button'; button.className = 'md-btn'
        button.append(createIconElement(doc, icon, 14))
        if (iconOnly) button.setAttribute('aria-label', text); else { const name = doc.createElement('span'); name.textContent = text; button.append(name) }
        button.title = hint ?? text
        button.onclick = () => apply(value)
        group.append(button)
        return [value, button, text] as const
      })
      row.append(name, group)
      return { row, sync(current: string | undefined) { for (const [value, button] of buttons) button.setAttribute('aria-pressed', String(value === current)) },
        text: (current: string | undefined) => buttons.find(([value]) => value === current)?.[2] ?? '' }
    }
    const setOption = (patch: Partial<Pick<MarkdownDiagramData, 'layout' | 'curve'>>) => {
      if (!editable()) return
      const next: Record<string, unknown> = { ...context.data, ...patch }
      for (const key of ['layout', 'curve'] as const) if (next[key] === undefined) delete next[key]
      context.closeHistory?.(); context.update!(normalizeDiagram(next)); context.closeHistory?.()
    }
    // A flowchart's direction is its first line: the choice rewrites it.
    const directionChoice = choice(diagramsStrings.directionLabel, [['LR', diagramsStrings.directionLR, 'arrow-right', true], ['TD', diagramsStrings.directionTD, 'arrow-down', true],
      ['RL', diagramsStrings.directionRL, 'arrow-left', true], ['BT', diagramsStrings.directionBT, 'arrow-up', true]],
      value => { const next = setDirection(context.data.source, value as 'LR' | 'TD' | 'RL' | 'BT'); if (next !== undefined) setSource(next) })
    // The icons of the board's own line choices (BoardContextToolbar): one shape for one concept.
    const layoutChoice = choice(diagramsStrings.layoutLabel, [[undefined, diagramsStrings.layoutClassic, 'workflow'], ['elk', diagramsStrings.layoutElk, 'network', false, diagramsStrings.layoutElkHint]],
      value => setOption({ layout: value as 'elk' | undefined }))
    const curveChoice = choice(diagramsStrings.curveLabel, [[undefined, diagramsStrings.curveBasis, 'activity'], ['step', diagramsStrings.curveStep, 'git-branch'], ['linear', diagramsStrings.curveLinear, 'minus']],
      value => setOption({ curve: value as 'step' | 'linear' | undefined }))
    const options = doc.createElement('div'); options.className = 'md-diagram-options'
    const optionsToggle = doc.createElement('button'); optionsToggle.type = 'button'; optionsToggle.className = 'md-diagram-options-toggle'; optionsToggle.setAttribute('aria-expanded', 'false')
    const optionsName = doc.createElement('span'); optionsName.className = 'md-diagram-options-name'; optionsName.textContent = diagramsStrings.appearanceLabel
    const optionsState = doc.createElement('span'); optionsState.className = 'md-diagram-options-state'
    optionsToggle.append(createIconElement(doc, 'chevron-right', 14), optionsName, optionsState)
    const optionsBody = doc.createElement('div'); optionsBody.className = 'md-diagram-options-body'; optionsBody.hidden = true
    optionsBody.id = `md-diagram-options-${++nextDiagram}`; optionsToggle.setAttribute('aria-controls', optionsBody.id)
    optionsBody.append(directionChoice.row, layoutChoice.row, curveChoice.row)
    optionsToggle.onclick = () => { const open = optionsToggle.getAttribute('aria-expanded') !== 'true'; optionsToggle.setAttribute('aria-expanded', String(open)); fold(optionsBody, open) }
    options.append(optionsToggle, optionsBody)
    panel.append(panelHead, sourceLabel, code, captionLabel, options, hint)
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
    visual.addEventListener('dblclick', event => {
      if (opened && event.composedPath().some(node => node instanceof Element && node.matches('.node, .edgeLabel'))) return
      // A board's block being edited (its panel closed by Esc) opens its source again, as the first double click did.
      const block = visual.closest<HTMLElement>('[data-md-module]') ?? visual
      if (!opened && floating() && editable()) editors.get(figure)?.(block); else zoom(block)
    })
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
    // Monaco is weak on touch: a coarse pointer keeps the textarea (§ 4.1).
    const wantsMonaco = () => !!view?.matchMedia && !view.matchMedia('(pointer: coarse)').matches
    let fix: (() => void) | undefined
    /** The sentence under the diagram: a problem at its line with its fix, a note, or nothing. */
    const say = (text: string, problemFix?: DiagramProblem['fix'], error = false) => {
      // A folded sentence keeps its last text while it folds (and its button), and leaves the accessibility tree.
      message.setAttribute('aria-hidden', String(!text))
      if (!text) { delete message.dataset.shown; return }
      status.textContent = text; message.dataset.shown = ''; message.dataset.tone = error ? 'error' : 'note'
      fixButton.hidden = !problemFix || !editable()
      fixButton.textContent = problemFix?.label ?? ''
      fix = problemFix && (() => setSource(problemFix.source))
    }
    const mark = (next: DiagramProblem | undefined) => {
      problem = next
      monaco?.setDiagnostics(next ? [{ line: next.line, message: next.message, severity: 'error', source: 'Mermaid' }] : [], 'diagram')
    }
    const sayProblem = (next: DiagramProblem) => { mark(next); say(diagramsStrings.problemAt(next.line, next.message), next.fix, true) }
    fixButton.onclick = () => fix?.()
    let opened = false
    let full: { dialog: HTMLDialogElement; release: () => void; back: () => void } | undefined
    const fullscreenLabel = () => full ? diagramsStrings.fullscreenLeave : diagramsStrings.fullscreenEnter
    const syncFullscreen = () => {
      fullscreen.replaceChildren(createIconElement(doc, full ? 'minimize-2' : 'maximize-2', 14))
      fullscreen.title = fullscreenLabel(); fullscreen.setAttribute('aria-label', fullscreenLabel()); fullscreen.setAttribute('aria-pressed', String(!!full))
    }
    /** The drawing and the source side by side over the whole screen; the same elements, moved into a modal dialog and back. */
    const enterFullscreen = () => {
      if (full || !opened || !context.editor) return
      const dialog = doc.createElement('dialog'); dialog.className = 'md-diagram-fullscreen'; dialog.setAttribute('aria-label', diagramsStrings.sourceEditorTitle)
      copyMarkdownOverlayTheme(context.editor.view.dom, dialog)
      const preview = doc.createElement('div'); preview.className = 'md-diagram-fullscreen-preview'
      // On a board the panel floats in an anchored popover, which a modal dialog would leave: it closes and opens again on the way back.
      const wasFloating = !!closeFloating
      if (wasFloating) { suspendFloating = true; closeFloating!(); closeFloating = undefined; suspendFloating = false }
      const visualPlace = [visual.parentNode!, visual.nextSibling] as const
      preview.append(visual); dialog.append(preview, panel); doc.body.append(dialog)
      drawing.host.toggleAttribute('data-zoomed', true)
      const release = registerMarkdownOverlay(context.editor, dialog, { modal: true })
      dialog.addEventListener('cancel', event => { event.preventDefault(); leaveFullscreen() })
      full = { dialog, release, back: () => {
        visualPlace[0].insertBefore(visual, visualPlace[1]?.parentNode === visualPlace[0] ? visualPlace[1] : null)
        drawing.host.toggleAttribute('data-zoomed', false)
        if (wasFloating && opened) openFloating(); else figure.append(panel)
      } }
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '')
      const motion = markdownMotion(dialog)
      animateMarkdownMotion(dialog, [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: motion.duration('base'), fill: 'none' }, motion)
      animateMarkdownMotion(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: motion.duration('base'), fill: 'none', pseudoElement: '::backdrop' }, motion)
      syncFullscreen(); handles?.refresh(); (monaco ?? textarea).focus()
    }
    const leaveFullscreen = (instant = false) => {
      const current = full
      if (!current) return
      full = undefined; syncFullscreen()
      const finish = () => { current.release(); current.dialog.close?.(); current.dialog.remove(); current.back(); handles?.refresh() }
      if (instant) { finish(); return }
      const motion = markdownMotion(current.dialog), duration = motion.duration('target')
      animateMarkdownMotion(current.dialog, [{ opacity: 0 }], { duration, fill: 'forwards', pseudoElement: '::backdrop' }, motion)
      void animateMarkdownMotion(current.dialog, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.98)' }], { duration, fill: 'forwards' }, motion)
        .finished.then(() => { finish(); if (opened) fullscreen.focus({ preventScroll: true }) }, finish)
    }
    fullscreen.onclick = () => { if (full) leaveFullscreen(); else enterFullscreen() }
    let suspendFloating = false
    // A block in a box of its own (a board's item, `data-md-single-block`) under the board's zoom: the source opens as an anchored
    // panel at screen scale beside it (Monaco measures wrong under a transform, and the box would clip it); the block stays the preview.
    const floating = () => !!context.editor?.view.dom.closest('[data-md-single-block]')
    let closeFloating: (() => void) | undefined
    /** Opens or closes the source panel; `instant` when writing was taken away (the panel goes at once, contract J1.2). */
    const openFloating = () => {
      if (!context.editor) return
      closeFloating = openMarkdownContextPopover({ editor: context.editor, anchor: figure, title: diagramsStrings.sourceEditorTitle, className: 'md-diagram-popover',
        trackSelection: false, signal, interactionRoots: [visual], render(body) {
          body.append(panel)
          return () => { closeFloating = undefined; if (opened && !suspendFloating) showEditor(false, true); if (!full) figure.append(panel) }
        } })
    }
    const showEditor = (show: boolean, instant = false) => {
      if (opened === show) { if (!show) fold(panel, false, instant); return }
      opened = show
      context.closeHistory?.()
      // The panel closes with the keyboard in it (a second Enter on the selected block): the focus goes back to the block, not to a hidden field.
      const keyboardInside = !show && panel.contains(doc.activeElement)
      const inline = !(show ? floating() : closeFloating)
      const before = inline ? visual.getBoundingClientRect() : undefined
      anchor?.setAttribute('aria-expanded', String(show))
      const beside = !show && inline && !instant && view?.getComputedStyle(figure).display === 'grid'
      if (!beside) figure.toggleAttribute('data-editing', show && inline)
      drawing.host.toggleAttribute('data-interactive', show)
      // The drawing is a picture at rest and a group of nodes to work with while the source is open.
      drawing.host.setAttribute('role', show ? 'group' : 'img')
      if (!show) leaveFullscreen(true)
      if (show && !inline && !closeFloating) openFloating()
      else if (!show && closeFloating) { const close = closeFloating; closeFloating = undefined; close() }
      // While the source is open the drawing is a tool (click → line, handles): its clicks do not reselect the block.
      visual.toggleAttribute('data-md-no-select', show)
      // The sentence about the source sits under the field while it is open, so it never pushes the field away while typing.
      if (show) panel.insertBefore(message, captionLabel); else figure.insertBefore(message, foot)
      if (beside) {
        // Beside the drawing the panel folds where it is; only then the drawing takes the whole width, gliding there.
        fold(panel, false, false, () => { if (opened) return; const wide = visual.getBoundingClientRect(); figure.toggleAttribute('data-editing', false); glide(wide); fold(foot, true) })
      } else {
        fold(panel, show, instant || !inline); if (inline) fold(foot, !show, instant)
        if (before) glide(before)
      }
      handles?.refresh()
      if (show) { if (wantsMonaco()) mountMonaco(); (monaco ?? textarea).focus() }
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
    editors.set(figure, nextAnchor => { if (editable()) { anchor = nextAnchor; showEditor(!opened) } })
    sourcePreview.addEventListener('click', event => { const block = figure.closest<HTMLElement>('[data-md-module]'); if (block && editable() && !opened) { event.preventDefault(); editors.get(figure)?.(block) } })
    // The source editor downloads when the reader shows that they may open it, never with the page.
    const prefetch = () => { if (editable() && wantsMonaco()) prefetchSourceEditor() }
    foot.addEventListener('pointerenter', prefetch); foot.addEventListener('focusin', prefetch)
    // The block itself (a click or Enter opened the panel) is no focus target: back to the editor and its node selection.
    const returnFocus = () => { anchor?.focus(); if (anchor && doc.activeElement !== anchor) context.editor?.view.focus() }
    close.onclick = () => { showEditor(false); returnFocus() }
    const syncContent = () => {
      caption.textContent = context.data.caption; caption.hidden = !context.data.caption
      sourcePreview.textContent = context.data.source
      drawing.host.setAttribute('aria-label', context.data.caption || diagramsStrings.title)
      const chart = readFlowchart(context.data.source), direction = chart?.direction === 'TB' ? 'TD' : chart?.direction ?? 'TD'
      directionChoice.row.hidden = !chart; directionChoice.sync(direction)
      // Mermaid lays these kinds out with its shared renderer (ELK applies); lines are a flowchart's setting.
      const kind = context.data.source.split('\n').find(line => line.trim() && !/^\s*%%/.test(line))?.trim().split(/\s/)[0] ?? ''
      layoutChoice.row.hidden = !/^(?:flowchart|graph|stateDiagram(?:-v2)?|classDiagram(?:-v2)?|erDiagram|requirementDiagram)$/.test(kind)
      curveChoice.row.hidden = !chart
      options.hidden = !chart && layoutChoice.row.hidden
      layoutChoice.sync(context.data.layout); curveChoice.sync(context.data.curve)
      // The folded section says what is set: „Zleva doprava · Klasické · Oblé“.
      optionsState.textContent = [chart && directionChoice.text(direction), !layoutChoice.row.hidden && layoutChoice.text(context.data.layout), chart && curveChoice.text(context.data.curve)]
        .filter(Boolean).join(' · ')
    }
    drawing.host.setAttribute('role', 'img'); drawing.host.dataset.mdShadowControls = ''
    syncFullscreen()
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
        const found = unsafeProblem(data.source)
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
                layout: data.layout ?? 'dagre', look: 'classic', theme: 'base', themeVariables, themeCSS: '.node rect, .actor { rx: 8; ry: 8; }', suppressErrorRendering: true, htmlLabels: false,
                flowchart: { htmlLabels: false, curve: data.curve ?? 'basis', padding: 16, nodeSpacing: 38, rankSpacing: 48 },
                sequence: { actorMargin: 48, boxMargin: 12, messageMargin: 34 },
                secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'htmlLabels', 'flowchart', 'theme', 'themeVariables', 'themeCSS'],
              })
              // The parser's error, at its line in Czech, instead of a raw render failure; the last good drawing stays.
              try { await mermaid.parse(data.source) } catch (cause) {
                if (!stopped && !signal.aborted && current === generation) sayProblem(twoDiagramsProblem(data.source) ?? describeParseError(cause, data.source))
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
          say(diagramsStrings.renderFailed(cause instanceof Error ? cause.message : diagramsStrings.invalidSource, hasVisual), undefined, true)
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
        const next = normalizeDiagram({ ...context.data, source: textarea.value, caption: captionInput.value })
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
      // The replacement is one undo step of its own, as the sentence promises („Ctrl+Z vrátí původní“), not folded into the typing.
      if (replace) { context.closeHistory?.(); say(diagramsStrings.pasteReplaced); queueMicrotask(() => context.closeHistory?.()) }
      return { text: clean, replaceAll: replace }
    }
    const mountMonaco = () => {
      if (monaco || mounting || stopped) return
      mounting = true
      mountSourceEditor(code, {
        language: 'mermaid', value: textarea.value, ariaLabel: diagramsStrings.sourceLabel, modelScope: 'diagram', labels: markdownStrings.source,
        readonly: !editable(),
        onChange: value => { textarea.value = value; save() },
        onEscape: () => { if (full) leaveFullscreen(); else { showEditor(false); returnFocus() } },
        history: { undo, redo },
        transformPaste: pasted,
        setup: async api => (await import('./monacoSetup')).setupMermaidSource(api),
      }).then(editor => {
        mounting = false
        if (stopped) { editor.destroy(); return }
        monaco = editor
        if (editor.getValue() !== textarea.value) editor.syncValue(textarea.value)
        mark(problem)
        // The textarea was the field while Monaco loaded: Monaco takes its place (and its keyboard) once it is there.
        const typing = doc.activeElement === textarea
        sourceLabel.hidden = true; code.hidden = false; editor.layout()
        if (typing) editor.focus()
      }, () => {
        // Monaco did not load (offline, a blocked chunk): the textarea stays the field.
        mounting = false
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
    visual.addEventListener('mousedown', event => { if (opened) event.stopPropagation() })
    // Esc on a node of the open drawing closes the panel, as from the source (decision 7).
    visual.addEventListener('keydown', event => { if (event.key === 'Escape' && opened && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); if (full) leaveFullscreen(); else { showEditor(false); returnFocus() } } })
    drawing.root.addEventListener('click', event => {
      if (!opened || !(event.target instanceof Element) || event.defaultPrevented) return
      const line = drawingLine(context.data.source, clickedNames(event.target))
      if (line) reveal(line)
    })
    handles = attachFlowchartHandles({
      root: drawing.root, stage: drawing.stage, doc,
      active: () => opened && editable(),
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
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (full) leaveFullscreen(); else { showEditor(false); returnFocus() } return }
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
        retainMarkdownDraft(context.editor, 'diagram', diagramsStrings.title, context.data, { ...context.data, source: textarea.value, caption: captionInput.value })
      }
      composition.destroy(); themeObserver?.disconnect(); editors.delete(figure); signal.removeEventListener('abort', stop); showEditor(false, true)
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
        const drawingChanged = sourceChanged || context.data.layout !== next.data.layout || context.data.curve !== next.data.curve
        // A collaborator's change or the document's undo: the field follows without moving the cursor.
        if (sourceChanged && textarea.value !== next.data.source) { textarea.value = next.data.source; monaco?.syncValue(next.data.source) }
        if (context.data.caption !== next.data.caption && captionInput.value !== next.data.caption) captionInput.value = next.data.caption
        context = next; syncContent()
        if (!editable()) showEditor(false, true)
        monaco?.setReadonly(!editable())
        if (drawingChanged) paint()
      },
      // The diagram stays drawn (contract J1.2). Writing stopped: the panel closes, and text the node does not hold stays in the fields,
      // kept and announced as when the render is replaced; writing again drops the kept copy.
      editable(on) {
        if (stopped || signal.aborted || !context.editor) return
        monaco?.setReadonly(!on)
        if (on) { takeMarkdownDraft(context.editor, 'diagram', context.data); return }
        showEditor(false, true)
        if (textarea.value !== context.data.source || captionInput.value !== context.data.caption) {
          retainMarkdownDraft(context.editor, 'diagram', diagramsStrings.title, context.data, { ...context.data, source: textarea.value, caption: captionInput.value })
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
