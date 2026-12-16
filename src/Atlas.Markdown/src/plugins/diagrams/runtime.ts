import { markdownStrings, addMarkdownReadActions, copyMarkdownOverlayTheme, createIconElement, registerMarkdownOverlay, type MarkdownIconName, animateMarkdownMotion, copyMarkdownText, markdownMotion, zoomMarkdownBlock, createMarkdownModuleLoader, isMarkdownComposition, retainMarkdownDraft, takeMarkdownDraft, trackMarkdownComposition, type MarkdownModuleRuntime } from '../../core'
import { mapTextPosition, markdownChartPalette, markdownOutsideCarets, mergeTexts, textEdits, createInlineMarkdownField, plainInlineMarkdown, renderInlineMarkdown, type InlineMarkdownField } from '../../core'
import { mountSourceEditor, prefetchSourceEditor, type SourceEditor } from '../../source'
import { diagramsStrings } from './runtimeStrings'
import { DIAGRAM_EDGE_LIMIT, DIAGRAM_SOURCE_LIMIT, normalizeDiagram, type MarkdownDiagramData } from './index'
import { cleanPaste, describeParseError, twoDiagramsProblem, unsafeProblem, withoutFetches, type DiagramProblem } from './problems'
import { diagramDrawing, themeCss } from './drawing'
import { drawInFrame, type DiagramResult } from './frame'
import type { MermaidConfig } from 'mermaid'
import { flowLine, readFlowchart, setDirection } from './flowchart'
import { attachDiagramHandles } from './diagramHandles'
import { attachPreviewZoom } from './previewZoom'
import { readClasses } from './classDiagram'
import { readEr } from './er'
import { readMindmap } from './mindmap'
import { readSequence } from './sequence'
import { readState } from './state'
import styles from './style.css?inline'
import drawingStyles from './drawing.css?inline'

const loadMermaid = createMarkdownModuleLoader(async () => (await import('mermaid')).default)
/** Edges ELK may lay out; above it a diagram is drawn with the classic layout (ELK took seconds on the main thread). */
const ELK_EDGE_LIMIT = 200
/** A diagram's lines: a flowchart's as read; another kind's (state, class, ER, requirement) as its lines with a link (`--`, `..`). */
const edgeCount = (source: string) => readFlowchart(source)?.edges.length ?? source.split('\n').filter(line => /--|\.\./.test(line)).length
let nextDiagram = 0
/**
 * Drawings wait their turn, one at a time and each in a task of its own: Mermaid holds the main thread while it lays one out (seconds for
 * a large one), and a board of large diagrams ran them back to back in one task of 13 s. The page answers between two of them (input,
 * a frame), and those in view go first.
 */
const queue: { draw: () => Promise<unknown>; seen: () => boolean; done: (value: unknown) => void; failed: (cause: unknown) => void }[] = []
let drawing = false
function inTurn<T>(draw: () => Promise<T>, seen: () => boolean): Promise<T> {
  const turn = new Promise<T>((done, failed) => queue.push({ draw, seen, done: done as (value: unknown) => void, failed }))
  if (!drawing) void drawInTurn()
  return turn
}
async function drawInTurn() {
  drawing = true
  while (queue.length) {
    await new Promise(resolve => setTimeout(resolve, 0))
    const at = queue.findIndex(item => item.seen()), [item] = queue.splice(Math.max(at, 0), 1)
    try { item!.done(await item!.draw()) } catch (cause) { item!.failed(cause) }
  }
  drawing = false
}
/** The handles of every diagram on the page: a drawing waits until no line is dragged in any of them. */
const handlesOnPage = new Set<ReturnType<typeof attachDiagramHandles>>()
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
/** Two #rrggbb colours mixed, `share` of the second. */
const mixHex = (a: string, b: string, share: number) => hex([1, 3, 5].map(at => Math.round(parseInt(a.slice(at, at + 2), 16) * (1 - share) + parseInt(b.slice(at, at + 2), 16) * share)))

/**
 * Mermaid derives further colors from hex values, so normalize editor CSS colors first. Read from the container's computed tokens
 * only: a probe element inside the diagram (as before) restyled the whole drawing (`:last-child`, `:has()`) at every re-read, which
 * follows any class change of an ancestor (a board's gesture, a selection, the sidebar).
 */
function diagramTheme(container: HTMLElement) {
  const doc = container.ownerDocument, view = doc.defaultView
  const style = view?.getComputedStyle(container)
  const color = (token: string, fallback: string) => {
    const value = style?.getPropertyValue(token).trim() || fallback
    if (/^#[\da-f]{6}$/i.test(value)) return value
    if (/^#[\da-f]{3}$/i.test(value)) return `#${value.slice(1).split('').map(character => character.repeat(2)).join('')}`
    const rgb = value.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
    if (rgb) return hex(rgb.slice(1, 4).map(Number))
    // Anything else CSS reads as a colour (a name, oklch(), color-mix()): one pixel painted in it gives it in sRGB. A value the canvas
    // refuses leaves the last fill as it was, which the sentinel tells.
    const pixel = pixelOf(doc)
    if (!pixel) return fallback
    pixel.fillStyle = '#010203'; pixel.fillStyle = value
    if (pixel.fillStyle === '#010203') return fallback
    pixel.clearRect(0, 0, 1, 1)
    pixel.fillRect(0, 0, 1, 1)
    const painted = pixel.getImageData(0, 0, 1, 1).data
    return painted[3] ? hex(painted) : fallback
  }
  const background = color('--paper', '#ffffff'), primary = color('--accent-soft', '#e3f4f7')
  const secondary = color('--bg-2', '#edf5f6'), accent = color('--accent', '#58a9b9')
  const text = color('--text', '#102f36'), muted = color('--text-dim', '#49676e')
  // The accent a third of the way to the text: an outline that reads at 3:1 on the light and the dark ground (the bare accent was 2.4:1).
  const border = mixHex(accent, text, 0.35)
  return {
    fontFamily: style?.getPropertyValue('--font-sans').trim() || 'Inter, ui-sans-serif, sans-serif', fontSize: '14px',
    background, primaryColor: primary, primaryBorderColor: border, primaryTextColor: text,
    secondaryColor: secondary, secondaryBorderColor: border, secondaryTextColor: text,
    tertiaryColor: background, tertiaryBorderColor: border, tertiaryTextColor: text,
    // The rows of an entity in the colour of its header (Mermaid lightens them to white and zebra stripes).
    rowOdd: primary, rowEven: primary,
    textColor: text, lineColor: muted, edgeLabelBackground: background,
    clusterBkg: secondary, clusterBorder: border, nodeBorder: border,
    actorBkg: primary, actorBorder: border, actorTextColor: text, actorLineColor: border,
    signalColor: muted, signalTextColor: text, labelBoxBkgColor: secondary, labelBoxBorderColor: border,
    labelTextColor: text, loopTextColor: text, noteBkgColor: secondary, noteTextColor: text, noteBorderColor: border,
    activationBkgColor: primary, activationBorderColor: border,
    // A pie's slices in the editor's chart palette (charts/chartRenderer.ts): derived from the pale surfaces above they could hardly be
    // told apart. Slices part on the ground's colour, as a chart's do.
    ...Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`pie${index + 1}`, pieColors[index % pieColors.length]!])), pieStrokeColor: background, pieOuterStrokeColor: border, pieOpacity: '1',
  }
}
const pieColors = markdownChartPalette

