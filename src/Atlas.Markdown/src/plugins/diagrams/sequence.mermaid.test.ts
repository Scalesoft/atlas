// @vitest-environment jsdom
// The sequence reading and every gesture's edit held against Mermaid's own parser, on sources that use what a sequence diagram can
// say: a box, participants made and ended in its course, activations, blocks, comments, entity codes, numbering.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import {
  addMessage, addParticipant, moveMessage, readSequence, reconnectMessage, removeMessage, removeParticipant, renameMessage, renameParticipant, restyleMessage,
  reverseMessage, setParticipantKind,
} from './sequence'
import { shownText } from './textEdits'

// Mermaid's line types of a message between two participants (its LINETYPE: solid, dotted, cross, open, async, both ways).
const signals = new Set([0, 1, 3, 4, 5, 6, 24, 25, 33, 34])
/** What Mermaid makes of a source: its participants in order, its boxes' members, its messages with their text as shown. */
async function parsed(source: string) {
  const { db } = await (mermaid as unknown as { mermaidAPI: { getDiagramFromText(text: string): Promise<{ db: any }> } }).mermaidAPI.getDiagramFromText(source)
  const shown = (text: string) => text.replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/ﬂ°(\w+)¶ß/g, (_, name: string) => shownText(`#${name};`))
  return {
    actors: db.getActorKeys() as string[],
    boxes: (db.getBoxes() as { actorKeys: string[] }[]).map(box => box.actorKeys),
    messages: (db.getMessages() as { type: number; from: string; to: string; message: string }[]).filter(item => signals.has(item.type)).map(item => [item.from, item.to, shown(item.message)]),
  }
}

const corpus: Record<string, string> = {
  plain: 'sequenceDiagram\n  participant K as Klient\n  actor U\n  K->>api-gw: Požadavek\n  api-gw-->>K: Odpověď\n  Note right of DB: Ověří\n  U-)K: Ping',
  box: 'sequenceDiagram\n  box Aqua Tým\n    participant A\n    participant B\n  end\n  participant C\n  A->>B: jedna\n  B->>C: dvě\n  C-->>A: tři',
  lifecycle: 'sequenceDiagram\n  A->>B: ahoj\n  create participant C\n  B->>C: vytvoř\n  C->>A: hotovo\n  destroy C\n  A-xC: konec\n  A->>B: dál',
  activation: 'sequenceDiagram\n  A->>+B: žádost\n  B-->>-A: odpověď\n  activate A\n  A->>B: další\n  deactivate A\n  B->>A: poslední',
  blocks: 'sequenceDiagram\n  autonumber\n  A->>B: start\n  loop Každou minutu\n    A->>B: ping\n  end\n  alt dobře\n    B->>A: ok\n  else špatně\n    B->>A: chyba\n  end\n  par souběžně\n    A->>C: jedna\n  and\n    A->>B: dvě\n  end\n  critical kritické\n    C->>A: x\n  option jinak\n    C->>B: y\n  end\n  rect rgb(240, 240, 240)\n    B->>C: v obdélníku\n  end\n  A<<->>C: obousměrně',
  comments: 'sequenceDiagram\n  %% úvod\n  A->>B: jedna\n  %%A->>B: stará\n  B->>A: Data#59; ok #35;1',
}
// Sources this reading cannot follow: their order and number are not relied on.
const uncertain: Record<string, string> = {
  semicolons: 'sequenceDiagram\n  A->>B: jedna; B->>A: dvě',
  spacedId: 'sequenceDiagram\n  participant Alice Smith\n  participant Bob\n  Bob->>Alice Smith: ahoj',
  shapeSyntax: 'sequenceDiagram\n  participant API@{ "type": "database" }\n  participant B\n  B->>API: dotaz',
  links: 'sequenceDiagram\n  links C: {"Web": "https://example.test"}\n  A->>B: x\n  B->>C: y',
}

/** Every gesture the handles offer, on every participant and message, with what it should leave of the participants' order. */
function gestures(source: string) {
  const sequence = readSequence(source)!, ids = sequence.participants.map(item => item.id)
  const first = ids[0]!, last = ids.at(-1)!
  const same = (result: string | undefined) => ({ result, order: ids })
  return [
    ...ids.flatMap(id => [
      [`rename ${id}`, same(renameParticipant(source, id, 'Nový; název'))],
      [`figure ${id}`, same(setParticipantKind(source, id, 'actor'))],
      [`add after ${id}`, ((added = addParticipant(source, id, 'Další')) => ({ result: added?.source, order: added && ids.flatMap(item => item === id ? [item, added.id] : [item]) }))()],
      [`remove ${id}`, { result: removeParticipant(source, id), order: ids.filter(item => item !== id) }],
    ] as const),
    ...sequence.messages.flatMap((_, index) => [
      [`dashed ${index}`, same(restyleMessage(source, index, { line: 'dotted', head: 'cross' }))],
      [`reverse ${index}`, same(reverseMessage(source, index))],
      [`up ${index}`, same(moveMessage(source, index, -1)?.source)],
      [`down ${index}`, same(moveMessage(source, index, 1)?.source)],
      [`remove message ${index}`, same(removeMessage(source, index))],
      [`text ${index}`, same(renameMessage(source, index, 'a: b; #c'))],
      [`add above ${index}`, same(addMessage(source, first, last, index, 'Nová')?.source)],
      [`add above the blocks above ${index}`, same(addMessage(source, first, last, index, 'Nová', 2)?.source)],
      ...ids.flatMap(id => (['from', 'to'] as const).map(end => [`reconnect ${index} ${end} ${id}`, same(reconnectMessage(source, index, end, id))] as const)),
    ] as const),
    ['add at the end', same(addMessage(source, last, first, undefined, 'Nová')?.source)],
  ] as const
}

beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await mermaid.parse('sequenceDiagram\n  A->>B: x')
})

describe('the sequence reading against Mermaid', () => {
  it.each(Object.entries(corpus))('reads the participants and messages Mermaid reads (%s)', async (_, source) => {
    const reading = readSequence(source)!, mermaidReading = await parsed(source)
    expect(reading.uncertain).toBe(false)
    expect(reading.participants.map(item => item.id)).toEqual(mermaidReading.actors)
    expect(reading.messages.map(item => [item.from, item.to, shownText(item.text)])).toEqual(mermaidReading.messages)
  })

  it.each(Object.entries(uncertain))('knows when it cannot follow a source (%s)', (_, source) => {
    expect(readSequence(source)!.uncertain).toBe(true)
  })
})

describe('every gesture\'s edit against Mermaid', () => {
  it.each(Object.entries({ ...corpus, ...uncertain }))('leaves a source Mermaid reads, with the participants in their order and boxes (%s)', async (_, source) => {
    const before = await mermaidOrNull(source)
    let applied = 0
    for (const [gesture, { result, order }] of gestures(source)) {
      if (result === undefined || result === source) continue
      applied++
      const after = await mermaidOrNull(result)
      expect(after, `${gesture}:\n${result}`).not.toBeNull()
      // An uncertain reading may not know every participant; what it changes must still keep Mermaid's order of the rest.
      if (before && !readSequence(source)!.uncertain) {
        expect(after!.actors, `${gesture}:\n${result}`).toEqual(order)
        if (!/^(?:add after|remove) /.test(gesture)) expect(after!.boxes, `${gesture}:\n${result}`).toEqual(before.boxes)
      } else if (before) {
        expect(after!.actors.filter(actor => before.actors.includes(actor)), `${gesture}:\n${result}`).toEqual(before.actors.filter(actor => after!.actors.includes(actor)))
      }
    }
    // On a source it can follow the gestures are offered: most of them write something (on another, what they write must hold).
    if (!readSequence(source)!.uncertain) expect(applied).toBeGreaterThan(5)
  })

  it.each(Object.entries(corpus))('moves an end of a message exactly where it is dropped, and no other message (%s)', async (_, source) => {
    const before = await parsed(source), ids = readSequence(source)!.participants.map(item => item.id)
    let moved = 0
    for (const [index, message] of before.messages.entries()) for (const id of ids) for (const end of ['from', 'to'] as const) {
      const result = reconnectMessage(source, index, end, id)
      if (result === undefined) continue
      moved++
      const after = await parsed(result)
      const expected = before.messages.map((item, at) => at !== index ? item : end === 'from' ? [id, message[1], message[2]] : [message[0], id, message[2]])
      expect(after.messages, `${end} of ${index} to ${id}:\n${result}`).toEqual(expected)
    }
    expect(moved).toBeGreaterThan(0)
  })

  it('refuses what an activation or a lifetime does not allow: a message switching one, one moved before a `create` or after a `destroy`', () => {
    const { activation, lifecycle } = corpus as Record<string, string>
    // `A->>+B` and `B-->>-A` switch an activation; the message right after `create C` makes C.
    expect([reconnectMessage(activation!, 0, 'to', 'A'), reconnectMessage(activation!, 1, 'from', 'A')]).toEqual([undefined, undefined])
    expect(reconnectMessage(lifecycle!, 1, 'to', 'A')).toBeUndefined()
    // C is made by the second message, so the first cannot reach it; C is destroyed by the fourth, so the fifth cannot reach it either.
    expect(reconnectMessage(lifecycle!, 0, 'to', 'C')).toBeUndefined()
    expect(reconnectMessage(lifecycle!, 4, 'to', 'C')).toBeUndefined()
    // Moved elsewhere, a message still stays out of what it may not touch, and one before the end of C's life may reach it.
    expect(reconnectMessage(lifecycle!, 2, 'to', 'B')).toContain('C->>B: hotovo')
  })
})

async function mermaidOrNull(source: string) {
  try { await mermaid.parse(source); return await parsed(source) } catch { return null }
}
