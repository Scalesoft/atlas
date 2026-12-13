import { describe, expect, it } from 'vitest'
import {
  addMessage, addParticipant, messageStyle, moveMessage, readSequence, removeMessage, removeParticipant, renameMessage, renameParticipant,
  restyleMessage, reverseMessage, setParticipantKind,
} from './sequence'

const source = [
  'sequenceDiagram',
  '  participant K as Klient',
  '  actor U',
  '  K->>api-gw: Požadavek',
  '  api-gw-->>+K: Odpověď',
  '  Note right of DB: Ověří',
  '  loop Každou minutu',
  '    K-)api-gw: Ping',
  '  end',
].join('\n')

describe('reading a sequence diagram', () => {
  it('finds its participants in the drawn order and its messages where they are written', () => {
    const sequence = readSequence(source)!
    expect(sequence.participants.map(item => `${item.kind}:${item.id}${item.declaration?.alias ? `=${item.declaration.alias}` : ''}`))
      .toEqual(['participant:K=Klient', 'actor:U', 'participant:api-gw', 'participant:DB'])
    expect(sequence.messages.map(item => `${item.line}:${item.from}${item.arrow}${item.to}:${item.text}`))
      .toEqual(['3:K->>api-gw:Požadavek', '4:api-gw-->>K:Odpověď', '7:K-)api-gw:Ping'])
    expect(sequence.topEnd).toBe(3)
    expect(messageStyle('--x')).toEqual({ line: 'dotted', head: 'cross' })
    expect(readSequence('flowchart LR\n  A --> B')).toBeUndefined()
  })
})

describe('editing a message', () => {
  it('draws it another way, turns it round and renames it, each as one edit of its line', () => {
    const line = (next: string | undefined, index = 4) => next!.split('\n')[index]
    expect(line(restyleMessage(source, 0, { line: 'dotted' }), 3)).toBe('  K-->>api-gw: Požadavek')
    expect(line(restyleMessage(source, 1, { head: 'cross' }))).toBe('  api-gw--x+K: Odpověď')
    expect(line(reverseMessage(source, 0), 3)).toBe('  api-gw->>K: Požadavek')
    expect(line(renameMessage(source, 1, 'Data; #1'))).toBe('  api-gw-->>+K: Data#59; #35;1')
  })

  it('leaves a message the diagram depends on to the source: one switching an activation or making a participant', () => {
    // `+K` switches K's activation on: turned round, moved or removed it would leave Mermaid an unbalanced one.
    expect([reverseMessage(source, 1), moveMessage(source, 1, -1), removeMessage(source, 1)]).toEqual([undefined, undefined, undefined])
    const made = 'sequenceDiagram\n  A->>B: ahoj\n  create participant C\n  B->>C: vytvoř\n  C->>A: hotovo'
    expect([reverseMessage(made, 1), moveMessage(made, 1, -1), moveMessage(made, 0, 1), removeMessage(made, 1)]).toEqual([undefined, undefined, undefined, undefined])
    // A message added above the one that makes C goes above its `create` line, which that message has to follow.
    expect(addMessage(made, 'B', 'A', 1, 'Nová')!.source.split('\n').slice(2, 5)).toEqual(['  B->>A: Nová', '  create participant C', '  B->>C: vytvoř'])
    // C does not exist before it is made: a message to it there is refused.
    expect(addMessage(made, 'A', 'C', 0, 'Brzy')).toBeUndefined()
  })

  it('adds a message above another or after all, moves one across a block and removes one', () => {
    expect(addMessage(source, 'U', 'K', 1, 'Nová')).toEqual({ source: source.replace('  api-gw-->>', '  U->>K: Nová\n  api-gw-->>'), index: 1 })
    expect(addMessage(`${source}\n`, 'K', 'K', undefined, 'Sám')).toEqual({ source: `${source}\n  K->>K: Sám`, index: 3 })
    // Dropped past the edges of blocks (their opening, `else`, `end`) that lie between it and the message below, it goes above as many
    // of their lines: out of the block above its first message, into it below its last one.
    const blocks = 'sequenceDiagram\n  K->>S: a\n  loop Každou minutu\n    %% komentář\n    S->>K: b\n  end\n'
    expect(addMessage(blocks, 'K', 'S', 1, 'Nová', 1)!.source.split('\n').slice(2, 5)).toEqual(['  K->>S: Nová', '  loop Každou minutu', '    %% komentář'])
    expect(addMessage(blocks, 'K', 'S', 1, 'Nová', 0)!.source.split('\n').slice(3, 6)).toEqual(['    %% komentář', '    K->>S: Nová', '    S->>K: b'])
    expect(addMessage(blocks, 'K', 'S', undefined, 'Nová', 1)!.source.split('\n').slice(4)).toEqual(['    S->>K: b', '    K->>S: Nová', '  end'])
    expect(addMessage(blocks, 'K', 'S', undefined, 'Nová', 0)!.source.split('\n').slice(5)).toEqual(['  end', '  K->>S: Nová'])
    // Never further than the lines of blocks there are.
    expect(addMessage(blocks, 'K', 'S', 1, 'Nová', 5)!.source.split('\n')[2]).toBe('  K->>S: Nová')
    // Down past `end` leaves the loop (its index stays); past another message they change places; never up into the declarations.
    const down = moveMessage(source, 2, 1)!
    expect([down.source.split('\n').slice(6), down.index]).toEqual([['  loop Každou minutu', '  end', '    K-)api-gw: Ping'], 2])
    expect(moveMessage(source, 0, -1)).toBeUndefined()
    // Mermaid orders participants by their first appearance: when a moved message would swap A and B, as few as needed (A) are
    // declared first.
    expect(moveMessage('sequenceDiagram\n  A->>B: jedna\n  B->>A: dvě', 1, -1))
      .toEqual({ source: 'sequenceDiagram\n  participant A\n  B->>A: dvě\n  A->>B: jedna', index: 0 })
    expect(removeMessage(source, 0)!.split('\n')).not.toContain('  K->>api-gw: Požadavek')
  })
})

