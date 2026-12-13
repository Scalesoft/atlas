// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachDiagramHandles } from './diagramHandles'

afterEach(() => { document.body.replaceChildren() })

const place = (element: Element, x: number, y: number, width = 0, height = 0) => { element.getBoundingClientRect = () => new DOMRect(x, y, width, height) }

/**
 * A sequence diagram drawn as Mermaid 12.3 writes it: each participant's group (its lifeline and its box) moved to the front, so they
 * come in the opposite order, then the messages `[data-et=message]` after their texts in source order. Lifeline i stands at
 * x = 100 (i + 1), message i at y = 100 (i + 1).
 */
function drawn(participants: string[], messages: string[]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.innerHTML = [...participants].reverse().map(id => `<g><line data-et="life-line" data-id="${id}"/><g data-et="participant" data-id="${id}"><rect class="actor actor-top" name="${id}"/><text class="actor actor-box">${id}</text></g></g>`).join('')
    + messages.map((text, index) => `<text class="messageText">${text}</text><line data-et="message" data-id="i${index}" x1="0" y1="0" x2="1" y2="0"/>`).join('')
  participants.forEach((id, index) => {
    place(svg.querySelector(`[data-et=life-line][data-id="${id}"]`)!, 100 * (index + 1), 0, 0, 600)
    place(svg.querySelector(`[data-et=participant][data-id="${id}"]`)!, 100 * (index + 1) - 40, 0, 80, 40)
  })
  svg.querySelectorAll('[data-et=message]').forEach((line, index) => place(line, 100, 100 * (index + 1), 200, 0))
  return svg
}

function editor(initial: string, participants: string[], messages: string[]) {
  const room = document.createElement('div'); place(room, 0, 0, 1000, 1000); document.body.append(room)
  const element = document.createElement('div'); room.append(element)
  const root = element.attachShadow({ mode: 'open' })
  const stage = document.createElement('div'); stage.className = 'stage'; root.append(stage)
  stage.append(drawn(participants, messages))
  let source = initial
  const said: (string | undefined)[] = [], written: string[] = []
  const handles = attachDiagramHandles({ root, stage, doc: document, active: () => true, source: () => source, write: next => { written.push(next); source = next }, status: text => said.push(text) })
  handles.refresh(source)
  const shadow = (selector: string) => root.querySelector<HTMLElement>(selector)!
  const bar = (part: string) => shadow(`.bar[data-for=${part}]`)
  const button = (part: string, label: string) => bar(part).querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
  /** A participant's own target (Tab, keys) and its drawn box (the pointer). */
  const participant = (id: string) => stage.querySelector<SVGElement>(`.md-participant-hit[data-id="${id}"]`)!
  const box = (id: string) => stage.querySelector<SVGGElement>(`[data-et=participant][data-id="${id}"]`)!
  const hits = () => [...stage.querySelectorAll<SVGElement>('.md-sequence-hits > .md-edge-hit')]
  const field = () => shadow('.rename') as HTMLInputElement
  /** Mermaid draws the source as it is now and the handles prepare the new drawing. */
  /** Mermaid draws the source as it is now and the handles prepare the new drawing (`leaving`: as the runtime, the old one fades out beside it, the keyboard maybe still on a part of it). */
  const redraw = (nextParticipants: string[], nextMessages: string[], leaving = false) => {
    const old = stage.querySelector('svg')!
    if (!leaving) { old.replaceWith(drawn(nextParticipants, nextMessages)); handles.refresh(source); return }
    old.setAttribute('data-leaving', ''); stage.append(drawn(nextParticipants, nextMessages)); handles.refresh(source); old.remove()
  }
  /** The source changes (typed beside the drawing, a colleague's edit) before Mermaid has drawn it: the drawing shows the old one. */
  const change = (next: string) => { source = next }
  /** The message point under a participant, after the pointer came over its box. */
  const start = (id: string) => {
    box(id).dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const point = shadow('.port[data-for=message]') as HTMLButtonElement
    point.setPointerCapture = vi.fn(); point.hasPointerCapture = () => false
    return point
  }
  return { root, stage, said, written, shadow, bar, button, participant, box, hits, field, redraw, change, start, source: () => source }
}
const press = (target: Element, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, bubbles: true, composed: true, ...init }))
const key = (target: Element, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init }))
const dblclick = (target: Element) => target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))

