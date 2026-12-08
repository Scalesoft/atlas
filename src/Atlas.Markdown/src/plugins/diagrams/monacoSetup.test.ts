import { describe, expect, it, vi } from 'vitest'
import { setupMermaidSource } from './monacoSetup'

/** The completion provider the setup registers (once per page), asked with a one-model stand-in for Monaco. */
function completion() {
  let provider: { provideCompletionItems(model: unknown, position: unknown): { suggestions: { label: string | { label: string } }[] } } | undefined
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
  return { modelOf, ask, suggest: (source: string) => ask(modelOf(source)) }
}

describe('Mermaid completion', () => {
  const { modelOf, ask, suggest } = completion()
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
})
