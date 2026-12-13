// A mindmap's part of the handles: how its source is read and edited for graphHandles.ts (mindmap.ts reads it and holds the edits). A node is
// told by Mermaid's number in its drawn id (`<render id>-node_<n>`, its place in the source). Its branches are no parts of their own: the
// indentation is the tree, so a node is renamed, gets a branch under it (every point on its sides), is removed when it has none, and is
// moved under another node by a line drawn from that node to it.
import { numbered, type GraphAdapterFactory, type GraphModel } from './graphHandles'
import { addBranch, moveBranch, readMindmap, removeBranch, renameBranch, type Mindmap } from './mindmap'
import { diagramsStrings } from './runtimeStrings'
import { shownText } from './textEdits'

interface MindmapModel extends GraphModel { readonly mindmap: Mindmap }
// The same source is read many times a keystroke and on every pointer move over the drawing.
const models = new WeakMap<Mindmap, MindmapModel>()
function modelOf(mindmap: Mindmap): MindmapModel {
  let model = models.get(mindmap)
  if (!model) {
    model = {
      mindmap,
      nodes: new Map(mindmap.nodes.map((node, index) => [String(index), { id: String(index), label: shownText(node.label) }])),
      edges: numbered(mindmap.nodes.flatMap((node, index) => node.parent === undefined ? [] : [{ from: String(node.parent), to: String(index), label: '', sig: '' }])),
    }
    models.set(mindmap, model)
  }
  return model
}

export const mindmapAdapter: GraphAdapterFactory = () => ({
  read: source => { const mindmap = readMindmap(source); return mindmap && modelOf(mindmap) },
  nodeId: node => node.id.match(/-node_(\d+)$/)?.[1],
  // A branch is not selected on its own (it has no text, and the tree is the indentation): none is offered.
  drawnEdges: () => [],
  words: {
    nodeBar: diagramsStrings.nodeBar, edgeBar: diagramsStrings.branchBar, nodeLabel: diagramsStrings.nodeLabel, edgeName: diagramsStrings.branchName,
    nodeRefused: diagramsStrings.mindmapInSource, edgeRefused: diagramsStrings.mindmapInSource,
  },
  nodeTools: [], edgeTools: [],
  renameNode: (source, id, text) => renameBranch(source, Number(id), text),
  renameEdge: () => undefined,
  removeNode: (source, id) => removeBranch(source, Number(id)),
  removeEdge: () => undefined,
  add: (source, from) => addBranch(source, Number(from), diagramsStrings.newBranch),
  // A line drawn from a node to another moves the other (with its branches) under it.
  connect: (source, from, to) => moveBranch(source, Number(to), Number(from)),
  reverse: () => undefined,
  reconnect: (source, edge, end, id) => end === 'from' ? moveBranch(source, Number(edge.to), Number(id)) : undefined,
  joins: (model, id, end) => end === 'from' || (model as MindmapModel).mindmap.nodes[Number(id)]?.parent !== undefined,
  branchesOnly: true,
})
