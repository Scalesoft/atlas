import { describe, expect, it, vi } from 'vitest'
import { setupMermaidSource } from './monacoSetup'

/** The completion provider the setup registers (once per page), asked with a one-model stand-in for Monaco. */
function completion() {
  let provider: { triggerCharacters?: string[]; provideCompletionItems(model: unknown, position: unknown): { suggestions: { label: string | { label: string }; insertText?: string; command?: { id: string }; sortText?: string }[] } } | undefined
  class Range { constructor(public startLineNumber: number, public startColumn: number, public endLineNumber: number, public endColumn: number) {} }
  setupMermaidSource({
    Range,
    languages: {
      register() {}, setLanguageConfiguration() {}, setMonarchTokensProvider() {},
      registerCompletionItemProvider(_: string, given: typeof provider) { provider = given },
      CompletionItemKind: {}, CompletionItemInsertTextRule: {},
    },
  })
  /** A model holding `source` with the cursor at its end. */
  const modelOf = (source: string) => {
    const lines = source.split('\n'), line = lines.length, column = lines.at(-1)!.length + 1
    const start = column - (/[\p{L}\p{N}_]*$/u.exec(lines.at(-1)!)?.[0].length ?? 0)
    const model = {
      getVersionId: () => 1, getValue: vi.fn(() => source), getLineContent: (number: number) => lines[number - 1]!,
      getWordUntilPosition: () => ({ startColumn: start, endColumn: column }),
      getValueInRange: () => lines.at(-1)!.slice(start - 1),
    }
    return { model, position: { lineNumber: line, column } }
  }
  const ask = ({ model, position }: ReturnType<typeof modelOf>) =>
    provider!.provideCompletionItems(model, position).suggestions.map(item => typeof item.label === 'string' ? item.label : item.label.label)
  const inserts = (source: string) => provider!.provideCompletionItems(modelOf(source).model, modelOf(source).position).suggestions.map(item => item.insertText)
  const commands = (source: string) => provider!.provideCompletionItems(modelOf(source).model, modelOf(source).position).suggestions.map(item => item.command?.id)
  return { modelOf, ask, suggest: (source: string) => ask(modelOf(source)), inserts, commands, provider: () => provider!, triggers: () => provider!.triggerCharacters ?? [] }
}

describe('Mermaid completion', () => {
  const { modelOf, ask, suggest, inserts, commands, provider, triggers } = completion()
  it('offers statements at the start of a line and only nodes after an arrow', () => {
    // After an arrow a typed C is a node: no `class` to turn Enter into `X --> class`.
    expect(suggest('flowchart LR\n  A --> C\n  X --> C')).not.toContain('class')
    expect(suggest('flowchart LR\n  A --> C\n  cl')).toContain('class')
  })
  it('reads the whole source once per version of the model', () => {
    const typed = modelOf('flowchart LR\n  Alfa --> Beta\n  Al')
    expect(ask(typed)).toContain('Alfa')
    expect(ask(typed)).toContain('Alfa')
    expect(typed.model.getValue).toHaveBeenCalledTimes(1)
    typed.model.getVersionId = () => 2
    ask(typed)
    expect(typed.model.getValue).toHaveBeenCalledTimes(2)
  })

  it('offers the arrows of the diagram after a node and a space, a space being a trigger', () => {
    expect(triggers()).toContain(' ')
    const flowchart = suggest('flowchart LR\n  A --> B\n  D ')
    expect(flowchart).toEqual(expect.arrayContaining(['-->', '---', '-.->', '==>', '-->|text|']))
    expect(flowchart).not.toContain('class')
    expect(suggest('flowchart LR\n  D[Data] ')).toContain('-->')
    expect(suggest('sequenceDiagram\n  participant Alice\n  Alice ')).toEqual(expect.arrayContaining(['->>', '-->>', '-x', '-)']))
    expect(suggest('classDiagram\n  class Order\n  Order ')).toContain('<|--')
    // A chosen arrow opens the list again: the nodes it may go to come at once, not after the first letter.
    expect(new Set(commands('flowchart LR\n  A --> B\n  D '))).toEqual(new Set(['editor.action.triggerSuggest']))
    expect(new Set(commands('flowchart LR\n  A --> B\n  D -'))).toEqual(new Set(['editor.action.triggerSuggest']))
    // The commonest arrow first, as the list has them, not Monaco's alphabetical `---` before `-->`.
    const offered = provider().provideCompletionItems(modelOf('flowchart LR\n  D ').model, modelOf('flowchart LR\n  D ').position).suggestions
    const key = (item: (typeof offered)[number]) => item.sortText ?? (typeof item.label === 'string' ? item.label : item.label.label) // Monaco's order
    expect([...offered].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))[0]!.label).toBe('-->')
  })
  it('offers the nodes and participants of the source after an arrow, the one just made among them', () => {
    // D was made on the line before: it is offered at once.
    const after = suggest('flowchart LR\n  A[Start] --> B\n  D[Data]\n  A --> ')
    expect(after).toEqual(expect.arrayContaining(['A', 'B', 'D']))
    expect(after).not.toContain('class')
    expect(after).not.toContain('-->')
    expect(suggest('sequenceDiagram\n  participant Alice\n  actor Bob\n  Alice->>')).toEqual(expect.arrayContaining(['Alice', 'Bob']))
    expect(suggest('stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy\n  Busy --> ')).toEqual(expect.arrayContaining(['Idle', 'Busy']))
  })
  it("offers a node's shapes once its bracket is typed, never for a bare id (Enter ends the line), and the source's ids where a statement names one", () => {
    // A bare new id offers nothing to take Enter from it: the line ends as typed.
    expect(inserts('flowchart LR\n  A --> B\n  Dnew').filter(text => /[[({]/.test(text ?? ''))).toEqual([])
    expect(inserts('flowchart LR\n  A --> B\n  D[')).toEqual(expect.arrayContaining(['[${1:text}]', '[[${1:text}]]', '[(${1:text})]', '[/${1:text}/]']))
    expect(inserts('flowchart LR\n  A --> B\n  D(')).toEqual(expect.arrayContaining(['(${1:text})', '((${1:text}))', '([${1:text}])']))
    expect(inserts('flowchart LR\n  A --> B\n  D{')).toEqual(expect.arrayContaining(['{${1:text}}', '{{${1:text}}}']))
    expect(inserts('flowchart LR\n  A --> B\n  A --> D(')).toContain('((${1:text}))')
    expect(suggest('flowchart LR\n  A[Start] --> B\n  style ')).toEqual(expect.arrayContaining(['A', 'B']))
    expect(suggest('flowchart LR\n  A[Start] --> B\n  class ')).toEqual(expect.arrayContaining(['A', 'B']))
    const sequence = suggest('sequenceDiagram\n  participant Alice\n  participant Bob\n  note over ')
    expect(sequence).toEqual(expect.arrayContaining(['Alice', 'Bob']))
    expect(sequence).not.toContain('loop')
  })
})
