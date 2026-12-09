// @vitest-environment jsdom
// The class reading and every gesture's edit held against Mermaid's own model (its `db.getData()`, which needs no layout), on sources
// that use what a class diagram can say: every kind of relation, cardinalities and labels, bodies, generics, annotations, labels of
// classes, a namespace, notes, styles.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import {
  addClass, classLabel, connectClasses, linkOf, readClasses, reconnectRelation, removeClass, removeRelation, renameClass, renameRelation,
  retypeRelation, reverseRelation, type RelationKind,
} from './classDiagram'
import { shownText } from './textEdits'

type Data = { nodes: { id: string; shape: string; label: unknown; parentId?: string }[]; edges: { id: string; start: string; end: string; label?: string; arrowTypeStart: string; arrowTypeEnd: string; pattern: string }[] }
const shown = (text: unknown) => shownText(String(text ?? '')).replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/ﬂ°(\w+)¶ß/g, (_, name: string) => shownText(`#${name};`))
/** What Mermaid makes of a source: its classes with their text and its relations (notes aside) in its order. */
async function parsed(source: string) {
  const { db } = await (mermaid as unknown as { mermaidAPI: { getDiagramFromText(text: string): Promise<{ db: { getData(): Data } }> } }).mermaidAPI.getDiagramFromText(source)
  const data = db.getData()
  return {
    classes: Object.fromEntries(data.nodes.filter(node => node.shape === 'classBox').map(node => [node.id, shown(node.label)])),
    // The namespace a class is in: an edit of a class must not move another class into or out of one.
    parents: Object.fromEntries(data.nodes.filter(node => node.shape === 'classBox').map(node => [node.id, node.parentId])),
    relations: data.edges.filter(edge => edge.id.startsWith('id_')).map(edge => ({
      id: edge.id, from: edge.start, to: edge.end, label: shown(edge.label), start: edge.arrowTypeStart, end: edge.arrowTypeEnd, dashed: edge.pattern === 'dashed',
    })),
  }
}
type Model = Awaited<ReturnType<typeof parsed>>
/** Mermaid's own names for the marks of a kind of relation (its `association` is a `dependency` mark on a solid line). */
const marks: Record<RelationKind, { mark: string; dashed: boolean }> = {
  inheritance: { mark: 'extension', dashed: false }, realization: { mark: 'extension', dashed: true }, composition: { mark: 'composition', dashed: false },
  aggregation: { mark: 'aggregation', dashed: false }, association: { mark: 'dependency', dashed: false }, dependency: { mark: 'dependency', dashed: true },
  link: { mark: 'none', dashed: false }, dashed: { mark: 'none', dashed: true },
}
const kinds = Object.keys(marks) as RelationKind[]

const corpus: Record<string, string> = {
  kinds: 'classDiagram\n  A <|-- B\n  A *-- C\n  A o-- D\n  A --> E\n  A -- F\n  A ..> G\n  A ..|> H\n  A .. I\n  A --|> J\n  A --* K\n  A --o L\n  A <-- M\n  A <|.. N',
  texts: 'classDiagram\n  class A["Popisek"]\n  class B\n  class B["Pozdní"]\n  A "1" --> "n" B : má\n  B ..> C:bez mezer\n  C <|-- A : a #58; b #59; c',
  bodies: 'classDiagram\n  class Animal {\n    +String name\n    +eat() void\n  }\n  class Duck~T~\n  class Swim\n  <<interface>> Swim\n  Animal <|-- Duck : extends\n  Swim <|.. Duck\n  Animal : +int age',
  namespaced: 'classDiagram\n  namespace Zoo {\n    class Lion\n    class Tiger\n  }\n  Lion --> Tiger\n  note for Lion "pozor"\n  Tiger --> Cub',
  // A namespace with one class (removing it leaves none), and a class put beside the ones another removal keeps.
  lonely: 'classDiagram\n  namespace Zoo {\n    class A\n  }\n  A --> B\n  B --> C',
  // Written without spaces, with a note and a style of a class that is not drawn, and a member of one class named like another class.
  tight: 'classDiagram\n  A-->B\n  C--D\n  note for Ghost "nikdo"\n  class Customer {\n    Id : int\n  }\n  class Id\n  Customer --> Id',
  styled: 'classDiagram\n  direction LR\n  %% komentář\n  class A:::css\n  class B["x"]:::css\n  A --> B\n  cssClass "A" css\n  style B fill:#f00\n  B --> B : sám sobě\n  A --> B : znovu',
}
// Sources this reading cannot follow: nothing that depends on their classes or relations is offered.
const uncertain: Record<string, string> = {
  lollipop: 'classDiagram\n  bar ()-- foo\n  A --> B',
  genericEnd: 'classDiagram\n  class A~T~\n  A~T~ --> B',
}