/**
 * Mermaid asks every line it draws for its length (`getTotalLength`), which lays the whole page out once per line (a third of a second on
 * a flowchart of 400 nodes) for a value only its `neo` look uses. While it draws, a path is measured on a detached copy of its `d`: the
 * browser's own computation and the same numbers (compared on 768 drawn lines), without the layout.
 */
async function withDetachedPaths<T>(doc: Document, draw: () => Promise<T>): Promise<T> {
  const probe = doc.createElementNS('http://www.w3.org/2000/svg', 'path'), proto = Object.getPrototypeOf(probe) as Record<string, unknown>
  const names = ['getTotalLength', 'getPointAtLength'], own = names.map(name => Object.getOwnPropertyDescriptor(proto, name)), measure = names.map(name => proto[name])
  if (measure.some(method => typeof method !== 'function')) return draw()
  names.forEach((name, index) => Object.defineProperty(proto, name, {
    configurable: true, writable: true,
    value(this: SVGElement, ...args: unknown[]) {
      // Only a path whose shape is its attribute (not CSS `d: path(…)`).
      const d = this.localName === 'path' && !this.style?.getPropertyValue('d') ? this.getAttribute('d') : null
      if (d !== null) probe.setAttribute('d', d)
      return (measure[index] as (...args: unknown[]) => unknown).apply(d === null ? this : probe, args)
    },
  }))
  try { return await draw() } finally { names.forEach((name, index) => own[index] ? Object.defineProperty(proto, name, own[index]!) : delete proto[name]) }
}

/**
 * Each read Mermaid makes (a text's width, a box) lays the page out, and the browser lays out again every text of every drawing already
 * shown: on a board of eleven large diagrams one drawing took 14 s, 2.2 s with those texts out of the layout. While Mermaid measures,
 * the texts of the drawings on the page are set aside (drawing.css) and are back before any frame is painted: a frame between two of
 * Mermaid's steps (it waits for a module now and then) has them back first, and its next read sets them aside again.
 */
async function withTextsAside<T>(doc: Document, draw: () => Promise<T>): Promise<T> {
  const view = doc.defaultView as (Window & Record<string, { prototype: Record<string, unknown> } | undefined>) | null
  const reads = ([['SVGTextContentElement', 'getComputedTextLength'], ['SVGTextContentElement', 'getSubStringLength'], ['SVGGraphicsElement', 'getBBox']] as const)
    .map(([type, name]) => ({ proto: view?.[type]?.prototype, name })).filter(({ proto, name }) => typeof proto?.[name] === 'function')
  if (!view?.requestAnimationFrame || !reads.length) return draw()
  let aside: Element[] | undefined, frame: number | undefined, inFrame = false
  const back = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame)
    for (const host of aside ?? []) host.removeAttribute('data-texts-aside')
    aside = frame = undefined
  }
  // A frame puts them back, and no read later in that frame (another callback, a layout observer) sets them aside before it is painted.
  const backForFrame = () => { frame = undefined; back(); inFrame = true; view.setTimeout(() => { inFrame = false }, 0) }
  const own = reads.map(({ proto, name }) => Object.getOwnPropertyDescriptor(proto!, name))
  reads.forEach(({ proto, name }) => {
    const read = proto![name] as (...args: unknown[]) => unknown
    Object.defineProperty(proto!, name, {
      configurable: true, writable: true,
      value(this: Node, ...args: unknown[]) {
        // Mermaid measures in the document (its scratch element); a part of a drawing (its own shadow root) is read with the texts back.
        if (this.getRootNode?.() !== doc) back()
        else if (!aside && !inFrame) {
          aside = [...doc.querySelectorAll('.md-diagram-drawing')]
          for (const host of aside) host.setAttribute('data-texts-aside', '')
          frame = view.requestAnimationFrame(backForFrame)
        }
        return read.apply(this, args)
      },
    })
  })
  try { return await draw() } finally {
    reads.forEach(({ proto, name }, index) => own[index] ? Object.defineProperty(proto!, name, own[index]!) : delete proto![name])
    back()
  }
}

/**
 * Mermaid in the page itself, where the render frame cannot draw (frame.ts): in a scratch element of the document, with the texts of
 * the drawings shown set aside and the lines measured detached while it does. The parser is asked only once drawing failed: render
 * parses the source itself, and a parse first made every drawing parse twice.
 */