const source = 'sequenceDiagram\n  participant K as Klient\n  K->>S: Požadavek\n  S-->>K: Odpověď'
const inSource = {
  participant: 'Tohle u účastníka udělejte ve zdroji: je v poznámce s dalšími, zapíná aktivaci, vzniká nebo zaniká v průběhu, změnilo by se pořadí účastníků, nebo má zdroj řádek, kterému náhled nerozumí.',
  message: 'Tohle u zprávy udělejte ve zdroji: zapíná nebo vypíná aktivaci, vytváří či ruší účastníka, změnilo by se pořadí účastníků, nebo má zdroj řádek, kterému náhled nerozumí.',
}

describe('a sequence diagram in the open editor', () => {
  it('offers its participants in the order they are drawn, and then its messages, to Tab, each named for a screen reader', () => {
    const { stage } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    // Mermaid writes S before K; Tab follows the drawing: K, S, then the messages.
    expect([...stage.querySelectorAll('[tabindex="0"]')].map(element => element.getAttribute('aria-label')))
      .toEqual(['Účastník Klient', 'Účastník S', 'Zpráva Klient → S: Požadavek', 'Zpráva S → Klient: Odpověď'])
  })

  it('offers no message when the drawing has another number of them than the source, rather than the wrong one', () => {
    const { hits, participant } = editor(source, ['K', 'S'], ['Požadavek'])
    expect([hits(), participant('K').getAttribute('tabindex')]).toEqual([[], '0'])
  })

  it('selects a message by its text and draws it another way, turns it round, moves it and removes it once', () => {
    const { stage, bar, button, hits, written, redraw } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    press(stage.querySelectorAll('text.messageText')[1]!, 'pointerdown')
    expect(bar('message').hasAttribute('data-shown')).toBe(true)
    expect(['Plná čára', 'Čárkovaná čára (odpověď)', 'Se šipkou', 'Posunout výš', 'Posunout níž']
      .map(label => [button('message', label).getAttribute('aria-pressed'), button('message', label).disabled])).toEqual([
      ['false', false], ['true', false], ['true', false], [null, false], [null, true]])
    // Each change comes back as a new drawing, which selects the message again.
    button('message', 'Plná čára').click()
    expect(written.at(-1)!.split('\n')[3]).toBe('  S->>K: Odpověď')
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    expect(bar('message').hasAttribute('data-shown')).toBe(true)
    button('message', 'Obrátit směr').click()
    expect(written.at(-1)!.split('\n')[3]).toBe('  K->>S: Odpověď')
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    key(hits()[1]!, { key: 'ArrowUp', altKey: true })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Odpověď', '  K->>S: Požadavek'])
    redraw(['K', 'S'], ['Odpověď', 'Požadavek'])
    key(hits()[0]!, { key: 'ArrowDown', altKey: true })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Požadavek', '  K->>S: Odpověď'])
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    // Delete twice before the new drawing comes: the second press finds no message to remove.
    const first = hits()[0]!
    key(first, { key: 'Delete' }); key(first, { key: 'Delete' })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Odpověď'])
    expect(written).toHaveLength(5)
  })

  it('leaves a message switching an activation to the source: its bar says so, and Delete writes nothing', () => {
    const { stage, button, hits, written, said } = editor('sequenceDiagram\n  K->>+S: Požadavek\n  S-->>-K: Odpověď', ['K', 'S'], ['Požadavek', 'Odpověď'])
    press(stage.querySelectorAll('text.messageText')[0]!, 'pointerdown')
    expect(['Obrátit směr', 'Posunout níž', 'Smazat zprávu'].map(label => button('message', label).disabled)).toEqual([true, true, true])
    expect(button('message', 'Smazat zprávu').title).toBe(inSource.message)
    key(hits()[0]!, { key: 'Delete' })
    expect([written, said.at(-1)]).toEqual([[], inSource.message])
  })

  it('names a message with the characters the drawing shows, so a second rename keeps them', () => {
    const { hits, field, written, redraw } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    dblclick(hits()[0]!)
    field().value = 'Data; #1'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n')[2]).toBe('  K->>S: Data#59; #35;1')
    redraw(['K', 'S'], ['Data; #1', 'Odpověď'])
    dblclick(hits()[0]!)
    expect(field().value).toBe('Data; #1')
    field().value = 'Data; #1!'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n')[2]).toBe('  K->>S: Data#59; #35;1!')
  })

  it('finds a message again in a source that changed before the drawing did, or writes nothing', () => {
    const { stage, button, hits, written, said, change, field, redraw } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    // A colleague adds a message above: the drawn second message is the third one now, found by its sender, receiver and text.
    change(source.replace('  K->>S: Požadavek', '  K->>S: Ping\n  K->>S: Požadavek'))
    press(stage.querySelectorAll('text.messageText')[1]!, 'pointerdown')
    button('message', 'Plná čára').click()
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Ping', '  K->>S: Požadavek', '  S->>K: Odpověď'])
    // The drawing that comes of it has the three; a message's text is renamed as the source has it when the name is written, after another
    // change meanwhile (the message the colleague's Ping came in above is the third one in the drawing and the second in the source).
    redraw(['K', 'S'], ['Ping', 'Požadavek', 'Odpověď'])
    dblclick(hits()[2]!)
    change(written.at(-1)!.replace('  K->>S: Ping\n', ''))
    field().value = 'Data'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Požadavek', '  S->>K: Data'])
    // The message's text changed in the source: no message is the one drawn, nothing is written and the hint line says why.
    change(written.at(-1)!.replace('Data', 'Jiná data'))
    const count = written.length
    key(hits()[2]!, { key: 'Delete' })
    expect([written.length, said.at(-1)]).toEqual([count, 'Tato část diagramu se mezitím změnila ve zdroji nebo u kolegy; nic se nezapsalo. Vyberte ji znovu.'])
  })

  it('tells a message from a twin of another line style, so a colleague\'s message above it does not take its place', () => {
    const twins = 'sequenceDiagram\n  K->>S: ok\n  K-->>S: ok'
    const { stage, hits, written, change } = editor(twins, ['K', 'S'], ['ok', 'ok'])
    press(stage.querySelectorAll('text.messageText')[1]!, 'pointerdown')
    // A solid twin comes in above the dotted one the reader selected: by place alone the middle one would be it.
    change('sequenceDiagram\n  K->>S: ok\n  K->>S: ok\n  K-->>S: ok')
    key(hits()[1]!, { key: 'Delete' })
    expect(written.at(-1)).toBe('sequenceDiagram\n  K->>S: ok\n  K->>S: ok')
  })

  it('puts a message\'s bar beside the message, never over it (a second click of a double click would land on the bar)', () => {
    const { root, stage, bar } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    // Across it is 360 × 36; upright 36 × 330.
    const upright = () => bar('message').hasAttribute('data-upright')
    Object.defineProperty(bar('message'), 'offsetWidth', { get: () => upright() ? 36 : 360 })
    Object.defineProperty(bar('message'), 'offsetHeight', { get: () => upright() ? 330 : 36 })
    const left = () => parseFloat(bar('message').style.left)
    const [text, line] = [stage.querySelectorAll('text.messageText')[0]!, stage.querySelectorAll('[data-et=message]')[0]!]
    place(text, 150, 70, 100, 20)
    press(text, 'pointerdown')
    // Room on the right of the message (it ends at x 300 in a room 1000 wide): the bar starts past its end.
    expect([bar('message').dataset.beside, left() > 300]).toEqual(['right', true])
    // Near the right edge it ends before the message starts (it is drawn to the left of its place).
    press(stage, 'pointerdown')
    place(line, 600, 100, 200, 0); place(text, 650, 70, 100, 20)
    press(text, 'pointerdown')
    expect([bar('message').dataset.beside, left() < 600]).toEqual(['left', true])
    // A narrow diagram (a room 500 wide, no room across on either side): upright in the margin outside the drawing (x 60–400), at
    // the message's height, covering no participant.
    press(stage, 'pointerdown')
    place((root.host as HTMLElement).parentElement!, 0, 0, 500, 1000); place(stage.querySelector('svg')!, 60, 0, 340, 600)
    place(line, 100, 300, 200, 0); place(text, 150, 270, 100, 20)
    press(text, 'pointerdown')
    expect([bar('message').dataset.beside, upright(), left() > 400, bar('message').style.top]).toEqual(['right', true, true, '285px'])
  })

  it('renames a participant by its alias, draws it as a figure, adds one after it and removes one, its neighbour keeping the keyboard', () => {
    const { box, participant, field, button, written, redraw, root } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    dblclick(box('K'))
    expect(field().value).toBe('Klient')
    field().value = 'Zákazník'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n')[1]).toBe('  participant K as Zákazník')
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    press(box('S'), 'pointerdown')
    button('participant', 'Aktér (postava)').click()
    expect(written.at(-1)!.split('\n').slice(1, 3)).toEqual(['  participant K as Zákazník', '  actor S'])
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    // `+` on a participant adds one after it and opens its name in the drawing that comes of it.
    key(participant('K'), { key: '+' })
    expect(written.at(-1)!.split('\n').slice(1, 3)).toEqual(['  participant K as Zákazník', '  participant P3 as Nový'])
    redraw(['K', 'P3', 'S'], ['Požadavek', 'Odpověď'])
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, 'Nový'])
    key(field(), { key: 'Escape' })
    participant('P3').focus(); key(participant('P3'), { key: 'Delete' })
    expect(written.at(-1)!.split('\n').slice(1, 3)).toEqual(['  participant K as Zákazník', '  actor S'])
    redraw(['K', 'S'], ['Požadavek', 'Odpověď'])
    expect(root.activeElement).toBe(participant('S'))
  })

  it('leaves to the source a participant named with others in a note, saying why', () => {
    const { participant, written, said } = editor(`${source}\n  Note over K,S: oba`, ['K', 'S'], ['Požadavek', 'Odpověď'])
    key(participant('S'), { key: 'Delete' })
    expect([written, said.at(-1)]).toEqual([[], inSource.participant])
  })

  it('adds a message by a drag to another participant at the height it is dropped, opens its text and keeps the keyboard on it', () => {
    const { box, field, written, redraw, start, source: current, root, hits, participant } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    // The pointer selected S first (a click): the keyboard is on it in the drawing that leaves when the message is drawn.
    participant('S').focus()
    const point = start('S')
    press(point, 'pointerdown', { clientX: 200, clientY: 40 })
    // Between the two messages (y 100 and 200), at K's lifeline (x 100): above the second message.
    press(point, 'pointermove', { clientX: 110, clientY: 150 })
    expect(box('K').hasAttribute('data-drop-target')).toBe(true)
    press(point, 'pointerup', { clientX: 110, clientY: 150 })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Požadavek', '  S->>K: Zpráva', '  S-->>K: Odpověď'])
    // The new drawing has the message: its text opens for typing.
    redraw(['K', 'S'], ['Požadavek', 'Zpráva', 'Odpověď'], true)
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, 'Zpráva'])
    expect(current()).toBe(written.at(-1))
    // Named with Enter, the message keeps the keyboard in its new drawing (Ctrl+Z, Delete), as a node does.
    field().value = 'Ověření'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n')[3]).toBe('  S->>K: Ověření')
    redraw(['K', 'S'], ['Požadavek', 'Ověření', 'Odpověď'])
    expect(root.activeElement).toBe(hits()[1])
  })

  it('names the message it added even when a colleague\'s message came in above it before the drawing', () => {
    const { field, written, redraw, start, change } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    const point = start('S')
    press(point, 'pointerdown', { clientX: 200, clientY: 40 }); press(point, 'pointermove', { clientX: 110, clientY: 150 }); press(point, 'pointerup', { clientX: 110, clientY: 150 })
    // The drawing that comes has a colleague's message first: the new one is the third, not the second.
    change(written.at(-1)!.replace('  K->>S: Požadavek', '  K->>S: Ping\n  K->>S: Požadavek'))
    redraw(['K', 'S'], ['Ping', 'Požadavek', 'Zpráva', 'Odpověď'])
    field().value = 'Ověření'; key(field(), { key: 'Enter' })
    expect(written.at(-1)!.split('\n').slice(2)).toEqual(['  K->>S: Ping', '  K->>S: Požadavek', '  S->>K: Ověření', '  S-->>K: Odpověď'])
  })

  it('offers no message of a source it cannot follow, even when the drawing has as many as it read', () => {
    // Mermaid reads `jedna` and `dvě` from the first line, which this reading skips: its one message is not the drawing's first.
    const { hits, participant } = editor('sequenceDiagram\n  K->>S: jedna; S->>K: dvě\n  K->>S: tři', ['K', 'S'], ['jedna'])
    expect([hits(), participant('K').getAttribute('tabindex')]).toEqual([[], '0'])
  })

  it('adds a message to the participant itself when dropped back at its own lifeline, below all others; Esc ends a drag', () => {
    const { written, start, said } = editor(source, ['K', 'S'], ['Požadavek', 'Odpověď'])
    let point = start('K')
    press(point, 'pointerdown', { clientX: 100, clientY: 40 })
    press(point, 'pointermove', { clientX: 120, clientY: 400 })
    press(point, 'pointerup', { clientX: 120, clientY: 400 })
    expect(written.at(-1)).toBe(`${source}\n  K->>K: Zpráva`)
    point = start('K')
    press(point, 'pointerdown', { clientX: 100, clientY: 40 })
    press(point, 'pointermove', { clientX: 200, clientY: 400 })
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    press(point, 'pointerup', { clientX: 200, clientY: 400 })
    expect([written.length, said.at(-1)]).toEqual([1, undefined])
  })

  it('adds a message on the side of a block\'s edge it is dropped on: above its opening out of it, above its end into it', () => {
    const looped = 'sequenceDiagram\n  K->>S: Požadavek\n  loop Každou minutu\n    S-->>K: Odpověď\n  end'
    const drop = (y: number) => {
      const kit = editor(looped, ['K', 'S'], ['Požadavek', 'Odpověď'])
      // Mermaid draws the loop's four lines in a control structure (top at 160, bottom at 240) and a `rect` as a background rectangle.
      const svg = kit.stage.querySelector('svg')!
      svg.insertAdjacentHTML('beforeend', '<g data-et="control-structure"><line class="loopLine" y1="160" y2="160"/><line class="loopLine" y1="0" y2="1"/><line class="loopLine" y1="240" y2="240"/></g>')
      const [top, side, bottom] = svg.querySelectorAll('.loopLine')
      place(top!, 50, 160, 300, 0); place(side!, 350, 160, 0, 80); place(bottom!, 50, 240, 300, 0)
      const point = kit.start('S')
      press(point, 'pointerdown', { clientX: 200, clientY: 40 }); press(point, 'pointermove', { clientX: 110, clientY: y }); press(point, 'pointerup', { clientX: 110, clientY: y })
      return kit.written.at(-1)!.split('\n').slice(2)
    }
    expect(drop(130)).toEqual(['  S->>K: Zpráva', '  loop Každou minutu', '    S-->>K: Odpověď', '  end'])
    expect(drop(180)).toEqual(['  loop Každou minutu', '    S->>K: Zpráva', '    S-->>K: Odpověď', '  end'])
    expect(drop(220)).toEqual(['  loop Každou minutu', '    S-->>K: Odpověď', '    S->>K: Zpráva', '  end'])
    expect(drop(300)).toEqual(['  loop Každou minutu', '    S-->>K: Odpověď', '  end', '  S->>K: Zpráva'])
  })

  it('adds no message among messages the drawing cannot match to the source, saying why; at the end it still can', () => {
    const { written, start, said } = editor(source, ['K', 'S'], ['Požadavek'])
    let point = start('S')
    press(point, 'pointerdown', { clientX: 200, clientY: 40 }); press(point, 'pointermove', { clientX: 110, clientY: 50 }); press(point, 'pointerup', { clientX: 110, clientY: 50 })
    expect([written, said.at(-1)]).toEqual([[], 'Zprávy tohoto diagramu náhled ke zdroji nepřiřadí; mezi ně zprávu přidejte ve zdroji (na konec ji tažením přidat jde).'])
    point = start('S')
    press(point, 'pointerdown', { clientX: 200, clientY: 40 }); press(point, 'pointermove', { clientX: 110, clientY: 500 }); press(point, 'pointerup', { clientX: 110, clientY: 500 })
    expect(written.at(-1)).toBe(`${source}\n  S->>K: Zpráva`)
  })
})

