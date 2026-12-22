import { addMarkdownReadActions, copyMarkdownText, createMarkdownModuleLoader, markdownStrings, openMarkdownContextPopover, zoomMarkdownBlock, retainMarkdownDraft, takeMarkdownDraft, createInlineMarkdownField, plainInlineMarkdown, renderInlineMarkdown, type MarkdownModuleRuntime, type MarkdownTableField, type loadMarkdownTableField } from '../../core'
import { chartsStrings } from './runtimeStrings'
import { chartCellError, normalizeChart, type ChartData } from './data'
import { readChart, showChartSource } from './source'
import { chartKindLabels, createChartKindIcon, openChartTypePicker } from './typePicker'
import type { createChartRenderer } from './chartRenderer'
import styles from './style.css?inline'

const loadRenderer = createMarkdownModuleLoader(() => import('./chartRenderer'))
let revealCount = 0

/** What the block's own edit (its toolbar button, Enter on it) does in the chart drawn in the element. */
const openings = new WeakMap<Element, (anchor: HTMLElement) => void>()
/** The table the data are edited in: loaded beside this module (index.ts), so they unfold in the task of the gesture that asks for them. */
type CreateTableField = Awaited<ReturnType<typeof loadMarkdownTableField>>['createMarkdownTableField']

export const createChartRuntime = (createTableField: CreateTableField): MarkdownModuleRuntime<ChartData> => ({
  // The plot is read (tooltips, a reader's zoom): a click selects the chart, Enter or the toolbar's button goes into its data.
  editOnClick: false,
  render(initial) {
    let context = initial
    const { container, signal, toolbar } = context
    const doc = container.ownerDocument
    const style = doc.createElement('style'); style.textContent = styles; container.append(style)
    const title = doc.createElement('h3'); title.className = 'md-chart-title'
    const visual = doc.createElement('div'); visual.className = 'md-chart-visual'; visual.setAttribute('role', 'img')
    const status = doc.createElement('p'); status.setAttribute('role', 'status'); status.className = 'md-chart-status'
    // The data disclosure unfolds in height and opacity (reversible midway, as the contact's QR code does): a button and its region, not a
    // <details>, whose content appears and goes at once. The closed region is inert, so its table is neither read nor focused. A chart linked to a
    // table of the page has no copy of its data here: a button leads to the table.
    const details = doc.createElement('div'), button = (text: string, className: string) => { const element = doc.createElement('button'); element.type = 'button'; element.className = className; element.textContent = text; return element }
    const summary = button(chartsStrings.dataCaption, 'md-chart-data-toggle'), sourceButton = button(chartsStrings.showSourceButton, 'md-chart-data-link'), detach = button(chartsStrings.detachButton, 'md-chart-data-link')
    const reveal = doc.createElement('div'); reveal.className = 'md-chart-data-reveal'; reveal.id = `md-chart-data-${++revealCount}`; summary.setAttribute('aria-controls', reveal.id)
    const inner = doc.createElement('div'); inner.className = 'md-chart-data-inner'; reveal.append(inner)
    const setDataOpen = (open: boolean) => {
      if (open) showData()
      summary.setAttribute('aria-expanded', String(open)); reveal.dataset.open = String(open); reveal.inert = !open
      showWaiting()
    }
    summary.onclick = () => setDataOpen(summary.getAttribute('aria-expanded') !== 'true')
    const error = doc.createElement('p'); error.setAttribute('role', 'alert'); error.className = 'md-chart-data-error'
    const waiting = doc.createElement('span'); waiting.setAttribute('role', 'status'); waiting.className = 'md-chart-data-draft'
    details.append(summary, sourceButton, detach, waiting, reveal)
    const head = doc.createElement('div'); head.className = 'md-chart-head'; head.append(title)
    // The data disclosure and the read actions share a line: the actions stay outside the unfolding region.
    const foot = doc.createElement('div'); foot.className = 'md-chart-foot'; foot.append(details)
    container.append(head, visual, status, foot)
    // What a reader may do with the chart too (J1.3): enlarge it and take its data, in the line of its data disclosure.
    const zoom = (opener: HTMLElement) => zoomMarkdownBlock({ opener, editor: context.editor, signal, label: plainInlineMarkdown(context.data.title) || chartsStrings.dataCaption,
        render(body) {
          const host = doc.createElement('div'); host.className = 'md-chart-visual'; host.setAttribute('role', 'img'); host.setAttribute('aria-label', visual.getAttribute('aria-label') ?? ''); body.append(host)
          let big: ReturnType<typeof createChartRenderer> | undefined
          void loadRenderer().then(runtime => { if (host.isConnected) big = runtime.createChartRenderer(host, context.data) }).catch(() => {})
          return () => big?.destroy()
        } })
    visual.addEventListener('dblclick', () => zoom(visual.closest<HTMLElement>('[data-md-module]') ?? visual))
    addMarkdownReadActions(foot, signal, [
      { label: markdownStrings.modules.zoomBlock, icon: 'maximize-2', run: zoom },
      { label: markdownStrings.modules.copyWhat(chartsStrings.dataCaption.toLowerCase()), icon: 'copy', run: button => copyMarkdownText(button, context.data.grid.map(row => row.join('\t')).join('\n')) },
    ])
    let stopped = false, loading = false, failed = false
    let renderer: ReturnType<typeof createChartRenderer> | undefined
    let preparation: Promise<boolean> = Promise.resolve(false)
    let closeType: (() => void) | undefined
    let typeButton: HTMLButtonElement | undefined, editing = false
    const canEdit = () => !!(context.editor && context.update && context.editor.isEditable && !signal.aborted)
    const openType = (anchor: HTMLElement) => {
      closeType?.()
      closeType = openChartTypePicker({ editor: context.editor!, anchor, signal, data: context.data, update: context.update! })
    }
    // The data are the page's table (core/tableField.ts), made when they first unfold and written into the chart as they are typed.
    let field: MarkdownTableField | undefined, shown = context.data
    // A value not written yet stays with the data it was typed over: for the next edit, and for the chart moved elsewhere on the page.
    const keepDrafts = () => { if (field?.drafts) retainMarkdownDraft(context.editor!, 'chart', chartsStrings.dataCaption, shown, field.drafts, true) }
    /** Names it while its table is not seen. */
    const showWaiting = () => {
      const drafts = inPanel || reveal.dataset.open === 'true' ? null : field?.drafts, grid = field?.grid
      waiting.textContent = drafts ? chartsStrings.draftWaiting(drafts.flatMap((row, r) => row.filter((text, c) => text !== grid![r]![c])).join(', ')) : ''
      waiting.title = waiting.textContent
    }
    /** Why the chart's rows are not shown (two people added the last allowed row at once): the data are then two empty rows, and nothing is written. */
    const refused = (): string => {
      const at = context.data.grid.some(row => row.some(Boolean)) ? undefined : context.getPos?.(), node = at === undefined ? null : context.editor?.state.doc.nodeAt(at)
      try { if (node) readChart(node); return '' } catch (cause) { return (cause as Error).message }
    }
    const showData = () => {
      const { data, editor } = context, readOnly = !editing || !!data.source || !!refused()
      shown = data
      if (!field) {
        field = createTableField(inner, { editor, grid: data.grid, label: chartsStrings.dataCaption, readOnly, maxRows: 201, maxColumns: 21, maxLength: 2000, columnName: chartsStrings.newSeriesName,
          cellError: (row, column, text) => chartCellError(row, column, text, context.data.kind),
          onInput(joins) {
            error.textContent = ''
            if (!joins) context.closeHistory?.()
            try { context.update!({ ...context.data, grid: field!.grid }, { history: 'typing' }) } catch (cause) { error.textContent = (cause as Error).message }
          },
          onEscape() { const at = context.getPos?.(); if (at !== undefined && canEdit()) { editor!.commands.setNodeSelection(at); editor!.view.focus() } },
          onClipped: () => { error.textContent = chartsStrings.pasteClipped } })
        inner.append(error)
        // A click into the table selects the chart as one elsewhere on it does, and leaves the caret where it went (contextToolbar.ts).
        field.element.addEventListener('click', event => event.preventDefault())
      } else {
        const lost = field.follow(data.grid)
        showWaiting()
        if (lost.length) error.textContent = chartsStrings.draftCellRemoved(lost.join(', '))
        if (field.readOnly === readOnly) return
        field.readOnly = readOnly
      }
      if (!readOnly) { const drafts = takeMarkdownDraft<string[][]>(editor!, 'chart', data); if (drafts) field.drafts = drafts }
    }
    const goToSource = () => showChartSource(context.data.source!, context.rootContainer ?? container, canEdit() ? context.editor : undefined)
    // An item of a board is a box of a fixed size drawn at the board's zoom: there the same table opens in a panel beside it, at its own size.
    let inPanel = false
    const openPanel = (anchor: HTMLElement) => {
      showData()
      if (inPanel) return
      const win = doc.defaultView!, room = Math.min(360, win.innerHeight / 2)
      openMarkdownContextPopover({ editor: context.editor!, anchor, title: chartsStrings.dataCaption, signal, className: 'md-chart-data-panel', trackSelection: false, below: true,
        // Under the chart; over its lower part when the window has no room there.
        positionAnchor: { getBoundingClientRect() {
          const box = anchor.getBoundingClientRect(), top = Math.min(box.top, win.innerHeight - room)
          return new win.DOMRect(box.left, top, box.width, Math.max(0, Math.min(box.bottom, win.innerHeight - room) - top))
        } },
        render(body) {
          inPanel = true; body.append(detach, inner)
          return () => { inPanel = false; details.insertBefore(detach, waiting); reveal.append(inner); showWaiting() }
        } })
    }
    const openData = (anchor: HTMLElement) => {
      if (context.data.sourceStatus === 'linked') { goToSource(); return }
      if (canEdit() && container.closest('[data-md-single-block]')) { openPanel(anchor); if (!field!.readOnly) field!.focus(); return }
      setDataOpen(true)
      if (field!.readOnly) summary.focus(); else field!.focus()
    }
    openings.set(container, openData)
    // Its height is there once it has unfolded.
    reveal.addEventListener('transitionend', event => { if (event.target === reveal && reveal.contains(doc.activeElement)) details.scrollIntoView?.({ block: 'nearest' }) })
    sourceButton.onclick = goToSource
    detach.onclick = () => { if (!canEdit()) return; context.update!({ ...context.data, source: null, sourceStatus: null }); openData(container) }
    let endTitle: (() => void) | undefined
    // The edit affordances follow editability in place (contract J1.2): a flip rebuilds neither the chart nor its renderer.
    const setEditable = (on: boolean) => {
      if (!context.editor || !context.update || on === editing) return
      editing = on
      container.toggleAttribute('data-editable', on)
      if (!on) {
        endTitle?.(); closeType?.(); keepDrafts(); if (field) field.drafts = null
        typeButton?.remove(); typeButton = undefined
        for (const name of ['tabindex', 'title', 'aria-label']) title.removeAttribute(name)
        title.onclick = title.onkeydown = null
        return
      }
      // The type is changed in the block's toolbar, the one way; the title and the data edit where they are shown.
      if (toolbar) typeButton = toolbar.addButton({ label: chartsStrings.typeLabel, onClick: openType })
      title.tabIndex = 0; title.title = chartsStrings.titleEditLabel; title.setAttribute('aria-label', chartsStrings.titleEditLabel)
      const editTitle = () => {
        if (!canEdit() || title.querySelector('.md-inline-field')) return
        // The title is one line of inline Markdown, written with the page editor's inline field (bold, italic, strike, code, link).
        title.replaceChildren()
        const input = createInlineMarkdownField(title, { value: takeMarkdownDraft<string>(context.editor!, 'chart-title', context.data) ?? context.data.title,
          label: chartsStrings.titleFieldLabel, maxLength: 300, onContinue: event => { if (event.key === 'Enter') finish(true) } })
        input.element.classList.add('md-chart-title-input')
        let done = false
        // The right went with the field open: the render is replaced, so the text is kept for the next edit and announced.
        signal.addEventListener('abort', () => { if (!done && input.value !== context.data.title) retainMarkdownDraft(context.editor!, 'chart-title', chartsStrings.titleFieldLabel, context.data, input.value) }, { once: true })
        // A blur (a click or Tab elsewhere) leaves the keyboard where the person went; Enter and Esc keep it on the title.
        const finish = (save: boolean, refocus = true) => {
          if (done) return
          done = true
          const value = input.value
          input.destroy()
          renderInlineMarkdown(title, context.data.title, context.editor)
          if (save && value !== context.data.title && canEdit()) { try { context.update!({ ...context.data, title: value }) } catch { /* invalid title: keep the old one */ } }
          if (refocus && (doc.activeElement === doc.body || !doc.activeElement)) title.focus()
        }
        // Its keys are its own; Esc throws the change away (Enter saves through the field's onContinue).
        input.element.addEventListener('keydown', event => {
          event.stopPropagation()
          if (event.key === 'Escape') { event.preventDefault(); finish(false) }
        })
        // A blur that stays inside the field (its link field, its bubble) is not one.
        input.element.addEventListener('focusout', event => { if (!input.element.contains(event.relatedTarget as Node | null)) finish(true, false) })
        // Writing stopped with the field open: the text is kept for the next edit, as when the render is replaced.
        endTitle = () => { if (!done && input.value !== context.data.title) retainMarkdownDraft(context.editor!, 'chart-title', chartsStrings.titleFieldLabel, context.data, input.value); finish(false, false) }
        input.focus()
      }
      // Its formatted words (strong, code) are the title too; a click inside the open field is the field's.
      title.onclick = event => {
        const target = event.target as Element | null
        if (target && title.contains(target) && !target.closest('.md-inline-field')) { event.preventDefault(); editTitle() }
      }
      title.onkeydown = event => { if (event.target === title && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); editTitle() } }
    }
    const refreshContent = () => {
      const data = context.data
      if (!title.querySelector('.md-inline-field')) renderInlineMarkdown(title, data.title, context.editor)
      visual.setAttribute('aria-label', chartsStrings.visualAriaLabel(chartKindLabels[data.kind], plainInlineMarkdown(data.title)))
      status.textContent = failed ? chartsStrings.renderFailed
        : data.sourceStatus === 'missing' ? chartsStrings.sourceMissing
        : data.sourceStatus === 'invalid' ? chartsStrings.sourceInvalid : refused()
      if (typeButton) {
        const label = doc.createElement('span'); label.textContent = chartKindLabels[data.kind]
        typeButton.replaceChildren(createChartKindIcon(doc, data.kind), label)
      }
      const linked = data.sourceStatus === 'linked'
      summary.hidden = linked; sourceButton.hidden = !linked; detach.hidden = !data.source || !editing
      if (!linked) {
        const drafts = !field && editing && !data.source && takeMarkdownDraft<string[][]>(context.editor!, 'chart', data)
        if (drafts) { showData(); field!.drafts = drafts; if (!container.closest('[data-md-single-block]')) setDataOpen(true); showWaiting() } else if (field) showData()
      }
      else if (field) {
        // Linked again (an undo in its table): the keyboard goes back to the page.
        const focused = field.element.contains(doc.activeElement)
        keepDrafts(); setDataOpen(false); field.destroy(); field = undefined
        if (focused) context.editor!.view.focus()
      }
    }
    const retry = doc.createElement('button'); retry.type = 'button'; retry.textContent = chartsStrings.retryRender
    const render = async (): Promise<boolean> => {
      if (loading || stopped || signal.aborted) return false
      loading = true; retry.remove()
      try {
        const runtime = await loadRenderer()
        if (signal.aborted || stopped) return false
        renderer = runtime.createChartRenderer(visual, context.data)
        failed = false; refreshContent()
        return renderer.prepare ? await renderer.prepare() : true
      } catch {
        if (signal.aborted || stopped) return false
        failed = true; refreshContent(); if (!summary.hidden) setDataOpen(true); container.append(retry)
        return false
      } finally { loading = false }
    }
    retry.onclick = () => { if (!loading) preparation = render() }
    setDataOpen(false); setEditable(!!context.editor?.isEditable)
    refreshContent(); preparation = render()
    return {
      update(next) {
        if (stopped || signal.aborted) return
        const changed = JSON.stringify(context.data) !== JSON.stringify(next.data)
        if (changed) closeType?.()
        context = next
        refreshContent()
        if (changed) renderer?.update(context.data)
      },
      editable(on) { if (!stopped && !signal.aborted) { setEditable(on); refreshContent() } },
      async prepare() {
        while (!stopped && !signal.aborted) {
          const current = preparation
          const ready = await current
          if (current !== preparation) continue
          return !failed && !stopped && !signal.aborted && (renderer?.prepare ? await renderer.prepare() : ready)
        }
        return false
      },
      destroy() { if (stopped) return; stopped = true; closeType?.(); endTitle?.(); keepDrafts(); field?.destroy(); renderer?.destroy() },
    }
  },
  edit({ container }) { openings.get(container.querySelector('[data-module-runtime]')!)?.(container) },
})