/** Every gesture on every part, with what Mermaid should read after it. */
function gestures(source: string, before: Model) {
  const diagram = readClasses(source)!, ids = [...diagram.nodes.keys()], relations = diagram.relations
  const out: [string, string | undefined, (after: Model) => void][] = []
  const only = (items: Model['relations']) => items.map(item => [item.from, item.to, item.label])
  for (const id of ids) {
    out.push([`rename ${id}`, renameClass(source, id, 'Nový: text; "x"'), after => { expect(after.classes).toEqual({ ...before.classes, [id]: 'Nový: text; "x"' }); expect(after.relations).toEqual(before.relations) }])
    out.push([`remove ${id}`, removeClass(source, id), after => {
      const kept = before.relations.filter(item => item.from !== id && item.to !== id)
      expect(only(after.relations)).toEqual(only(kept))
      // The class goes, the ones its relations joined it to stay: none is lost, none appears.
      expect(Object.keys(after.classes).sort()).toEqual(Object.keys(before.classes).filter(name => name !== id).sort())
      for (const [name, label] of Object.entries(after.classes)) expect(before.classes[name], name).toBe(label)
    }])
    out.push([`add after ${id}`, addClass(source, id, 'Nová', false)?.source, after => {
      const added = Object.keys(after.classes).filter(name => !(name in before.classes))
      expect(added).toHaveLength(1); expect(after.classes[added[0]!]).toBe('Nová')
      expect(after.relations.at(-1)).toMatchObject({ from: id, to: added[0] }); expect(after.relations).toHaveLength(before.relations.length + 1)
    }])
    out.push([`connect ${id}`, connectClasses(source, id, ids[0]!), after => { expect(after.relations.at(-1)).toMatchObject({ from: id, to: ids[0], label: '' }); expect(after.relations).toHaveLength(before.relations.length + 1) }])
  }
  for (const [index, relation] of relations.entries()) {
    const at = relations.filter(item => item.from === relation.from && item.to === relation.to).indexOf(relation)
    const sameButFor = (change: Partial<Model['relations'][number]>) => (after: Model) => expect(after.relations).toEqual(before.relations.map((item, i) => i === index ? { ...item, ...change } : item))
    out.push([`label ${index}`, renameRelation(source, relation.from, relation.to, at, 'a: b; #c'), sameButFor({ label: 'a: b; #c' })])
    out.push([`unlabel ${index}`, renameRelation(source, relation.from, relation.to, at, ''), sameButFor({ label: '' })])
    out.push([`reverse ${index}`, reverseRelation(source, relation.from, relation.to, at), sameButFor({ from: relation.to, to: relation.from, id: `id_${relation.to}_${relation.from}_${index + 1}` })])
    // No class is lost with the line that was all that named it.
    out.push([`remove relation ${index}`, removeRelation(source, relation.from, relation.to, at), after => { expect(only(after.relations)).toEqual(only(before.relations.filter((_, i) => i !== index))); expect(after.classes).toEqual(before.classes) }])
    // Every kind and every class on the first, a middle and the last relation (all of them was a minute of parsing).
    const sampled = [0, relations.length >> 1, relations.length - 1].includes(index)
    for (const kind of sampled ? kinds : []) {
      out.push([`${kind} ${index}`, retypeRelation(source, relation.from, relation.to, at, kind), after => {
        const now = after.relations[index]!, { mark, dashed } = marks[kind]
        expect([now.dashed, [now.start, now.end].filter(item => item !== 'none')]).toEqual([dashed, mark === 'none' ? [] : [mark]])
        expect([now.from, now.to, now.label]).toEqual([relation.from, relation.to, before.relations[index]!.label])
        // `A-->B` retyped as an aggregation is `A o-- B`, not a class `Ao`.
        expect(after.classes).toEqual(before.classes)
        expect(after.relations.filter((_, i) => i !== index)).toEqual(before.relations.filter((_, i) => i !== index))
      }])
    }
    for (const target of sampled ? [ids[0]!, relation.to, ids.at(-1)!] : []) {
      out.push([`from ${index} to ${target}`, reconnectRelation(source, relation.from, relation.to, at, 'from', target), after => { expect(after.classes).toEqual(before.classes); expect(after.relations.map(item => [item.from, item.to, item.label])).toEqual(before.relations.map((item, i) => [i === index ? target : item.from, item.to, item.label])) }])
      out.push([`to ${index} to ${target}`, reconnectRelation(source, relation.from, relation.to, at, 'to', target), after => { expect(after.classes).toEqual(before.classes); expect(after.relations.map(item => [item.from, item.to, item.label])).toEqual(before.relations.map((item, i) => [item.from, i === index ? target : item.to, item.label])) }])
    }
  }
  return out
}

beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await mermaid.parse('classDiagram\n  A --> B')
})

