// @vitest-environment jsdom
// The ER reading and every gesture's edit held against Mermaid's own model (its `db.getData()`, which needs no layout), on sources that
// use what an entity relationship diagram can say: every cardinality and both kinds of line, roles quoted and bare, aliases, attribute
// blocks, styles and classes.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import { addEntity, connectEntities, drawnEdgeId, entityLabel, readEr, reconnectRelationship, removeEntity, removeRelationship, renameEntity, renameRelationship, reverseRelationship } from './er'
import { shownText } from './textEdits'

type Data = { nodes: { id: string; label: string; alias?: string; isGroup: boolean }[]; edges: { id: string; start: string; end: string; label?: string; arrowTypeStart: string; arrowTypeEnd: string; pattern: string }[] }
const shown = (text: unknown) => shownText(String(text ?? '')).replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/ﬂ°(\w+)¶ß/g, (_, name: string) => shownText(`#${name};`))
/** What Mermaid makes of a source: its entities (by name) with the text it draws them by, its relationships in its order. */
async function parsed(source: string) {
  const { db } = await (mermaid as unknown as { mermaidAPI: { getDiagramFromText(text: string): Promise<{ db: { getData(): Data } }> } }).mermaidAPI.getDiagramFromText(source)
  const data = db.getData(), names = new Map(data.nodes.filter(node => !node.isGroup).map(node => [node.id, node.label]))
  return {
    entities: Object.fromEntries(data.nodes.filter(node => !node.isGroup).map(node => [node.label, shown(node.alias || node.label)])),
    relations: data.edges.map(edge => ({ id: edge.id, from: names.get(edge.start)!, to: names.get(edge.end)!, label: shown(edge.label), start: edge.arrowTypeStart, end: edge.arrowTypeEnd, dashed: edge.pattern === 'dashed' })),
  }
}
type Model = Awaited<ReturnType<typeof parsed>>

const corpus: Record<string, string> = {
  cardinalities: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE-ITEM : contains\n  CUSTOMER }|..|{ DELIVERY-ADDRESS : uses\n  PERSON |o--o| SEAT : "sits in"\n  A }o..o{ B : "a #58; b"',
  blocks: 'erDiagram\n  CUSTOMER["Zákazník"] {\n    string name PK\n    string email\n  }\n  ORDER {\n    int id\n  }\n  CUSTOMER ||--o{ ORDER : places\n  PRODUCT\n  ORDER }o--|| PRODUCT : obsahuje',
  styled: 'erDiagram\n  direction LR\n  %% komentář\n  A[Bez_uvozovek]\n  A ||--|| B : jedna\n  classDef hot fill:#f00\n  class A hot\n  style B fill:#0f0\n  B ||--o{ B : sám\n  A ||--|| B : znovu',
}
// Sources this reading cannot follow: nothing that depends on their entities or relationships is offered.
const uncertain: Record<string, string> = {
  words: 'erDiagram\n  A one or more to zero or more B : x\n  A ||--|| C : y',
  subgraph: 'erDiagram\n  subgraph S\n    A\n  end\n  A ||--o{ B : y',
}

const card = { '|o': 'zero_or_one', '||': 'only_one', '}o': 'zero_or_more', '}|': 'one_or_more', 'o|': 'zero_or_one', 'o{': 'zero_or_more', '|{': 'one_or_more' } as Record<string, string>

