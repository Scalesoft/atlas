// A class diagram's part of the handles: how its source is read and edited for graphHandles.ts (classDiagram.ts reads it and holds the
// edits), and the choice of a relation's kind in its bar. A drawn relation carries Mermaid's own name (`id_<from>_<to>_<number>`, the
// number its place among the relations), so relations are offered only when the drawing has exactly those the source says.
import {
  addClass, classLabel, connectClasses, readClasses, reconnectRelation, removeClass, removeRelation, renameClass, renameRelation, retypeRelation, reverseRelation,
  type ClassDiagram, type RelationKind,
} from './classDiagram'
import { matchDrawn, numbered, type GraphAdapterFactory, type GraphModel } from './graphHandles'
import { diagramsStrings } from './runtimeStrings'
import { shownText } from './textEdits'

const dashed = ' stroke-dasharray="2.5 2.5"'
const kindGlyphs: Record<RelationKind, string> = {
  inheritance: '<path d="M2 8h8"/><path d="M10 4.5v7L14.5 8z"/>',
  composition: '<path d="M2 8l2.5-2.5L7 8l-2.5 2.5z" fill="currentColor"/><path d="M7 8h7"/>',
  aggregation: '<path d="M2 8l2.5-2.5L7 8l-2.5 2.5z"/><path d="M7 8h7"/>',
  association: '<path d="M2 8h11"/><path d="M10 5l3 3-3 3"/>',
  dependency: `<path d="M2 8h11"${dashed}/><path d="M10 5l3 3-3 3"/>`,
  realization: `<path d="M2 8h8"${dashed}/><path d="M10 4.5v7L14.5 8z"/>`,
  link: '<path d="M2 8h12"/>',
  dashed: `<path d="M2 8h12"${dashed}/>`,
}

interface ClassModel extends GraphModel { readonly diagram: ClassDiagram }
// The same source is read many times a keystroke and on every pointer move over the drawing.
const models = new WeakMap<ClassDiagram, ClassModel>()
function modelOf(diagram: ClassDiagram): ClassModel {
  let model = models.get(diagram)
  if (!model) {
    model = {
      diagram, direction: diagram.direction,
      nodes: new Map([...diagram.nodes].map(([id, node]) => [id, { id, label: shownText(classLabel(node)), ...node.declaration?.generic && { fixed: true } }])),
      edges: numbered(diagram.relations.map(item => ({ from: item.from, to: item.to, label: shownText(item.label?.text ?? ''), sig: item.link }))),
    }
    models.set(diagram, model)
  }
  return model
}

export const classAdapter: GraphAdapterFactory = (overlay, selected) => {
  const { host } = overlay
  const retype = (kind: RelationKind) => {
    const edge = selected.edge()
    if (!edge) return
    const next = retypeRelation(host.source(), edge.from, edge.to, edge.index, kind)
    if (next === undefined) overlay.note(diagramsStrings.classInSource); else overlay.change(next)
  }
  const kinds: [RelationKind, HTMLButtonElement][] = (Object.keys(kindGlyphs) as RelationKind[])
    .map(kind => [kind, overlay.button(diagramsStrings.relationKinds[kind], overlay.glyph(kindGlyphs[kind]), () => retype(kind))])
  return {
    read: source => { const diagram = readClasses(source); return diagram && modelOf(diagram) },
    // `<render id>-classId-<name>-<count>`.
    nodeId: node => node.id.match(/^.*?-classId-(.+)-\d+$/)?.[1],
    drawnEdges: (drawing, model) => {
      const { diagram } = model as ClassModel
      return diagram.uncertain ? [] : matchDrawn(drawing, /^id_/, diagram.relations.map(item => `id_${item.from}_${item.to}_${item.number}`))
    },
    words: {
      nodeBar: diagramsStrings.classBar, edgeBar: diagramsStrings.relationBar, nodeLabel: diagramsStrings.classLabel, edgeName: diagramsStrings.relationName,
      nodeRefused: diagramsStrings.classInSource, edgeRefused: diagramsStrings.classInSource,
    },
    nodeTools: [],
    edgeTools: kinds.map(([, button]) => button),
    syncEdge: (edge, model) => {
      const relation = (model as ClassModel).diagram.relations.filter(item => item.from === edge.from && item.to === edge.to)[edge.index]
      overlay.pressed(kinds, relation?.kind)
      // A relation marked at both ends has no one kind to change.
      for (const [, button] of kinds) { button.disabled = !relation?.kind; button.title = relation?.kind ? button.getAttribute('aria-label')! : diagramsStrings.classInSource }
    },
    renameNode: renameClass,
    renameEdge: (source, edge, text) => renameRelation(source, edge.from, edge.to, edge.index, text),
    removeNode: removeClass,
    removeEdge: (source, edge) => removeRelation(source, edge.from, edge.to, edge.index),
    add: (source, from, before) => addClass(source, from, diagramsStrings.newClass, before),
    connect: connectClasses,
    reverse: (source, edge) => reverseRelation(source, edge.from, edge.to, edge.index),
    reconnect: (source, edge, end, id) => reconnectRelation(source, edge.from, edge.to, edge.index, end, id),
    labelsNewEdge: true,
  }
}
