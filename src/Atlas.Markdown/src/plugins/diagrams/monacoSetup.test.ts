import { describe, expect, it } from 'vitest'
import { setupMermaidSource } from './monacoSetup'

/** The completion provider the setup registers, asked with a one-model stand-in for Monaco. */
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
  return (source: string) => {
    const lines = source.split('\n'), line = lines.length, column = lines.at(-1)!.length + 1
    const start = column - (/[\p{L}\p{N}_]*$/u.exec(lines.at(-1)!)?.[0].length ?? 0)
    const model = {
      getValue: () => source, getLineContent: (number: number) => lines[number - 1]!,
      getWordUntilPosition: () => ({ startColumn: start, endColumn: column }),
      getValueInRange: () => lines.at(-1)!.slice(start - 1),
    }
    return provider!.provideCompletionItems(model, { lineNumber: line, column }).suggestions.map(item => typeof item.label === 'string' ? item.label : item.label.label)
  }
}

describe('Mermaid completion', () => {
  it('offers statements at the start of a line and only nodes after an arrow', () => {
    const suggest = completion()
    // After an arrow a typed C is a node: no `class` to turn Enter into `X --> class`.
    expect(suggest('flowchart LR\n  A --> C\n  X --> C')).not.toContain('class')
    expect(suggest('flowchart LR\n  A --> C\n  cl')).toContain('class')
  })
})