async function drawInPage(doc: Document, id: string, source: string, config: MermaidConfig, lifetime: AbortSignal): Promise<DiagramResult> {
  // Text measured before the page's web font has loaded would be measured in the fallback (the characters of the source decide which
  // faces of it are needed, a Czech one the latin-ext one too).
  const theme = config.themeVariables as { fontFamily?: string; fontSize?: string } | undefined
  const [mermaid] = await Promise.all([loadMermaid(), theme?.fontFamily ? doc.fonts?.load(`${theme.fontSize ?? '14px'} ${theme.fontFamily}`, source).catch(() => []) : undefined])
  const scratch = doc.createElement('div'); scratch.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'; doc.body.append(scratch)
  const removeScratch = () => scratch.remove()
  lifetime.addEventListener('abort', removeScratch, { once: true })
  try {
    mermaid.initialize(config)
    try { return { svg: (await withTextsAside(doc, () => withDetachedPaths(doc, () => mermaid.render(id, source, scratch)))).svg } } catch (failure) {
      try { await mermaid.parse(source) } catch (cause) { return { parseError: cause } }
      throw failure
    }
  } finally { lifetime.removeEventListener('abort', removeScratch); scratch.remove() }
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
    const fixButton = doc.createElement('button'); fixButton.type = 'button'; fixButton.className = 'md-btn md-diagram-fix'; fixButton.hidden = true
    const messageBody = doc.createElement('div'); messageBody.append(status, fixButton); message.append(messageBody)
    // Editing is a wide dialog over the page, as the OpenAPI source is: the source on the left and the drawing on the right at full
    // height. One bar on top, as the page source has: the diagram's name to rename in place, the drawing's look as icon choices,
    // „Hotovo“ at the right; the source's problem under the source. Writing stays live (decision 7): no Apply, Esc or „Hotovo“
    // closes. The same elements move into the dialog and back; the page keeps a still copy.
    const panel = doc.createElement('div'); panel.className = 'md-diagram-source-editor'; panel.hidden = true
    panel.dataset.mdNoSelect = ''
    const iconButton = (label: string, icon: MarkdownIconName) => {
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'md-btn md-diagram-icon-button'
      button.append(createIconElement(doc, icon, 16)); button.title = label; button.setAttribute('aria-label', label)
      return button
    }
    const panelHead = doc.createElement('header'); panelHead.className = 'md-diagram-editor-head'
    // The name is the caption under the drawing: a writer renames it in place, a reader reads it as the dialog's title.
    const title = doc.createElement('h2')
    // The name is one line of inline Markdown, written with the page editor's inline field (bold, italic, strike, code, link).
    const nameHost = doc.createElement('div'); nameHost.className = 'md-diagram-name'
    // Its callbacks reach what the dialog builds below.
    let onName = () => {}, onNameEnter = () => {}
    // Its editor is built when a writer opens the dialog, not for every diagram of the page; until then the name is a value.
    let nameField: InlineMarkdownField | undefined, nameValue = context.data.caption, nameReadOnly = true
    const captionInput = {
      get value() { return nameField?.value ?? nameValue },
      set value(value: string) { nameValue = value; if (nameField) nameField.value = value },
      set readOnly(value: boolean) { nameReadOnly = value; if (nameField) nameField.readOnly = value },
    }
    const mountName = () => {
      nameField ??= createInlineMarkdownField(nameHost, { value: nameValue, label: diagramsStrings.captionLabel, placeholder: diagramsStrings.captionPlaceholder,
        maxLength: 500, readOnly: nameReadOnly, onInput: () => onName(), onContinue: () => onNameEnter() })
    }
    signal.addEventListener('abort', () => nameField?.destroy(), { once: true })
    const look = doc.createElement('div'); look.className = 'md-diagram-look'
    const maximize = iconButton(diagramsStrings.fullscreenEnter, 'maximize-2'); maximize.classList.add('md-diagram-maximize')
    const close = doc.createElement('button'); close.type = 'button'
    const headTools = doc.createElement('div'); headTools.className = 'md-diagram-editor-tools'; headTools.append(maximize, close)
    panelHead.append(title, nameHost, look, headTools)
    // The textarea holds the source at all times: the field on touch and while Monaco loads, its mirror once Monaco is there.
    const sourceLabel = doc.createElement('label'); sourceLabel.className = 'md-diagram-source-field'
    const textarea = doc.createElement('textarea'); textarea.maxLength = DIAGRAM_SOURCE_LIMIT; textarea.spellcheck = false
    textarea.setAttribute('aria-label', diagramsStrings.sourceLabel); textarea.autocapitalize = 'off'; textarea.autocomplete = 'off'; sourceLabel.append(textarea)
    const code = doc.createElement('div'); code.className = 'md-diagram-code'; code.hidden = true
    // Esc is Monaco's first (its suggestions, its find box), and the editor's only when Monaco has nothing to dismiss (onEscape).
    code.dataset.mdOwnEscape = ''
    const sourcePane = doc.createElement('div'); sourcePane.className = 'md-diagram-editor-source'; sourcePane.append(sourceLabel, code)
    const previewPane = doc.createElement('div'); previewPane.className = 'md-diagram-editor-preview'
    const hint = doc.createElement('p'); hint.className = 'md-diagram-editor-hint'; hint.textContent = diagramsStrings.editHint
    // What a gesture says while it lasts (a drag, a choice, a refusal) is read out too: the hint line itself is not a live region (its rest
    // text would be read at every change of mode).
    const announce = doc.createElement('p'); announce.className = 'md-diagram-announce'; announce.setAttribute('aria-live', 'polite')
    previewPane.append(hint, announce)
    // The source's column: the source, and under it the sentence about it (its problem and fix) while the dialog is open.
    const sourceSide = doc.createElement('div'); sourceSide.className = 'md-diagram-editor-side'; sourceSide.append(sourcePane)
    const editorBody = doc.createElement('div'); editorBody.className = 'md-diagram-editor-body'; editorBody.append(sourceSide, previewPane)
    panel.append(panelHead, editorBody)
    // The drawing's look: one choice each, icons with their names as tooltips, shown for the kinds that read it.
    const choice = (label: string, options: readonly (readonly [string | undefined, string, MarkdownIconName])[], apply: (value: string | undefined) => void) => {
      const group = doc.createElement('div'); group.className = 'md-diagram-pills'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', label)
      const buttons = options.map(([value, text, icon]) => {
        const button = iconButton(`${label}: ${text}`, icon); button.classList.remove('md-diagram-icon-button')
        button.onclick = () => apply(value)
        group.append(button)
        return [value, button] as const
      })
      look.append(group)
      return { group, sync(current: string | undefined) { for (const [value, button] of buttons) button.setAttribute('aria-pressed', String(value === current)) } }
    }
    const setOption = (patch: Partial<Pick<MarkdownDiagramData, 'layout' | 'curve'>>) => {
      if (!editable()) return
      const next: Record<string, unknown> = { ...context.data, ...patch }
      for (const key of ['layout', 'curve'] as const) if (next[key] === undefined) delete next[key]
      context.closeHistory?.(); context.update!(normalizeDiagram(next)); context.closeHistory?.()
    }
    // A flowchart's direction is its first line: the choice rewrites it.
    const directionChoice = choice(diagramsStrings.directionLabel, [['LR', diagramsStrings.directionLR, 'arrow-right'], ['TD', diagramsStrings.directionTD, 'arrow-down'],
      ['RL', diagramsStrings.directionRL, 'arrow-left'], ['BT', diagramsStrings.directionBT, 'arrow-up']],
      value => { if (diverged()) { save(); return } const next = setDirection(context.data.source, value as 'LR' | 'TD' | 'RL' | 'BT'); if (next !== undefined) setSource(next) })
    // The icons of the board's own line choices (BoardContextToolbar): one shape for one concept.
    const layoutChoice = choice(diagramsStrings.layoutLabel, [[undefined, diagramsStrings.layoutClassic, 'workflow'], ['elk', diagramsStrings.layoutElk, 'network']],
      value => setOption({ layout: value as 'elk' | undefined }))
    const curveChoice = choice(diagramsStrings.curveLabel, [[undefined, diagramsStrings.curveBasis, 'activity'], ['step', diagramsStrings.curveStep, 'git-branch'], ['linear', diagramsStrings.curveLinear, 'minus']],
      value => setOption({ curve: value as 'step' | 'linear' | undefined }))
    const composition = trackMarkdownComposition(panel)
    // The read actions' line under the drawing, the same for a reader and a writer (J7.1).
    const foot = doc.createElement('div'); foot.className = 'md-diagram-foot'
    figure.append(visual, caption, message, foot, panel); container.append(style, figure)
    // What a reader may do with the diagram too (J1.3): enlarge the drawing, take its source.
    const current = () => drawing.stage.querySelector<SVGSVGElement>(':scope > svg:not([data-leaving])')
    // Fit, out, natural size, in (and Ctrl with the wheel) in the dialog's preview: it opens with the drawing fitted.
    const previewZoom = attachPreviewZoom({ pane: previewPane, host: drawing.host, drawing: current, zoomed: () => handles?.refresh(), withDrawing: [hint] })
    previewPane.append(previewZoom.controls)
    const zoom = (opener: HTMLElement) => {
      const drawn = current(); if (!drawn) return
      zoomMarkdownBlock({ opener, editor: context.editor, signal, label: plainInlineMarkdown(context.data.caption) || diagramsStrings.title, render(body) {
        const copy = drawingHost(doc); copy.stage.append(drawn.cloneNode(true)); copy.host.dataset.zoomed = ''; body.append(copy.host)
      } })
    }
    // One detail of a diagram, whichever way it is asked for (the toolbar's „Diagram“, the corner's „Otevřít diagram“, a double click):
    // its dialog, source beside the drawing, to edit for one who may write and to read for the others. Without an editor (a static
    // rendering) the drawing only enlarges.
    const openDetail = (opener: HTMLElement) => {
      if (opened) return
      if (!context.editor) { zoom(opener); return }
      anchor = opener; showEditor(true)
    }
    visual.addEventListener('dblclick', () => openDetail(visual.closest<HTMLElement>('[data-md-module]') ?? visual))
    addMarkdownReadActions(foot, signal, [
      { label: diagramsStrings.openDetail, icon: 'maximize-2', run: openDetail },
      { label: markdownStrings.modules.copyWhat(diagramsStrings.sourceSummary.toLowerCase()), icon: 'copy', run: button => copyMarkdownText(button, context.data.source) },
    ])
    let stopped = false, generation = 0, timer: number | undefined, hasVisual = false, anchor: HTMLElement | undefined
    const renderLifetime = new AbortController()
    let preparation: Promise<boolean> = Promise.resolve(false), finishTimer: ((ready: boolean) => void) | undefined
    // Set by each drawing, which reads the theme anyway: reading it here too resolved every diagram's style twice on mount.
    let themeSignature = ''
    let monaco: SourceEditor | undefined, mounting = false, problem: DiagramProblem | undefined, unwatchPeers: (() => void) | undefined
    // Carets in the source with collaborators (a collaborative editor only): the source is the node's own text, so a caret in it is a
    // document position after the node's start, and a colleague's caret inside the node is one in the source.
    const carets = () => markdownOutsideCarets(context.editor)
    const sourceRange = () => {
      const at = context.getPos?.(), node = at === undefined ? undefined : context.editor?.state.doc.nodeAt(at)
      return at === undefined || !node ? undefined : { start: at + 1, size: node.content.size }
    }
    const shareCaret = (caret: { anchor: number; head: number } | undefined) => {
      const range = sourceRange(), inside = (offset: number) => range!.start + Math.min(offset, range!.size)
      carets()?.publishOutside(caret && range ? { anchor: inside(caret.anchor), head: inside(caret.head) } : undefined)
    }
    const showPeers = () => {
      const range = sourceRange()
      if (!monaco || !opened || !range) return
      monaco.setPeers((carets()?.carets() ?? []).filter(caret => caret.head >= range.start && caret.head <= range.start + range.size)
        .map(caret => ({ id: String(caret.id), name: caret.name, light: caret.light, dark: caret.dark, offset: caret.head - range.start })))
    }
    let handles: ReturnType<typeof attachDiagramHandles> | undefined
    const editable = () => !stopped && !signal.aborted && !!context.editor?.isEditable && !!context.update
    // Monaco is weak on touch: a coarse pointer keeps the textarea (§ 4.1).
    const wantsMonaco = () => !!view?.matchMedia && !view.matchMedia('(pointer: coarse)').matches
    let fix: (() => void) | undefined
    /** The sentence about the source: a problem at its line with its fix, a note, or nothing. */
    // A note (the paste that replaced the source) outlives the drawing it caused and goes with the next one.
    let keepNote = false
    const say = (text: string, problemFix?: DiagramProblem['fix'], error = false) => {
      keepNote = !!text && !error
      // A folded sentence keeps its last text while it folds (and its button), and leaves the accessibility tree.
      message.setAttribute('aria-hidden', String(!text))
      // Its button folds with it but no longer acts: a fix for a source that has changed since would undo the change.
      message.inert = !text
      if (!text) { delete message.dataset.shown; fix = undefined; return }
      status.textContent = text; message.dataset.shown = ''; message.dataset.tone = error ? 'error' : 'note'
      fixButton.hidden = !problemFix || !editable()
      fixButton.textContent = problemFix?.label ?? ''
      // A fix is the whole source it was worked out for: once the source changed (typing, a colleague) it would overwrite that, so it
      // only asks for a fresh look instead.
      const basis = textarea.value
      fix = problemFix && (() => { if (textarea.value === basis) setSource(problemFix.source); else paint(0) })
    }
    const mark = (next: DiagramProblem | undefined) => {
      problem = next
      monaco?.setDiagnostics(next ? [{ line: next.line, message: next.message, severity: 'error', source: 'Mermaid' }] : [], 'diagram')
    }
    const sayProblem = (next: DiagramProblem) => { mark(next); say(diagramsStrings.problemAt(next.line, next.message), next.fix, true) }
    // After the fix the keyboard is back in the source (its button folds away, and Ctrl+Z belongs to the source).
    fixButton.onclick = () => { fix?.(); if (opened) (monaco ?? textarea).focus() }
    let opened = false
    let open: { dialog: HTMLDialogElement; release: () => void; still: HTMLElement } | undefined
    const restHint = () => !editable() ? diagramsStrings.viewHint : readFlowchart(context.data.source) ? diagramsStrings.editHintFlowchart
      : readSequence(context.data.source) ? diagramsStrings.editHintSequence : readState(context.data.source) ? diagramsStrings.editHintState
      : readClasses(context.data.source) ? diagramsStrings.editHintClass : readEr(context.data.source) ? diagramsStrings.editHintEr
      : readMindmap(context.data.source) ? diagramsStrings.editHintMindmap : diagramsStrings.editHint
    /** The open dialog edits (the reader may write) or only shows the diagram. */
    let writing = false
    const nameDialog = () => open?.dialog.setAttribute('aria-label', writing ? diagramsStrings.sourceEditorTitle : plainInlineMarkdown(context.data.caption) || diagramsStrings.title)
    const syncMode = () => {
      writing = editable()
      panel.toggleAttribute('data-readonly', !writing)
      title.hidden = writing; nameHost.hidden = !writing; if (writing) mountName(); nameDialog()
      // The confirmation sits where the page source has its Použít: „Hotovo“ for a writer, „Zavřít“ for a reader.
      close.textContent = writing ? diagramsStrings.hideSource : markdownStrings.close
      close.className = writing ? 'md-btn-primary' : 'md-btn'
      textarea.readOnly = !writing; captionInput.readOnly = !writing
      look.hidden = !writing
      hint.textContent = restHint()
      // A reader reads the source in the plain field: Monaco (megabytes) loads only for writing.
      if (writing && opened && wantsMonaco()) mountMonaco()
    }
    const syncMaximize = (maximized: boolean) => {
      open?.dialog.classList.toggle('is-maximized', maximized)
      const label = maximized ? diagramsStrings.fullscreenLeave : diagramsStrings.fullscreenEnter
      maximize.replaceChildren(createIconElement(doc, maximized ? 'minimize-2' : 'maximize-2', 16))
      maximize.title = label; maximize.setAttribute('aria-label', label)
    }
    maximize.onclick = () => syncMaximize(!open?.dialog.classList.contains('is-maximized'))
    /** The page keeps a still copy of the drawing while the drawing itself works in the dialog. */
    const stillCopy = () => {
      const still = doc.createElement('div'); still.className = 'md-diagram-visual'
      const drawn = current()
      if (drawn) { const copy = drawingHost(doc); copy.host.classList.add('md-diagram-still'); copy.stage.append(drawn.cloneNode(true)); copy.host.setAttribute('role', 'img'); copy.host.setAttribute('aria-label', plainInlineMarkdown(context.data.caption) || diagramsStrings.title); still.append(copy.host) }
      return still
    }
    /** Opens or closes the editor; `instant` when writing was taken away (it goes at once, contract J1.2). */
    // The close that is still animating, and how opening again plays it back on the same dialog from where it is.
    let closing: (() => void) | undefined, reopen: (() => void) | undefined, afterClose: (() => void) | undefined
    const showEditor = (show: boolean, instant = false) => {
      if (opened === show || (show && !context.editor)) return
      opened = show
      context.closeHistory?.()
      anchor?.setAttribute('aria-expanded', String(show))
      drawing.host.toggleAttribute('data-interactive', show)
      // The drawing is a picture at rest and a group of nodes to work with while the source is open.
      drawing.host.setAttribute('role', show ? 'group' : 'img')
      if (show && reopen) { reopen(); syncMode(); handles?.refresh(); showPeers(); (monaco ?? textarea).focus(); return }
      if (show) {
        const dialog = doc.createElement('dialog'); dialog.className = 'md-diagram-editor'
        copyMarkdownOverlayTheme(context.rootContainer ?? container, dialog)
        // Ctrl+Z and Ctrl+Shift+Z (Ctrl+Y) with the keyboard on the dialog itself (a click on an empty spot of it takes it there) undo the
        // diagram, as in the source and on a part of the drawing; a field keeps its own keys.
        dialog.addEventListener('keydown', event => {
          const target = event.composedPath()[0] as Element | undefined
          if (event.defaultPrevented || composition.active() || isMarkdownComposition(event, context.editor) || target?.closest?.('input, textarea, [contenteditable="true"]')) return
          if (!(event.ctrlKey || event.metaKey) || !['z', 'y'].includes(event.key.toLowerCase())) return
          event.preventDefault(); event.stopPropagation()
          if (event.shiftKey || event.key.toLowerCase() === 'y') redo(); else undo()
        })
        const still = stillCopy(); figure.replaceChild(still, visual)
        previewPane.prepend(visual); sourceSide.append(message)
        panel.hidden = false; dialog.append(panel); doc.body.append(dialog)
        drawing.host.toggleAttribute('data-zoomed', true); previewZoom.reset()
        const unregister = registerMarkdownOverlay(context.editor!, dialog, { modal: true })
        const release = () => { unlisten(); unregister() }
        dialog.addEventListener('cancel', event => { event.preventDefault(); showEditor(false); returnFocus() })
        // A press on the backdrop or anywhere outside the editor, or the focus leaving it, ends the editing (P4), as a click outside a panel.
        // A click on a spot of the dialog that takes no focus (its title, a label in the preview) focuses the dialog itself: that stays in.
        const away = (event: Event) => { if (open?.dialog === dialog && !panel.contains(event.target as Node) && !(event.type === 'focusin' && event.target === dialog)) { showEditor(false); if (event.type === 'pointerdown') returnFocus() } }
        doc.addEventListener('pointerdown', away, true); doc.addEventListener('focusin', away, true)
        const unlisten = () => { doc.removeEventListener('pointerdown', away, true); doc.removeEventListener('focusin', away, true) }
        open = { dialog, release, still }
        syncMaximize(false); syncMode()
        if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '')
        const motion = markdownMotion(dialog)
        animateMarkdownMotion(dialog, [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: motion.duration('base'), fill: 'none' }, motion)
        animateMarkdownMotion(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: motion.duration('base'), fill: 'none', pseudoElement: '::backdrop' }, motion)
        handles?.refresh(); showPeers()
        ;(monaco ?? textarea).focus()
        return
      }
      const leaving = open
      open = undefined
      if (!leaving) return
      // The drawing comes back once the dialog has left; until then the still copy holds its place on the page.
      const finish = () => {
        if (closing !== finish) return
        closing = reopen = undefined
        leaving.release(); leaving.dialog.close?.(); leaving.dialog.remove()
        drawing.host.toggleAttribute('data-zoomed', false); previewZoom.release()
        if (leaving.still.parentNode === figure) figure.replaceChild(visual, leaving.still); else figure.prepend(visual)
        figure.insertBefore(message, foot); panel.hidden = true; figure.append(panel)
        handles?.refresh()
        const after = afterClose; afterClose = undefined; after?.()
      }
      closing = finish
      if (instant || typeof leaving.dialog.animate !== 'function') { finish(); return }
      // The leaving dialog takes no more keys: typed on during its fade they went into its source, unseen.
      leaving.dialog.inert = true
      const motion = markdownMotion(leaving.dialog), duration = motion.duration('target')
      const fading = [
        animateMarkdownMotion(leaving.dialog, [{ opacity: 0 }], { duration, fill: 'forwards', pseudoElement: '::backdrop' }, motion),
        animateMarkdownMotion(leaving.dialog, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.98)' }], { duration, fill: 'forwards' }, motion),
      ]
      void fading[1]!.finished.then(finish, finish)
      // Played back, the leaving ends where the dialog is open (a reversed `forwards` fill holds nothing), and its end finishes nothing.
      reopen = () => {
        closing = reopen = afterClose = undefined; open = leaving; leaving.dialog.inert = false
        for (const animation of fading) (animation as Partial<Animation>).reverse?.()
      }
    }
    editors.set(figure, nextAnchor => { if (editable()) { anchor = nextAnchor; showEditor(!opened) } })
    // The source editor downloads when the reader shows that they may open it, never with the page.
    const prefetch = () => { if (editable() && wantsMonaco()) prefetchSourceEditor() }
    foot.addEventListener('pointerenter', prefetch); foot.addEventListener('focusin', prefetch)
    // Back on the block once the dialog has left (while it is modal the page takes no focus, and its closing gave the keyboard back to the
    // page with the block selected, where the next key replaced or deleted the diagram): on the button that opened it, else the block's own
    // „Otevřít diagram“. Enter opens it again; a typed key changes nothing. The block itself (a click or Enter opened it) is no target.
    const returnFocus = () => {
      const back = () => {
        if (stopped) return
        if (anchor?.localName === 'button') anchor.focus({ preventScroll: true })
        if (doc.activeElement !== anchor) foot.querySelector<HTMLElement>('.md-read-action')?.focus({ preventScroll: true })
        // A button inside the editor leaves the editor's selection (the selected block) where the browser types: without it a key types nowhere.
        const view = context.editor?.view, button = doc.activeElement as HTMLElement | null
        if (view && button && view.dom.contains(button)) {
          doc.getSelection()?.removeAllRanges()
          // Esc there goes back to the text: a selected block gives the caret back, as the second Esc after an edit does (P3), where the
          // editor's Esc from a button inside a block would only select the block it already is; opened from its corner, the caret is
          // where it was.
          const leave = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || view.isDestroyed) return
            event.preventDefault(); event.stopPropagation()
            const selected = 'node' in view.state.selection && view.state.selection.from === context.getPos?.()
            view.focus()
            if (selected) view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
          }
          button.addEventListener('keydown', leave)
          button.addEventListener('blur', () => button.removeEventListener('keydown', leave), { once: true })
        }
        // A diagram alone in its editor (a board item) is edited in the dialog only: closing it ends that editing as Esc would, so the
        // item is at rest again and the board takes the pointer (it could not be dragged until a second Esc). Once the dialog has left:
        // while its overlay is registered the board leaves an Esc to it.
        const single = context.editor?.view.dom
        if (single?.isConnected && single.closest('[data-md-single-block]')) single.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      }
      if (closing) afterClose = back; else back()
    }
    close.onclick = () => { showEditor(false); returnFocus() }
    const syncContent = () => {
      // The name read: its inline Markdown drawn under the drawing and as the dialog's title, its plain text for a label.
      renderInlineMarkdown(caption, context.data.caption, context.editor); caption.hidden = !context.data.caption
      // A long name truncates in the bar and shows whole as its tooltip.
      if (context.data.caption) renderInlineMarkdown(title, context.data.caption, context.editor); else title.textContent = diagramsStrings.title
      title.title = nameHost.title = plainInlineMarkdown(context.data.caption); nameDialog()
      drawing.host.setAttribute('aria-label', plainInlineMarkdown(context.data.caption) || diagramsStrings.title)
      const chart = readFlowchart(context.data.source), direction = chart?.direction === 'TB' ? 'TD' : chart?.direction ?? 'TD'
      directionChoice.group.hidden = !chart; directionChoice.sync(direction)
      // Flowcharts, state diagrams, class diagrams and sequence diagrams have handles; the other kinds only jump to the line. Closed, the panel reads the same to
      // a reader and a writer (editability contract, rule 3): opening words it for the mode (syncMode).
      if (opened) hint.textContent = restHint()
      // Mermaid lays these kinds out with its shared renderer (ELK applies); lines are a flowchart's setting.
      const kind = context.data.source.split('\n').find(line => line.trim() && !/^\s*%%/.test(line))?.trim().split(/\s/)[0] ?? ''
      layoutChoice.group.hidden = !/^(?:flowchart|graph|stateDiagram(?:-v2)?|classDiagram(?:-v2)?|erDiagram|requirementDiagram)$/.test(kind)
      curveChoice.group.hidden = !chart
      layoutChoice.sync(context.data.layout); curveChoice.sync(context.data.curve)
    }
    drawing.host.setAttribute('role', 'img'); drawing.host.dataset.mdShadowControls = ''
    // A draft kept when writing stopped (text the node does not accept) comes back into the fields once the page is writable again.
    const kept = context.editor?.isEditable ? takeMarkdownDraft<MarkdownDiagramData>(context.editor, 'diagram', context.data) : undefined
    textarea.value = kept?.source ?? context.data.source; captionInput.value = kept?.caption ?? context.data.caption; syncContent()
    /** The new drawing fades in over the old one; in the open editor the height between them eases too (nothing flashes). */
    /** `source` is the one the drawing was made from: the handles read its parts from it, not from a source typed on since. */
    const show = (next: SVGSVGElement, source: string) => {
      next.setAttribute('part', 'drawing')
      const motion = markdownMotion(visual), duration = motion.duration('base')
      // Not on the page: there an eased height reflowed the whole document every frame (a colleague's edit, a theme change), and
      // measuring it laid the page out for every diagram drawn.
      const from = hasVisual && opened ? drawing.stage.getBoundingClientRect().height : 0
      for (const leaving of drawing.stage.querySelectorAll<SVGSVGElement>(':scope > svg:not([data-leaving])')) {
        // In the dialog it keeps the size its zoom gave it while it fades (the zoom's width is for the drawing shown, not a leaving one).
        if (opened) Object.assign(leaving.style, { width: `${leaving.getBoundingClientRect().width}px`, maxWidth: 'none' })
        leaving.setAttribute('data-leaving', '')
        void animateMarkdownMotion(leaving, [{ opacity: 1 }, { opacity: 0 }], { duration }, motion).finished.then(() => leaving.remove(), () => leaving.remove())
      }
      if (drawing.host.parentElement !== visual) visual.replaceChildren(drawing.host)
      drawing.stage.append(next)
      // Fitted before its height and its handles are measured below.
      previewZoom.refit()
      animateMarkdownMotion(next, [{ opacity: 0 }, { opacity: 1 }], { duration, fill: 'none' }, motion)
      if (from) {
        const to = drawing.stage.getBoundingClientRect().height
        if (Math.abs(to - from) >= 1) animateMarkdownMotion(drawing.stage, [{ height: `${from}px` }, { height: `${to}px` }], { duration, fill: 'none' }, motion)
      }
      hasVisual = true
      handles?.refresh(source)
      // The page behind the dialog follows the edit: its still copy is the new drawing, so closing changes no height (no jump).
      if (open && open.still.parentNode === figure) { const still = stillCopy(); figure.replaceChild(still, open.still); open.still = still }
    }
    // A typing pause redraws after at least 200 ms, longer for a diagram whose last drawing took long (1.5 times that, at most 1.5 s):
    // a large diagram otherwise froze the keyboard after every word for as long as its drawing took.
    let drawingCost = 0
    const paint = (delay = Math.min(1500, Math.max(200, drawingCost * 1.5))) => {
      if (timer !== undefined) { view?.clearTimeout(timer); finishTimer?.(false); finishTimer = undefined }
      const current = ++generation, data = context.data
      const run = async (): Promise<boolean> => {
        if (stopped || signal.aborted || current !== generation) return false
        if (!data.source.trim()) { visual.replaceChildren(); drawing.stage.replaceChildren(); hasVisual = false; mark(undefined); say(diagramsStrings.emptySource); return false }
        const found = unsafeProblem(data.source)
        if (found) { sayProblem(found); return false }
        try {
          const render = async () => {
            // Mermaid held the main thread while it laid a drawing out (seconds for a large one), and a browser without the render
            // frame still does: a drawing due while a line is dragged (in any diagram of the page) waits for the release, and one the
            // source has moved on from meanwhile is not made at all.
            await Promise.all([...handlesOnPage].map(item => item.idle()))
            if (stopped || signal.aborted || current !== generation) return false
            const started = performance.now()
            normalizeDiagram(data)
            const themeVariables = diagramTheme(container); themeSignature = JSON.stringify(themeVariables)
            // ELK lays a large flowchart out on the reader's main thread for seconds: past its limit the classic layout draws it.
            const edges = data.layout === 'elk' ? edgeCount(data.source) : 0
            const elkTooLarge = edges > ELK_EDGE_LIMIT
            // A Gantt chart is as wide as what it is drawn in, the scratch element of no width (300 px): it gets the width it is shown at
            // (the drawing's, or before the first one the block's without its padding).
            const contentWidth = () => { const style = view?.getComputedStyle(visual); return visual.clientWidth - (parseFloat(style?.paddingLeft ?? '') || 0) - (parseFloat(style?.paddingRight ?? '') || 0) }
            const gantt = data.source.split('\n').find(line => line.trim() && !/^\s*%%/.test(line))?.trim().split(/\s/)[0] === 'gantt'
            const shownWidth = gantt ? (hasVisual ? drawing.stage.clientWidth : contentWidth()) || undefined : undefined
            // layout/look: Mermaid 12 defaults to ELK and the "neo" look; stored diagrams keep the drawing they had.
            const config: MermaidConfig = { startOnLoad: false, securityLevel: 'strict', maxTextSize: DIAGRAM_SOURCE_LIMIT, maxEdges: DIAGRAM_EDGE_LIMIT,
              layout: elkTooLarge ? 'dagre' : data.layout ?? 'dagre', look: 'classic', theme: 'base', themeVariables, themeCSS: themeCss(themeVariables.edgeLabelBackground), suppressErrorRendering: true, htmlLabels: false,
              flowchart: { htmlLabels: false, curve: data.curve ?? 'basis', padding: 16, nodeSpacing: 38, rankSpacing: 48 },
              sequence: { actorMargin: 48, boxMargin: 12, messageMargin: 34 },
              gantt: { useWidth: shownWidth },
              secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'htmlLabels', 'flowchart', 'theme', 'themeVariables', 'themeCSS'],
            }
            const drawable = withoutFetches(data.source)
            let id: string
            do { id = `md-diagram-${++nextDiagram}` } while (doc.getElementById(id))
            const result = await drawInFrame(doc, { id, source: drawable, config }, themeVariables.fontFamily)
              ?? await drawInPage(doc, id, drawable, config, renderLifetime.signal)
            if (stopped || signal.aborted || current !== generation) return false
            // The parser's error, at its line in Czech, instead of a raw render failure; the last good drawing stays.
            if ('parseError' in result) {
              // Whether a caption the copy carried belongs to the first diagram is asked of Mermaid in the page; only after a failure.
              const two = await twoDiagramsProblem(data.source, text => loadMermaid().then(mermaid => mermaid.parse(text)).then(() => true, () => false))
              if (!stopped && !signal.aborted && current === generation) sayProblem(two ?? describeParseError(result.parseError, data.source))
              return false
            }
            const drawn = diagramDrawing(result.svg, doc)
            if (!drawn) throw new Error(diagramsStrings.invalidSource)
            drawingCost = performance.now() - started
            show(drawn, data.source); mark(undefined)
            if (elkTooLarge) say(diagramsStrings.elkTooLarge(edges, ELK_EDGE_LIMIT)); else if (keepNote) keepNote = false; else say('')
            return true
          }
          // In view: the block (or the dialog's preview it was moved to) meets the window.
          const seen = () => { const box = visual.getBoundingClientRect(); return box.bottom > 0 && box.right > 0 && box.top < (view?.innerHeight ?? 0) && box.left < (view?.innerWidth ?? 0) }
          return await inTurn(render, seen)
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
    /** The field holds text the document refused (an unsafe or oversized source): it is not in the document yet. */
    const diverged = () => textarea.value !== context.data.source
    /**
     * The document's undo, kept to this diagram: typing the document refused goes first (back to what the drawing shows), and a step
     * that changes nothing here (a page edit behind the dialog, or one a colleague's later change to this diagram made unreachable)
     * is put back and said instead of undone out of sight.
     */
    const step = (direction: 'undo' | 'redo') => {
      const editor = context.editor
      if (!editable() || !editor) return
      if (direction === 'undo' && diverged()) { textarea.value = context.data.source; monaco?.syncValue(context.data.source); mark(undefined); say(''); return }
      const before = context.data, page = editor.state.doc
      editor.commands[direction]()
      if (editor.state.doc !== page && context.data === before) { editor.commands[direction === 'undo' ? 'redo' : 'undo'](); say(diagramsStrings.nothingToUndo) }
    }
    const undo = () => step('undo')
    const redo = () => step('redo')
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
        language: 'mermaid', value: textarea.value, ariaLabel: `${diagramsStrings.sourceLabel}. ${diagramsStrings.sourceKeys}`, modelScope: 'diagram', labels: markdownStrings.source,
        readonly: !editable(),
        onChange: value => { textarea.value = value; save() },
        onCaret: shareCaret,
        onEscape: () => { showEditor(false); returnFocus() },
        history: { undo, redo },
        transformPaste: pasted,
        setup: async api => (await import('./monacoSetup')).setupMermaidSource(api),
      }).then(editor => {
        mounting = false
        if (stopped) { editor.destroy(); return }
        monaco = editor
        if (editor.getValue() !== textarea.value) editor.syncValue(textarea.value)
        unwatchPeers = carets()?.watch(showPeers); showPeers()
        mark(problem)
        // The textarea was the field while Monaco loaded: Monaco takes its keyboard at once and fades in over it (laid over it, style.css),
        // which goes only then, as the page source's skeleton does: the source never blanks.
        const typing = doc.activeElement === textarea
        code.hidden = false; editor.layout()
        if (typing) editor.focus()
        const motion = markdownMotion(code), covered = () => { sourceLabel.hidden = true }
        void animateMarkdownMotion(code, [{ opacity: 0 }, { opacity: 1 }], { duration: motion.duration('base'), fill: 'none' }, motion).finished.then(covered, covered)
      }, () => {
        // Monaco did not load (offline, a blocked chunk): the textarea stays the field.
        mounting = false
      })
    }
    code.addEventListener('focusin', () => context.closeHistory?.()); code.addEventListener('focusout', () => context.closeHistory?.())
    // A click in the drawing while the source is open finds its line (§ 4.5).
    // Without the focus (an edge the handles select keeps it, for Esc, F2 and Delete) the caret only moves to the line.
    const reveal = (line: number, focus = true) => {
      if (monaco) { monaco.revealLine(line, { focus }); return }
      const start = textarea.value.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0)
      if (!focus) { textarea.setSelectionRange(start, start); return }
      textarea.focus(); textarea.setSelectionRange(start, start + (textarea.value.split('\n')[line - 1]?.length ?? 0))
    }
    // ProseMirror would take a press in the open drawing as a click on the block and pull the focus back to the page.
    visual.addEventListener('mousedown', event => { if (opened) event.stopPropagation() })
    // Esc on a node of the open drawing closes the panel, as from the source (decision 7).
    visual.addEventListener('keydown', event => { if (event.key === 'Escape' && opened && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); showEditor(false); returnFocus() } })
    drawing.root.addEventListener('click', event => {
      if (!opened || !(event.target instanceof Element) || event.defaultPrevented) return
      const line = drawingLine(context.data.source, clickedNames(event.target))
      // A part the handles select (a node, an edge, a participant, a message) keeps the keyboard.
      if (line) reveal(line, !handles?.takes(event.target))
    })
    handles = attachDiagramHandles({
      root: drawing.root, stage: drawing.stage, doc,
      // A gesture rewrites the document's source: not while the field holds text the document refused, which it would replace.
      active: () => opened && editable() && !diverged(),
      source: () => context.data.source,
      write: setSource,
      // What is seen of the drawing: in the dialog the preview as it is scrolled (a large drawing scrolls in it), on the page the block.
      room: () => (opened ? previewPane : visual).getBoundingClientRect(),
      // The zoom control stands over the drawing in the preview's corner: no bar over it.
      reserved: () => { if (!opened || previewZoom.controls.hidden) return []; const box = previewZoom.controls.getBoundingClientRect(); return [new DOMRect(box.left - 8, box.top - 8, box.width + 16, box.height + 16)] },
      // A drag says what it will do on the hint line under the drawing, never over the drawing's own labels.
      // A drag says the same sentence on most moves: a line written again laid the whole page out on every move, so only a change is written
      // (also back over the rest hint another update wrote meanwhile).
      status: text => {
        const said = text ?? restHint()
        if (hint.textContent !== said) hint.textContent = said
        hint.toggleAttribute('data-live', !!text)
        if (announce.textContent !== (text ?? '')) announce.textContent = text ?? ''
      },
    })
    handlesOnPage.add(handles)
    textarea.oninput = save; onName = save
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
    textarea.onfocus = () => context.closeHistory?.()
    textarea.onblur = () => context.closeHistory?.()
    nameHost.addEventListener('focusin', () => context.closeHistory?.()); nameHost.addEventListener('focusout', () => context.closeHistory?.())
    const keyboard = (event: KeyboardEvent) => {
      if (composition.active() || isMarkdownComposition(event, context.editor)) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); showEditor(false); returnFocus(); return }
      if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault(); event.stopPropagation()
        if (event.shiftKey || event.key.toLowerCase() === 'y') redo(); else undo()
      }
    }
    textarea.onkeydown = keyboard
    // Enter in the name goes on into the source, as a page title's goes on into its text (the inline field's own Enter). Esc, Ctrl+Z and
    // Ctrl+Y are the dialog's (its undo is the diagram's, not the name's): taken before the name's editor sees them.
    // Once the name's editor has finished with its key (it keeps the focus while it handles it).
    onNameEnter = () => { if (!composition.active()) setTimeout(() => { if (!signal.aborted) (monaco ?? textarea).focus() }) }
    nameHost.addEventListener('keydown', keyboard, true)
    // Ctrl+Z on a node of the preview undoes the gesture made there (the rename field keeps its own text undo).
    drawing.root.addEventListener('keydown', keyEvent => {
      const event = keyEvent as KeyboardEvent
      if (opened && (event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase()) && !(event.target as Element).closest?.('input')) {
        event.preventDefault(); event.stopPropagation()
        if (event.shiftKey || event.key.toLowerCase() === 'y') redo(); else undo()
      }
    })
    const beforeInput = (event: InputEvent) => {
      if (event.isComposing || composition.active()) return
      if (!editable() || !['historyUndo', 'historyRedo'].includes(event.inputType)) return
      event.preventDefault(); event.stopPropagation()
      if (event.inputType === 'historyRedo') redo(); else undo()
    }
    textarea.addEventListener('beforeinput', beforeInput); nameHost.addEventListener('beforeinput', beforeInput, true)
    // A theme change can come in a burst (a class and tokens set one by one): the theme is read once it has settled.
    let themeCheck: number | undefined
    const themeObserver = view?.MutationObserver ? new view.MutationObserver(records => {
      if (stopped || signal.aborted || !records.some(themeMutation)) return
      if (themeCheck !== undefined) view.clearTimeout(themeCheck)
      themeCheck = view.setTimeout(() => {
        themeCheck = undefined
        // Nothing drawn yet: the drawing under way reads the theme itself (an ancestor's class changing meanwhile must not restart it).
        if (stopped || signal.aborted || !themeSignature) return
        const next = JSON.stringify(diagramTheme(container))
        // The open dialog takes the new theme with its drawing (a drawing in the new theme on the old one's ground could not be read).
        if (open) copyMarkdownOverlayTheme(context.rootContainer ?? container, open.dialog)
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
      if (handles) handlesOnPage.delete(handles)
      handles?.destroy(); previewZoom.destroy(); unwatchPeers?.(); if (monaco) shareCaret(undefined); monaco?.destroy(); monaco = undefined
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
        // A collaborator's change or the document's undo: the field follows without moving the cursor. Typing the document refused (it
        // was never saved) stays, and the editor says the diagram changed meanwhile; Ctrl+Z puts the current version in the field.
        if (sourceChanged && textarea.value !== next.data.source) {
          // Typing the document refused: the colleague's change goes into the field beside it, or the next save would write the field
          // over it. Only a change of the same place leaves the field as it is, and the editor says so.
          const field = textarea.value === context.data.source ? next.data.source : mergeTexts(context.data.source, textarea.value, next.data.source)
          if (field === undefined) say(diagramsStrings.changedMeanwhile)
          else {
            // The plain field (touch, before Monaco loads) keeps its caret where the text around it went.
            const moved = textEdits(textarea.value, field), [start, end] = [textarea.selectionStart, textarea.selectionEnd]
            textarea.value = field; monaco?.syncValue(field)
            if (textarea.ownerDocument.activeElement === textarea) textarea.setSelectionRange(mapTextPosition(start, moved), mapTextPosition(end, moved))
          }
        }
        if (context.data.caption !== next.data.caption && captionInput.value !== next.data.caption) captionInput.value = next.data.caption
        context = next; syncContent(); showPeers()
        monaco?.setReadonly(!editable())
        // Writing taken away closes the dialog opened to edit at once (J1.2); one opened to read stays, and turns to editing when it may.
        if (opened && writing && !editable()) showEditor(false, true); else if (opened) syncMode()
        if (drawingChanged) paint()
      },
      // The diagram stays drawn (contract J1.2). Writing stopped: the panel closes, and text the node does not hold stays in the fields,
      // kept and announced as when the render is replaced; writing again drops the kept copy.
      editable(on) {
        if (stopped || signal.aborted || !context.editor) return
        monaco?.setReadonly(!on)
        if (on) { takeMarkdownDraft(context.editor, 'diagram', context.data); if (opened) syncMode(); return }
        if (writing) showEditor(false, true); else if (opened) syncMode()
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
