// An ER diagram's part of the handles: how its source is read and edited for graphHandles.ts (er.ts reads it and holds the edits). A drawn
// relationship carries Mermaid's own name (`id_entity-<from>-<order>_entity-<to>-<order>_<number>`), so relationships are offered only
// when the drawing has exactly those the source says; an entity is told by its name in its drawn id.
import {
  addEntity, connectEntities, drawnEdgeId, entityLabel, readEr, reconnectRelationship, removeEntity, removeRelationship, renameEntity, renameRelationship,
  reverseRelationship, type ErDiagram,
} from './er'
import { matchDrawn, numbered, type GraphAdapterFactory, type GraphModel } from './graphHandles'
import { diagramsStrings } from './runtimeStrings'
import { shownText } from './textEdits'

interface ErModel extends GraphModel { readonly diagram: ErDiagram }
// The same source is read many times a keystroke and on every pointer move over the drawing.
const models = new WeakMap<ErDiagram, ErModel>()
function modelOf(diagram: ErDiagram): ErModel {
  let model = models.get(diagram)
  if (!model) {
    model = {
      diagram, direction: diagram.direction,
      nodes: new Map([...diagram.nodes].map(([id, node]) => [id, { id, label: shownText(entityLabel(node)) }])),
      edges: numbered(diagram.relations.map(item => ({ from: item.from, to: item.to, label: shownText(item.label.text), sig: `${item.left}${item.right}` }))),
    }
    models.set(diagram, model)
  }
  return model
}

export const erAdapter: GraphAdapterFactory = () => ({
  read: source => { const diagram = readEr(source); return diagram && modelOf(diagram) },
  // `<render id>-entity-<name>-<order>`: a name may hold a dash, the order is what follows the last one.
  nodeId: node => node.id.match(/^.*?-entity-(.+)-\d+$/)?.[1],
  drawnEdges: (drawing, model) => {
    const { diagram } = model as ErModel
    return diagram.uncertain ? [] : matchDrawn(drawing, /^id_/, diagram.relations.map(item => drawnEdgeId(diagram, item)))
  },
  words: {
    nodeBar: diagramsStrings.entityBar, edgeBar: diagramsStrings.relationBar, nodeLabel: diagramsStrings.entityLabel, edgeName: diagramsStrings.relationName,
    nodeRefused: diagramsStrings.entityInSource, edgeRefused: diagramsStrings.entityInSource,
  },
  nodeTools: [], edgeTools: [],
  renameNode: renameEntity,
  renameEdge: (source, edge, text) => renameRelationship(source, edge.from, edge.to, edge.index, text),
  removeNode: removeEntity,
  removeEdge: (source, edge) => removeRelationship(source, edge.from, edge.to, edge.index),
  add: (source, from, before) => addEntity(source, from, diagramsStrings.newEntity, before),
  connect: connectEntities,
  reverse: (source, edge) => reverseRelationship(source, edge.from, edge.to, edge.index),
  reconnect: (source, edge, end, id) => reconnectRelationship(source, edge.from, edge.to, edge.index, end, id),
  labelsNewEdge: true,
})