describe('editing a participant', () => {
  it('renames it and changes its kind on its declaration, declaring the ones before it so the order stays', () => {
    expect(renameParticipant(source, 'K', 'Zákazník')!.split('\n')[1]).toBe('  participant K as Zákazník')
    expect(renameParticipant(source, 'U', 'Uživatel')!.split('\n')[2]).toBe('  actor U as Uživatel')
    // api-gw is declared nowhere: it is declared after the others that come before it.
    expect(renameParticipant(source, 'api-gw', 'Brána')!.split('\n').slice(1, 4)).toEqual(['  participant K as Klient', '  actor U', '  participant api-gw as Brána'])
    expect(setParticipantKind(source, 'K', 'actor')!.split('\n')[1]).toBe('  actor K as Klient')
    // A later declaration is the one Mermaid draws: its alias changes.
    expect(renameParticipant('sequenceDiagram\n  A->>B: x\n  participant A as Staré', 'A', 'Nové')).toBe('sequenceDiagram\n  participant A\n  A->>B: x\n  participant A as Nové')
  })

  it('adds a participant after another and removes one with its messages and notes', () => {
    expect(addParticipant(source, 'K', 'Nový')).toEqual({ id: 'P5', source: source.replace('  participant K as Klient', '  participant K as Klient\n  participant P5 as Nový') })
    expect(removeParticipant(source, 'U')).toBe(source.replace('\n  actor U', ''))
    expect(removeParticipant(source, 'DB')).toBe(source.replace('\n  Note right of DB: Ověří', ''))
    // The others stay, in their order, even ones that appeared only in its messages.
    expect(removeParticipant('sequenceDiagram\n  A->>B: x\n  B->>C: y', 'B')).toBe('sequenceDiagram\n  participant A\n  participant C')
    // A note over two participants, and a message switching an activation (api-gw's `+K`), are left to the source.
    expect(removeParticipant('sequenceDiagram\n  A->>B: x\n  Note over A,B: oba', 'A')).toBeUndefined()
    expect(removeParticipant(source, 'api-gw')).toBeUndefined()
  })
})
