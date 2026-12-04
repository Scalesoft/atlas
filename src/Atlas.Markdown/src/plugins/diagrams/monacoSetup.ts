// Mermaid in the shared source editor (`@atlas/markdown/source`): grammar and completion. A small lazy chunk of its own,
// imported only from the diagram runtime when a source panel opens; Monaco itself is the chunk every source view shares.
// Everything runs in the main thread: a source has at most 20 000 characters (docs/diagrams-5.4-analysis.md § 4.4).
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { diagramStarters } from './index'
import { readFlowchart } from './flowchart'
import { diagramsStrings } from './runtimeStrings'

const types = ['flowchart', 'graph', 'sequenceDiagram', 'classDiagram', 'classDiagram-v2', 'stateDiagram', 'stateDiagram-v2', 'erDiagram',
  'gantt', 'journey', 'gitGraph', 'mindmap', 'timeline', 'quadrantChart', 'requirementDiagram', 'pie', 'sankey-beta', 'xychart-beta',
  'block-beta', 'packet-beta', 'architecture-beta', 'kanban', 'radar-beta', 'treemap-beta', 'C4Context', 'C4Container', 'C4Component']
const directions = ['TB', 'TD', 'BT', 'RL', 'LR']
// Statements of each kind of diagram a reader types most; the first word of the header picks the list.
const keywords: Record<string, readonly string[]> = {
  flowchart: ['subgraph', 'end', 'direction', 'classDef', 'class', 'style', 'linkStyle'],
  sequenceDiagram: ['participant', 'actor', 'loop', 'alt', 'else', 'opt', 'par', 'and', 'critical', 'break', 'rect', 'note over', 'note left of', 'note right of', 'activate', 'deactivate', 'autonumber', 'end'],
  classDiagram: ['class', 'namespace', 'note', 'direction'],
  stateDiagram: ['state', 'note', 'end note', 'direction', '[*]'],
  gantt: ['title', 'dateFormat', 'axisFormat', 'section', 'excludes', 'todayMarker'],
  gitGraph: ['commit', 'branch', 'checkout', 'merge', 'cherry-pick'],
  journey: ['title', 'section'],
  timeline: ['title', 'section'],
  mindmap: ['root'],
  pie: ['title', 'showData'],
}
const arrows: Record<string, readonly string[]> = {
  flowchart: ['-->', '---', '-.->', '==>', '--o', '--x', '<-->', '-->|text|'],
  sequenceDiagram: ['->>', '-->>', '->', '-->', '-x', '--x', '-)'],
  classDiagram: ['<|--', '*--', 'o--', '-->', '..>', '..|>', '--'],
  stateDiagram: ['-->'],
  erDiagram: ['||--o{', '||--|{', '}|..|{', '|o--o|', '||--||'],
}
const kindOf = (header: string) => {
  const word = header.trim().split(/\s/)[0] ?? ''
  return word === 'graph' ? 'flowchart' : word.replace(/-v2$/, '')
}

