// @vitest-environment jsdom
// An ER diagram's handles on a drawing marked as Mermaid 12.3 marks it (ids as `<render>-entity-<name>-<order>` and
// `id_entity-<from>-<order>_entity-<to>-<order>_<n>`).
import { afterEach, describe, expect, it } from 'vitest'
import { dblclick, erDrawing, key, mount, press } from './handlesTestKit'

afterEach(() => { document.body.replaceChildren() })

const source = 'erDiagram\n  ZAKAZNIK["Zákazník"] {\n    string jmeno\n  }\n  ZAKAZNIK ||--o{ OBJEDNAVKA : dělá\n  OBJEDNAVKA ||--|{ POLOZKA : "obsahuje"'
const entities = ['ZAKAZNIK', 'OBJEDNAVKA', 'POLOZKA'], relations = ['id_entity-ZAKAZNIK-0_entity-OBJEDNAVKA-1_0', 'id_entity-OBJEDNAVKA-1_entity-POLOZKA-2_1']
const editor = (initial = source) => mount(initial, erDrawing(entities, relations))
const lines = (text: string) => text.split('\n')

describe('an ER diagram in the open editor', () => {
  it('offers its entities, then its relationships, to Tab, each named for a screen reader', () => {
    const { stage } = editor()
    expect([...stage.querySelectorAll('[tabindex="0"]')].map(element => element.getAttribute('aria-label'))).toEqual([
      'Entita Zákazník', 'Entita OBJEDNAVKA', 'Entita POLOZKA', 'Vztah Zákazník → OBJEDNAVKA, dělá', 'Vztah OBJEDNAVKA → POLOZKA, obsahuje',
    ])
  })

  it('renames an entity by its alias and a relationship by its role', () => {
    const { node, hit, field, written, redraw } = editor()
    dblclick(node('OBJEDNAVKA')); field().value = 'Objednávka'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).slice(4)).toEqual(['  ZAKAZNIK ||--o{ OBJEDNAVKA : dělá', '  OBJEDNAVKA["Objednávka"]', '  OBJEDNAVKA ||--|{ POLOZKA : "obsahuje"'])
    redraw(erDrawing(entities, relations))
    dblclick(hit(1)); field().value = 'má v sobě'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).at(-1)).toBe('  OBJEDNAVKA ||--|{ POLOZKA : "má v sobě"')
  })

  it('adds an entity after another with `+`, related to it, and removes one with its relationships', () => {
    const { node, written } = editor()
    key(node('POLOZKA'), { key: '+' })
    expect(lines(written.at(-1)!).slice(-2)).toEqual(['  N4["Nová"]', '  POLOZKA ||--o{ N4 : ""'])
    const removed = editor()
    key(removed.node('ZAKAZNIK'), { key: 'Delete' })
    expect(removed.written.at(-1)).toBe('erDiagram\n  OBJEDNAVKA ||--|{ POLOZKA : "obsahuje"')
  })

  it('draws a relationship from an entity to another by a drag and asks for its role at once', () => {
    const { node, port, pointerOver, over, field, written, redraw } = editor()
    pointerOver(node('POLOZKA'))
    press(port('right'), 'pointerdown', { clientX: 10, clientY: 10 })
    over(node('ZAKAZNIK')); press(port('right'), 'pointermove', { clientX: 60, clientY: 60 }); press(port('right'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(lines(written.at(-1)!).at(-1)).toBe('  POLOZKA ||--o{ ZAKAZNIK : ""')
    // Once drawn, its role opens for typing.
    redraw(erDrawing(entities, [...relations, 'id_entity-POLOZKA-2_entity-ZAKAZNIK-0_2']))
    expect(field().hasAttribute('data-shown')).toBe(true)
    field().value = 'patří'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).at(-1)).toBe('  POLOZKA ||--o{ ZAKAZNIK : patří')
  })
})