describe('the class reading against Mermaid', () => {
  it.each(Object.entries(corpus))('reads the classes and relations Mermaid reads (%s)', async (_, source) => {
    const reading = readClasses(source)!, model = await parsed(source)
    expect(reading.uncertain).toBe(false)
    expect([...reading.nodes.keys()].sort()).toEqual(Object.keys(model.classes).sort())
    expect(reading.relations.map(item => ({ id: `id_${item.from}_${item.to}_${item.number}`, from: item.from, to: item.to, label: shownText(item.label?.text ?? '') })))
      .toEqual(model.relations.map(({ id, from, to, label }) => ({ id, from, to, label })))
    // The kind it names is the marks and the line Mermaid draws; a relation it cannot name is one with a mark at both ends.
    reading.relations.forEach((item, index) => {
      const drawn = model.relations[index]!, marked = [drawn.start, drawn.end].filter(mark => mark !== 'none')
      if (item.kind) expect([drawn.dashed, marked]).toEqual([marks[item.kind].dashed, marks[item.kind].mark === 'none' ? [] : [marks[item.kind].mark]])
      else expect(marked.length === 2 || (marked[0] === 'composition' && drawn.dashed)).toBe(true)
      if (item.side) expect(item.side === 'left' ? drawn.start : drawn.end).not.toBe('none')
    })
    for (const node of reading.nodes.values()) if (!node.declaration?.generic) expect(shownText(classLabel(node)), node.id).toBe(model.classes[node.id])
  })

  it.each(Object.entries(uncertain))('knows when it cannot follow a source (%s)', async (_, source) => {
    await mermaid.parse(source)
    expect(readClasses(source)!.uncertain).toBe(true)
  })

  it('is no reading of another kind of diagram', () => {
    expect(readClasses('flowchart LR\n  A --> B')).toBeUndefined()
  })
})

describe('every gesture\'s edit against Mermaid', () => {
  it.each(Object.entries(corpus))('leaves a source Mermaid reads, changed as the gesture says (%s)', async (_, source) => {
    const before = await parsed(source)
    let applied = 0
    for (const [gesture, result, check] of gestures(source, before)) {
      if (result === undefined) continue
      applied++
      let after: Model
      try { after = await parsed(result) } catch (failure) { throw new Error(`${gesture} wrote a source Mermaid refuses:\n${result}\n${String(failure)}`) }
      try { check(after) } catch (failure) { throw new Error(`${gesture}:\n${result}\n${String(failure)}`) }
      for (const [name, parent] of Object.entries(before.parents)) if (name in after.parents) expect(after.parents[name], `${gesture}: ${name} stays in its namespace\n${result}`).toBe(parent)
    }
    expect(applied).toBeGreaterThan(10)
    // A matrix of gestures, each result checked by a Mermaid parse: 3 s alone for every kind of relation, so the default 5 s is not room for a loaded runner.
  }, 30_000)

  it('removes a class from a namespace: the namespace of its last class goes with it and a class it joined stays at the root', async () => {
    expect(removeClass(corpus.lonely!, 'A')).toBe('classDiagram\n  B --> C')
    const shared = 'classDiagram\n  namespace Zoo {\n    class A\n    class D\n  }\n  A --> B'
    const removed = removeClass(shared, 'A')!
    expect(removed).toBe('classDiagram\n  namespace Zoo {\n    class D\n  }\n  class B')
    expect((await parsed(removed)).parents).toEqual({ D: 'Zoo', B: undefined })
    // The class that stays goes where the first relation was, not at the end of the source.
    expect(removeClass(`${shared}\n  D --> E`, 'A')).toBe('classDiagram\n  namespace Zoo {\n    class D\n  }\n  class B\n  D --> E')
  })

  it('writes a diamond at the first class and keeps an arrow where it stood', () => {
    expect(['composition', 'aggregation', 'inheritance', 'association', 'dependency', 'realization', 'link', 'dashed'].map(kind => linkOf(kind as RelationKind)))
      .toEqual(['*--', 'o--', '--|>', '-->', '..>', '..|>', '--', '..'])
    const [inheritance] = readClasses('classDiagram\n  A <|-- B')!.relations
    expect([linkOf('association', inheritance), linkOf('composition', inheritance), linkOf('dependency', inheritance)]).toEqual(['<--', '*--', '<..'])
  })

  it('keeps a class\'s own members when another class of the same name as one of them is removed', () => {
    const source = corpus.tight!
    expect(removeClass(source, 'Id')).toContain('    Id : int')
    // A note of a class that is not there names none: the reading has the classes Mermaid draws.
    expect([...readClasses(source)!.nodes.keys()]).not.toContain('Ghost')
    expect(linkOf('aggregation')).toBe('o--')
  })

  it('refuses a relation with a mark at both ends, a class with a generic and the removal of the last class', () => {
    // A link marked at both ends has no one kind to change; a class with a generic has its text in the generic, not beside it.
    expect(retypeRelation('classDiagram\n  A <|--|> B', 'A', 'B', 0, 'association')).toBeUndefined()
    expect(renameClass(corpus.bodies!, 'Duck', 'x')).toBeUndefined()
    expect(removeClass('classDiagram\n  class A', 'A')).toBeUndefined()
  })

  it.each(Object.entries(uncertain))('offers nothing that depends on a source it cannot follow (%s)', (_, source) => {
    expect([removeClass(source, 'A'), connectClasses(source, 'A', 'B'), addClass(source, 'A', 'x'), reconnectRelation(source, 'A', 'B', 0, 'to', 'A')]).toEqual([undefined, undefined, undefined, undefined])
  })
})
