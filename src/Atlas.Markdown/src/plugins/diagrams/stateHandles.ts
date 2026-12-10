// A state diagram's part of the handles: how its source is read and edited for graphHandles.ts (state.ts reads it and holds the edits).
// A drawn transition is told from the others by Mermaid's own count (`edge<n>`: one for every transition and every note before it), so
// they are offered only when the drawing has exactly the transitions the source says; a state is told by its name in its drawn id.
import { matchDrawn, numbered, type GraphAdapterFactory, type GraphModel } from './graphHandles'
import { diagramsStrings } from './runtimeStrings'
import {
  addState, canJoin, connectStates, readState, reconnectTransition, removeState, removeTransition, renameState, renameTransition, reverseTransition, stateFixed, stateLabel,
  type StateDiagram,
} from './state'
import { shownText } from './textEdits'

interface StateModel extends GraphModel { readonly diagram: StateDiagram }
// The same source is read many times a keystroke and on every pointer move over the drawing.
const models = new WeakMap<StateDiagram, StateModel>()
function modelOf(diagram: StateDiagram): StateModel {
  let model = models.get(diagram)
  if (!model) {
    model = {
      diagram, direction: diagram.direction,
      nodes: new Map([...diagram.nodes].map(([id, node]) => [id, {
        id, label: node.kind === 'start' || node.kind === 'end' ? '[*]' : shownText(stateLabel(node)), ...stateFixed(node, diagram.uncertain) && { fixed: true },
        ...(node.kind === 'start' || node.kind === 'end') && { role: node.kind },
      }])),
      edges: numbered(diagram.transitions.map(item => ({ from: item.from, to: item.to, label: shownText(item.label?.text ?? ''), sig: '' }))),
    }
    models.set(diagram, model)
  }
  return model
}

export const stateAdapter: GraphAdapterFactory = () => ({
  read: source => { const diagram = readState(source); return diagram && modelOf(diagram) },
  // `<render id>-state-<name>-<count>`: a name holds no dash, so the count is what follows the last one.
  nodeId: node => node.id.match(/^.*?-state-(.+)-\d+$/)?.[1],
  drawnEdges: (drawing, model) => {
    const { diagram } = model as StateModel
    return diagram.uncertain ? [] : matchDrawn(drawing, /^edge\d+$/, diagram.transitions.map(item => `edge${item.counter}`))
  },
  words: {
    nodeBar: diagramsStrings.stateBar, edgeBar: diagramsStrings.transitionBar, nodeLabel: diagramsStrings.stateLabel, edgeName: diagramsStrings.transitionName,
    nodeRefused: diagramsStrings.stateInSource, edgeRefused: diagramsStrings.stateInSource,
  },
  nodeTools: [], edgeTools: [],
  renameNode: renameState,
  renameEdge: (source, edge, text) => renameTransition(source, edge.from, edge.to, edge.index, text),
  removeNode: removeState,
  removeEdge: (source, edge) => removeTransition(source, edge.from, edge.to, edge.index),
  add: (source, from, before) => addState(source, from, diagramsStrings.newNode, before),
  connect: connectStates,
  reverse: (source, edge) => reverseTransition(source, edge.from, edge.to, edge.index),
  reconnect: (source, edge, end, id) => reconnectTransition(source, edge.from, edge.to, edge.index, end, id),
  joins: (model, id, end) => canJoin((model as StateModel).diagram, id, end),
  labelsNewEdge: true,
})
