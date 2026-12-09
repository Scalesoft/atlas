// The handles of a diagram's drawing while its source is open: the common ground (overlay.ts), a flowchart's (handles.ts) and a
// sequence diagram's (sequenceHandles.ts) own, and in any other kind of diagram a double click on a text that edits it when the
// source has it once as a label (textEdits.ts).
import { attachFlowchartHandles } from './handles'
import { createOverlay, type DiagramHandleHost } from './overlay'
import { diagramsStrings } from './runtimeStrings'
import { attachSequenceHandles } from './sequenceHandles'
import { editableText, replaceText } from './textEdits'

export type { DiagramHandleHost } from './overlay'

export function attachDiagramHandles(host: DiagramHandleHost): { refresh(drawnFrom?: string): void; takes(element: Element): boolean; destroy(): void } {
  const overlay = createOverlay(host)
  const kinds = [attachFlowchartHandles(overlay), attachSequenceHandles(overlay)]
  overlay.kinds.push(...kinds)
  // Another kind of diagram (a state's label, a task, a slice): the kinds with handles take a double click themselves (overlay.ts),
  // and a text of theirs that is no part of them (a flowchart's subgraph title) is edited in the source, whose syntax it follows.
  host.root.addEventListener('dblclick', event => {
    const target = event.target as Element
    if (event.defaultPrevented || !host.active() || target.closest?.('.handles') || kinds.some(kind => kind.active())) return
    const text = target.closest?.('text, foreignObject'), was = text?.textContent?.replace(/\s+/g, ' ').trim()
    if (!text || !was) return
    event.preventDefault(); event.stopPropagation()
    if (!editableText(host.source(), was)) { overlay.note(diagramsStrings.textInSource); return }
    // Written into the source as it is then (a colleague's change meanwhile stays), its label once more, or not at all.
    overlay.rename(() => text.getBoundingClientRect(), was, value => replaceText(host.source(), was, value), '')
  })
  return {
    /** After a new drawing (`drawnFrom`: the source it was made from) or when the panel opens or closes. */
    refresh: (drawnFrom?: string) => overlay.refresh(drawnFrom),
    /** The handles select what a press there lands on: a click on it moves the source's caret to its line, the keyboard stays. */
    takes: (element: Element) => kinds.some(kind => kind.active() && !!kind.targetOf(element)),
    destroy: () => { for (const kind of kinds) kind.destroy?.(); overlay.destroy() },
  }
}
