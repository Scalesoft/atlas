// @vitest-environment jsdom
// The mindmap reading and every gesture's edit held against Mermaid's own model (its `db.getData()`, which needs no layout), on sources
// that use what a mindmap can say: every shape, bare text, icons and classes, comments, an indentation that is not even.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import { addBranch, moveBranch, readMindmap, removeBranch, renameBranch } from './mindmap'
import { shownText } from './textEdits'

type Data = { nodes: { id: string; label: string; level: number }[]; edges: { id: string; start: string; end: string }[] }
const shown = (text: unknown) => shownText(String(text ?? '')).replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/ﬂ°(\w+)¶ß/g, (_, name: string) => shownText(`#${name};`))
/** What Mermaid makes of a source: its nodes' texts in order, each with its parent's text, and its edges' ids. */
async function parsed(source: string) {
  const { db } = await (mermaid as unknown as { mermaidAPI: { getDiagramFromText(text: string): Promise<{ db: { getData(): Data } }> } }).mermaidAPI.getDiagramFromText(source)
  const data = db.getData(), text = new Map(data.nodes.map(node => [node.id, shown(node.label)]))
  const parent = new Map(data.edges.map(edge => [edge.end, edge.start]))
  return {
    tree: data.nodes.map(node => [text.get(node.id)!, parent.has(node.id) ? text.get(parent.get(node.id)!)! : null]),
    ids: data.nodes.map(node => node.id), edges: data.edges.map(edge => edge.id),
  }
}

const corpus: Record<string, string> = {
  shapes: 'mindmap\n  root((Atlas))\n    A[Hranatý]\n      B(Oblý)\n      C))Bum((\n    D)Mrak(\n      E{{Šestiúhelník}}\n    Holý text\n    F["`**Tučně**`"]',
  decorated: 'mindmap\n  %% komentář\n  Kořen\n    Jedna\n    ::icon(fa fa-book)\n    :::urgent\n    Dvě\n\n      Pod dvěma\n    Tři',
  uneven: 'mindmap\nroot\n   a\n      b\n   c\n     d\n       e',
}

beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await mermaid.parse('mindmap\n  root\n    a')
})

describe('the mindmap reading against Mermaid', () => {
  it.each(Object.entries(corpus))('reads the nodes and branches Mermaid reads, with the ids it draws them by (%s)', async (_, source) => {
    const reading = readMindmap(source)!, model = await parsed(source)
    expect(reading.nodes.map(node => [shownText(node.label), node.parent === undefined ? null : shownText(reading.nodes[node.parent]!.label)])).toEqual(model.tree)
    expect(reading.nodes.flatMap((node, index) => node.parent === undefined ? [] : [`edge_${node.parent}_${index}`]).sort()).toEqual([...model.edges].sort())
  })

  it('is no reading of another kind of diagram', () => {
    expect(readMindmap('flowchart LR\n  A --> B')).toBeUndefined()
  })
})

describe('every gesture\'s edit against Mermaid', () => {
  it.each(Object.entries(corpus))('leaves a source Mermaid reads, changed as the gesture says (%s)', async (_, source) => {
    const before = await parsed(source), reading = readMindmap(source)!
    let applied = 0
    const check = async (gesture: string, result: string | undefined, expected: (string | null)[][]) => {
      if (result === undefined) return
      applied++
      let after: Awaited<ReturnType<typeof parsed>>
      try { after = await parsed(result) } catch (failure) { throw new Error(`${gesture} wrote a source Mermaid refuses:\n${result}\n${String(failure)}`) }
      expect([...after.tree].sort(), `${gesture}:\n${result}`).toEqual([...expected].sort())
    }
    for (const [index, node] of reading.nodes.entries()) {
      const label = shownText(node.label)
      await check(`rename ${index}`, renameBranch(source, index, 'Nový: (text) [x]'), before.tree.map(([text, parent], i) => [i === index ? 'Nový: (text) [x]' : text!, parent === label && reading.nodes[i]!.parent === index ? 'Nový: (text) [x]' : parent]))
      await check(`add under ${index}`, addBranch(source, index, 'Nová')?.source, [...before.tree, ['Nová', label]])
      // A leaf goes; a node with branches under it is left to the source.
      const leaf = !reading.nodes.some(other => other.parent === index)
      const removed = removeBranch(source, index)
      expect(removed === undefined, `remove ${index}`).toBe(!leaf || node.parent === undefined)
      await check(`remove ${index}`, removed, before.tree.filter((_, i) => i !== index))
      // Moved under the first node or the last one, a branch takes all its own branches along.
      for (const target of [0, reading.nodes.length - 1]) {
        const moved = moveBranch(source, index, target)
        const under = (i: number): boolean => i === index || (reading.nodes[i]!.parent !== undefined && under(reading.nodes[i]!.parent!))
        if (node.parent === undefined || under(target)) { expect(moved, `move ${index} under ${target}`).toBeUndefined(); continue }
        await check(`move ${index} under ${target}`, moved, before.tree.map(([text, parent], i) => [text, i === index ? shownText(reading.nodes[target]!.label) : parent]))
      }
    }
    expect(applied).toBeGreaterThan(10)
  }, 30_000)

  it('writes a minimal change', () => {
    const source = corpus.shapes!
    expect(renameBranch(source, 1, 'Nový')!.split('\n')[2]).toBe('    A[Nový]')
    expect(renameBranch(source, 6, 'Nový')!.split('\n')[7]).toBe('    Holý text["Nový"]')
    expect(renameBranch(source, 1, 'a (b)')!.split('\n')[2]).toBe('    A["a (b)"]')
    expect(addBranch(source, 1, 'Nová')!.source.split('\n').slice(3, 6)).toEqual(['      B(Oblý)', '      C))Bum((', '      N1[Nová]'])
    expect(addBranch(source, 2, 'Nová')!).toEqual({ source: source.replace('      B(Oblý)', '      B(Oblý)\n        N1[Nová]'), id: '3' })
    // Under the node it already hangs from, or under one above it whose branch it ends: it stays before the next sibling.
    expect(moveBranch('mindmap\n  Root\n    A\n      X\n        B\n    C', 3, 1)).toBe('mindmap\n  Root\n    A\n      X\n      B\n    C')
    expect(moveBranch('mindmap\n  Root\n    A\n      B\n    C', 2, 1)).toBe('mindmap\n  Root\n    A\n      B\n    C')
    expect(moveBranch(source, 4, 2)!.split('\n').slice(2, 8)).toEqual(['    A[Hranatý]', '      B(Oblý)', '        D)Mrak(', '          E{{Šestiúhelník}}', '      C))Bum((', '    Holý text'])
  })
})
