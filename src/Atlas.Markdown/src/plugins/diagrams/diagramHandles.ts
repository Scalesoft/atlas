// The handles of a diagram's drawing while its source is open: the common ground (overlay.ts), that of the diagrams drawn as nodes and
// lines (graphHandles.ts: a flowchart, a state diagram, a class diagram, an ER diagram, a mindmap) and a sequence diagram's (sequenceHandles.ts) own, and in any
// other kind of diagram a double click on a text that edits it when the source has it once as a label (textEdits.ts).
import { classAdapter } from './classHandles'
import { erAdapter } from './erHandles'
import { mindmapAdapter } from './mindmapHandles'
import { attachGraphHandles } from './graphHandles'
import { flowchartAdapter } from './handles'
import { createOverlay, type DiagramHandleHost } from './overlay'
import { diagramsStrings } from './runtimeStrings'
import { attachSequenceHandles } from './sequenceHandles'
import { stateAdapter } from './stateHandles'
import { editableText, replaceText } from './textEdits'

export type { DiagramHandleHost } from './overlay'

export function attachDiagramHandles(host: DiagramHandleHost): { refresh(drawnFrom?: string): void; takes(element: Element): boolean; idle(): Promise<void>; destroy(): void } {
  const overlay = createOverlay(host)
  const kinds = [attachGraphHandles(overlay, [flowchartAdapter, stateAdapter, classAdapter, erAdapter, mindmapAdapter]), attachSequenceHandles(overlay)]
  overlay.kinds.push(...kinds)
  // Another kind of diagram (a task, a slice): the kinds with handles take a double click on one of their parts themselves (overlay.ts); a text
  // of theirs that is no part of them is edited in the source by a flowchart and a sequence diagram (`leavesTexts`), and in place, as here, by
  // a state and a class diagram (a note, a cardinality).
  host.root.addEventListener('dblclick', event => {
    const target = event.target as Element
    if (event.defaultPrevented || !host.active() || target.closest?.('.handles') || kinds.some(kind => kind.active() && (kind.leavesTexts?.() || kind.targetOf(target)))) return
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
    /** Settles once no line is being dragged in the drawing. */
    idle: () => overlay.gesture.released(),
    destroy: () => overlay.destroy(),
  }
}