describe('moving the end of a message to another participant', () => {
  const three = 'sequenceDiagram\n  participant K\n  participant S\n  participant D\n  K->>S: Požadavek\n  S-->>K: Odpověď'
  const grip = (kit: ReturnType<typeof editor>, end: 'from' | 'to') => {
    const element = kit.shadow(`.grip[data-end=${end}]`) as HTMLButtonElement
    element.setPointerCapture = vi.fn(); element.hasPointerCapture = () => false
    return element
  }
  const selected = (initial = three, participants = ['K', 'S', 'D'], messages = ['Požadavek', 'Odpověď']) => {
    const kit = editor(initial, participants, messages)
    press(kit.stage.querySelectorAll('text.messageText')[0]!, 'pointerdown')
    return kit
  }

  it('shows a grip on each end, dragged to another lifeline, which one write moves; level with the message, nearest lifeline', () => {
    const kit = selected()
    expect(['from', 'to'].map(end => kit.shadow(`.grip[data-end=${end}]`).hasAttribute('data-shown'))).toEqual([true, true])
    const end = grip(kit, 'to')
    press(end, 'pointerdown', { clientX: 200, clientY: 100 })
    press(end, 'pointermove', { clientX: 290, clientY: 130 })
    // Every participant is outlined, the one nearest to the pointer lights up and the hint line says what a release does.
    expect([['K', 'S', 'D'].map(id => kit.box(id).hasAttribute('data-drop')), kit.box('D').hasAttribute('data-drop-target'), kit.said.at(-1)])
      .toEqual([[true, true, true], true, 'Puštěním přesunete konec na „D“.'])
    press(end, 'pointerup', { clientX: 290, clientY: 130 })
    expect(kit.written).toEqual([three.replace('K->>S: Požadavek', 'K->>D: Požadavek')])
    // The new drawing selects the same message again.
    kit.redraw(['K', 'S', 'D'], ['Požadavek', 'Odpověď'])
    expect(kit.bar('message').hasAttribute('data-shown')).toBe(true)
  })

  it('makes a message to the participant itself when an end is dropped on the lifeline of the other end', () => {
    const kit = selected()
    const start = grip(kit, 'from')
    press(start, 'pointerdown', { clientX: 100, clientY: 100 }); press(start, 'pointermove', { clientX: 190, clientY: 100 }); press(start, 'pointerup', { clientX: 190, clientY: 100 })
    expect(kit.written).toEqual([three.replace('K->>S: Požadavek', 'S->>S: Požadavek')])
  })

  it('keeps the participants in the order Mermaid draws them, declaring those a moved message would reorder', () => {
    const kit = selected('sequenceDiagram\n  K->>S: a\n  S->>D: b', ['K', 'S', 'D'], ['a', 'b'])
    const end = grip(kit, 'to')
    press(end, 'pointerdown', { clientX: 200, clientY: 100 }); press(end, 'pointermove', { clientX: 300, clientY: 100 }); press(end, 'pointerup', { clientX: 300, clientY: 100 })
    expect(kit.written).toEqual(['sequenceDiagram\n  participant K\n  participant S\n  K->>D: a\n  S->>D: b'])
  })

  it('leaves a message that switches an activation to the source: no grips, its choices off and saying why', () => {
    const kit = selected('sequenceDiagram\n  participant K\n  participant S\n  participant D\n  K->>+S: Požadavek\n  S-->>-K: Odpověď')
    expect(['from', 'to'].map(end => kit.shadow(`.grip[data-end=${end}]`).hasAttribute('data-shown'))).toEqual([false, false])
    expect(['Přesunout začátek jinam', 'Přesunout konec jinam'].map(label => [kit.button('message', label).disabled, kit.button('message', label).title === inSource.message])).toEqual([[true, true], [true, true]])
  })

  it('refuses a participant that is made later or an end that would break a participant\'s lifetime, saying why', () => {
    const lifecycle = 'sequenceDiagram\n  K->>S: a\n  create participant D\n  S->>D: b\n  D->>K: c'
    const kit = selected(lifecycle, ['K', 'S', 'D'], ['a', 'b', 'c'])
    const end = grip(kit, 'to')
    press(end, 'pointerdown', { clientX: 200, clientY: 100 }); press(end, 'pointermove', { clientX: 300, clientY: 100 }); press(end, 'pointerup', { clientX: 300, clientY: 100 })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], inSource.message])
  })

  it('moves an end chosen with the keyboard from the bar: the participants take the focus, Tab goes on, Enter moves it', () => {
    const kit = selected()
    kit.button('message', 'Přesunout konec jinam').click()
    // It starts on the participant the end is on now; the message stays selected while the keyboard is on the participants.
    expect([kit.root.activeElement, kit.said.at(-1), kit.box('D').hasAttribute('data-drop')]).toEqual([kit.participant('S'), 'Enter přesune konec na „S“; Tab vybere další, Esc zruší.', true])
    key(kit.participant('S'), { key: 'Tab' })
    expect([kit.root.activeElement, kit.bar('message').hasAttribute('data-shown')]).toEqual([kit.participant('D'), true])
    key(kit.participant('D'), { key: 'Enter' })
    expect(kit.written).toEqual([three.replace('K->>S: Požadavek', 'K->>D: Požadavek')])
    expect(kit.box('D').hasAttribute('data-drop')).toBe(false)
  })

  it('leaves Delete, F2 and + to the choice: none acts on the participant the keyboard is on while an end is chosen', () => {
    const kit = selected()
    kit.button('message', 'Přesunout konec jinam').click()
    expect(kit.root.activeElement).toBe(kit.participant('S'))
    for (const name of ['Delete', 'Backspace', 'F2', '+']) key(kit.participant('S'), { key: name })
    expect([kit.written, kit.field().hasAttribute('data-shown'), kit.box('D').hasAttribute('data-drop')]).toEqual([[], false, true])
  })

  it('puts the keyboard back on the message whose end it moved with the keyboard', () => {
    const kit = selected()
    kit.button('message', 'Přesunout konec jinam').click()
    key(kit.participant('S'), { key: 'Tab' }); key(kit.participant('D'), { key: 'Enter' })
    expect(kit.written).toHaveLength(1)
    // The new drawing replaces the old one, whose message the keyboard was on: the message is the same one by its place, though not by its ends.
    kit.redraw(['K', 'S', 'D'], ['Požadavek', 'Odpověď'])
    expect([kit.root.activeElement, kit.bar('message').hasAttribute('data-shown')]).toEqual([kit.hits()[0], true])
  })

  it('writes nothing for a message a colleague changed while its end is dragged, and says so', () => {
    const kit = selected()
    const end = grip(kit, 'to')
    press(end, 'pointerdown', { clientX: 200, clientY: 100 }); press(end, 'pointermove', { clientX: 300, clientY: 100 })
    kit.change(three.replace('Požadavek', 'Jiný požadavek'))
    press(end, 'pointerup', { clientX: 300, clientY: 100 })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], 'Tato část diagramu se mezitím změnila ve zdroji nebo u kolegy; nic se nezapsalo. Vyberte ji znovu.'])
  })

  it('closes a name whose message is no longer the one drawn when the new drawing comes, writing nothing', () => {
    const kit = editor(`${three}\n  K->>S: Třetí`, ['K', 'S', 'D'], ['Požadavek', 'Odpověď', 'Třetí'])
    dblclick(kit.hits()[1]!)
    expect(kit.field().hasAttribute('data-shown')).toBe(true)
    kit.field().value = 'Zmeškaná'
    // A colleague removed that message; in the drawing that comes the third one takes its number, so the number alone would still name a message.
    kit.change(`${three.replace('\n  S-->>K: Odpověď', '')}\n  K->>S: Třetí`)
    kit.redraw(['K', 'S', 'D'], ['Požadavek', 'Třetí'])
    expect([kit.field().hasAttribute('data-shown'), kit.written]).toEqual([false, []])
  })
})