/** Every gesture on every part, with what Mermaid should read after it. */
function gestures(source: string, before: Model) {
  const diagram = readEr(source)!, ids = [...diagram.nodes.keys()], relations = diagram.relations
  const out: [string, string | undefined, (after: Model) => void][] = []
  const only = (items: Model['relations']) => items.map(item => [item.from, item.to, item.label])
  for (const id of ids) {
    out.push([`rename ${id}`, renameEntity(source, id, 'Nový: text; "x"'), after => { expect(after.entities).toEqual({ ...before.entities, [id]: 'Nový: text; "x"' }); expect(only(after.relations)).toEqual(only(before.relations)) }])
    out.push([`remove ${id}`, removeEntity(source, id), after => {
      expect(only(after.relations)).toEqual(only(before.relations.filter(item => item.from !== id && item.to !== id)))
      expect(Object.keys(after.entities).sort()).toEqual(Object.keys(before.entities).filter(name => name !== id).sort())
      for (const [name, label] of Object.entries(after.entities)) expect(before.entities[name], name).toBe(label)
    }])
    out.push([`add after ${id}`, addEntity(source, id, 'Nová', false)?.source, after => {
      const added = Object.keys(after.entities).filter(name => !(name in before.entities))
      expect(added).toHaveLength(1); expect(after.entities[added[0]!]).toBe('Nová')
      expect(after.relations.at(-1)).toMatchObject({ from: id, to: added[0], label: '' }); expect(after.relations).toHaveLength(before.relations.length + 1)
    }])
    out.push([`add before ${id}`, addEntity(source, id, 'Nová', true)?.source, after => { expect(after.relations.at(-1)).toMatchObject({ to: id, label: '' }) }])
    out.push([`connect ${id}`, connectEntities(source, id, ids[0]!), after => { expect(after.relations.at(-1)).toMatchObject({ from: id, to: ids[0], label: '' }); expect(after.relations).toHaveLength(before.relations.length + 1) }])
  }
  for (const [index, relation] of relations.entries()) {
    const at = relations.filter(item => item.from === relation.from && item.to === relation.to).indexOf(relation)
    const was = before.relations[index]!
    const sameButFor = (change: (item: Model['relations'][number]) => Partial<Model['relations'][number]>) => (after: Model) => {
      expect(after.relations.map(({ id, ...item }) => item)).toEqual(before.relations.map(({ id, ...item }, i) => i === index ? { ...item, ...change(was) } : item))
      expect(after.entities).toEqual(before.entities)
    }
    out.push([`label ${index}`, renameRelationship(source, relation.from, relation.to, at, 'a: b; #c'), sameButFor(() => ({ label: 'a: b; #c' }))])
    out.push([`unlabel ${index}`, renameRelationship(source, relation.from, relation.to, at, ''), sameButFor(() => ({ label: '' }))])
    out.push([`relabel bare ${index}`, renameRelationship(source, relation.from, relation.to, at, 'obsahuje'), sameButFor(() => ({ label: 'obsahuje' }))])
    // Read the other way round, each end keeps its cardinality.
    out.push([`reverse ${index}`, reverseRelationship(source, relation.from, relation.to, at), sameButFor(item => ({ from: item.to, to: item.from, start: item.end, end: item.start }))])
    out.push([`remove relation ${index}`, removeRelationship(source, relation.from, relation.to, at), after => { expect(only(after.relations)).toEqual(only(before.relations.filter((_, i) => i !== index))); expect(after.entities).toEqual(before.entities) }])
    for (const target of [ids[0]!, ids.at(-1)!]) {
      out.push([`from ${index} to ${target}`, reconnectRelationship(source, relation.from, relation.to, at, 'from', target), after => {
        expect(after.entities).toEqual(before.entities)
        expect(only(after.relations)).toEqual(only(before.relations).map((item, i) => i === index ? [target, item[1], item[2]] : item))
      }])
      out.push([`to ${index} to ${target}`, reconnectRelationship(source, relation.from, relation.to, at, 'to', target), after => {
        expect(after.entities).toEqual(before.entities)
        expect(only(after.relations)).toEqual(only(before.relations).map((item, i) => i === index ? [item[0], target, item[2]] : item))
      }])
    }
  }
  return out
}

beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await mermaid.parse('erDiagram\n  A ||--o{ B : x')
})

describe('the ER reading against Mermaid', () => {
  it.each(Object.entries(corpus))('reads the entities and relationships Mermaid reads, with the ids it draws them by (%s)', async (_, source) => {
    const reading = readEr(source)!, model = await parsed(source)
    expect(reading.uncertain).toBe(false)
    expect([...reading.nodes.keys()]).toEqual(Object.keys(model.entities))
    for (const node of reading.nodes.values()) expect(shownText(entityLabel(node)), node.id).toBe(model.entities[node.id])
    expect(reading.relations.map(item => ({ id: drawnEdgeId(reading, item), from: item.from, to: item.to, label: shownText(item.label.text) })))
      .toEqual(model.relations.map(({ id, from, to, label }) => ({ id, from, to, label })))
    // The cardinality written at each end is the one Mermaid marks there.
    reading.relations.forEach((item, index) => expect([card[item.left], card[item.right]]).toEqual([model.relations[index]!.start, model.relations[index]!.end]))
  })

  it.each(Object.entries(uncertain))('knows when it cannot follow a source (%s)', async (_, source) => {
    await mermaid.parse(source)
    expect(readEr(source)!.uncertain).toBe(true)
  })

  it('is no reading of another kind of diagram', () => {
    expect(readEr('flowchart LR\n  A --> B')).toBeUndefined()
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
    }
    expect(applied).toBeGreaterThan(10)
  }, 30_000)

  it('writes a minimal change: an alias where the entity is declared, a role in its form', () => {
    expect(renameEntity(corpus.blocks!, 'ORDER', 'Objednávka')!.split('\n')[5]).toBe('  ORDER["Objednávka"] {')
    expect(renameEntity(corpus.blocks!, 'CUSTOMER', 'Klient')!.split('\n')[1]).toBe('  CUSTOMER["Klient"] {')
    expect(renameEntity(corpus.cardinalities!, 'SEAT', 'Sedadlo')!.split('\n').slice(4, 6)).toEqual(['  PERSON |o--o| SEAT : "sits in"', '  SEAT["Sedadlo"]'])
    expect(renameRelationship(corpus.cardinalities!, 'CUSTOMER', 'ORDER', 0, 'dělá objednávky')!.split('\n')[1]).toBe('  CUSTOMER ||--o{ ORDER : "dělá objednávky"')
    expect(reverseRelationship(corpus.cardinalities!, 'CUSTOMER', 'ORDER', 0)!.split('\n')[1]).toBe('  ORDER }o--|| CUSTOMER : places')
    expect(connectEntities(corpus.styled!, 'A', 'B')!.split('\n').at(-1)).toBe('  A ||--o{ B : ""')
  })

  it.each(Object.entries(uncertain))('offers nothing that depends on a source it cannot follow (%s)', (_, source) => {
    expect([removeEntity(source, 'A'), connectEntities(source, 'A', 'C'), addEntity(source, 'A', 'x'), reconnectRelationship(source, 'A', 'C', 0, 'to', 'A')]).toEqual([undefined, undefined, undefined, undefined])
  })
})