let registered = false
function register(monaco: typeof Monaco) {
  if (registered) return
  registered = true
  monaco.languages.register({ id: 'mermaid', extensions: ['.mmd', '.mermaid'], aliases: ['Mermaid', 'mermaid'] })
  monaco.languages.setLanguageConfiguration('mermaid', {
    comments: { lineComment: '%%' },
    brackets: [['[', ']'], ['(', ')'], ['{', '}']],
    autoClosingPairs: [{ open: '[', close: ']' }, { open: '(', close: ')' }, { open: '{', close: '}' }, { open: '"', close: '"' }],
  })
  monaco.languages.setMonarchTokensProvider('mermaid', {
    unicode: true, types, directions, keywords: [...new Set(Object.values(keywords).flat().map(word => word.split(' ')[0]!))],
    tokenizer: {
      root: [
        [/%%.*$/, 'comment'],
        [/"[^"]*"/, 'string'],
        [/\|[^|\n]*\|/, 'string'],
        [/:::[\w-]+/, 'attribute.name'],
        [/(?:<\|--|\*--|o--|\.\.\|?>|\|\|--[o|][{|]|\}\|\.\.\|\{|\|o--o\||-->>|->>|--[x)]|-[x)]|<?(?:-{2,}|={2,}|-\.+-?|~{3,})[>xo]?|->)/, 'type'],
        [/[\p{L}_][\p{L}\p{N}_-]*/u, { cases: { '@types': 'keyword', '@directions': 'keyword', '@keywords': 'keyword', '@default': 'identifier' } }],
        [/[[\](){}]/, '@brackets'],
        [/\d+(?:\.\d+)?/, 'number'],
      ],
    },
  } as Monaco.languages.IMonarchLanguage)
  monaco.languages.registerCompletionItemProvider('mermaid', {
    triggerCharacters: ['-', '.', '=', '<', '|', 'o', '*', '}'],
    provideCompletionItems(model, position) {
      const { Kind, InsertTextRule } = { Kind: monaco.languages.CompletionItemKind, InsertTextRule: monaco.languages.CompletionItemInsertTextRule }
      const source = model.getValue(), lines = source.split('\n')
      const headerIndex = lines.findIndex(line => line.trim() && !/^\s*%%/.test(line))
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
      const word = model.getWordUntilPosition(position)
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
      // The header line: diagram types, a whole starting diagram when the source is still empty.
      if (headerIndex < 0 || headerIndex === position.lineNumber - 1 && !/\s/.test(before.trim())) {
        const empty = lines.every((line, index) => index === position.lineNumber - 1 || !line.trim())
        return { suggestions: types.map(type => {
          const starter = Object.values(diagramStarters).find(item => item.source.startsWith(type))
          return {
            label: type, kind: Kind.Class, detail: diagramsStrings.completionType, range,
            insertText: empty && starter ? starter.source : type === 'flowchart' || type === 'graph' ? `${type} \${1|LR,TD,RL,BT|}` : type,
            insertTextRules: InsertTextRule.InsertAsSnippet,
          }
        }) }
      }
      const kind = kindOf(lines[headerIndex] ?? '')
      // An arrow being typed: the arrows of this kind of diagram, replacing the arrow characters already typed.
      const arrowTyped = /[-=.<>|o*{}x]+$/.exec(before)?.[0]
      if (arrowTyped && /[-=.<|*}]/.test(arrowTyped)) {
        const start = position.column - arrowTyped.length
        return { suggestions: (arrows[kind] ?? []).map(item => ({
          label: item, kind: Kind.Operator, detail: diagramsStrings.completionArrow, insertText: item.replace('text', '${1:text}'),
          insertTextRules: InsertTextRule.InsertAsSnippet, filterText: item,
          range: new monaco.Range(position.lineNumber, start, position.lineNumber, position.column),
        })) }
      }
      // Names already in the source (a flowchart's nodes with their labels), then the statements of this kind.
      const chart = kind === 'flowchart' ? readFlowchart(source) : undefined
      const names = new Map<string, string | undefined>()
      if (chart) for (const node of chart.nodes.values()) names.set(node.id, node.label?.text)
      else for (const name of source.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)) names.set(name[0], undefined)
      const current = model.getValueInRange(range)
      const statements = keywords[kind] ?? []
      for (const statement of [...types, ...directions, ...statements]) names.delete(statement)
      names.delete(current)
      return { suggestions: [
        // A node is found by its id or its label (typing „Pož“ offers A for „A[Požadavek]“).
        ...[...names].map(([name, label]) => ({ label: { label: name, description: label }, kind: Kind.Variable, detail: diagramsStrings.completionName, insertText: name, filterText: label ? `${name} ${label}` : name, range })),
        ...statements.map(statement => ({ label: statement, kind: Kind.Keyword, detail: diagramsStrings.completionKeyword, insertText: statement, range })),
        ...(/(?:flowchart|graph|direction)\s+\w*$/.test(before) ? directions.map(direction => ({ label: direction, kind: Kind.EnumMember, detail: diagramsStrings.completionKeyword, insertText: direction, range })) : []),
      ] }
    },
  })
}

/** `setup` of the diagram source editor: the Mermaid language, registered once per page. */
export function setupMermaidSource(monaco: unknown): void {
  register(monaco as typeof Monaco)
}
