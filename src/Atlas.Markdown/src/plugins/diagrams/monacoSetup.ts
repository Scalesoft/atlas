// Mermaid in the shared source editor (`@atlas/markdown/source`): grammar and completion. A small lazy chunk of its own,
// imported only from the diagram runtime when a source panel opens; Monaco itself is the chunk every source view shares.
// Everything runs in the main thread: a source has at most 20 000 characters (docs/diagrams-5.4-analysis.md § 4.4).
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { diagramStarters } from './starters'
import { diagramDirections as directions, diagramTypes as types } from './problems'
import { readFlowchart } from './flowchart'
import { diagramsStrings } from './runtimeStrings'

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
// The forms of a flowchart node, offered right after its id: rectangle, rounded, stadium, subroutine, database, circle, flag, rhombus,
// hexagon, parallelograms.
const shapes: readonly (readonly [string, string])[] = [['[', ']'], ['(', ')'], ['([', '])'], ['[[', ']]'], ['[(', ')]'], ['((', '))'], ['>', ']'],
  ['{', '}'], ['{{', '}}'], ['[/', '/]'], ['[\\', '\\]']]
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// An arrow of the kind anywhere in a line, the longest first; an entity relation of any cardinality.
const arrowPatterns: Record<string, RegExp> = Object.fromEntries(Object.entries(arrows).map(([kind, list]) => [kind, kind === 'erDiagram'
  ? /[|}o][|o](?:--|\.\.)[|o][|{o]/
  : new RegExp([...list].filter(arrow => !arrow.includes('text')).sort((a, b) => b.length - a.length).map(escaped).join('|'))]))
const id = '[\\p{L}\\p{N}_-]+'
const reserved: ReadonlySet<string> = new Set([...types, ...directions])
// Where the next word names a node or a participant of the source.
const naming: Record<string, RegExp> = {
  flowchart: new RegExp(`^\\s*(?:style|class|click)\\s+(?:${id}\\s*,\\s*)*[\\p{L}\\p{N}_-]*$`, 'u'),
  sequenceDiagram: new RegExp(`^\\s*(?:note\\s+(?:over|left\\s+of|right\\s+of)|activate|deactivate|destroy)\\s+(?:${id}\\s*,\\s*)*[\\p{L}\\p{N}_-]*$`, 'iu'),
}

/**
 * The names a diagram's lines use (its nodes, participants, states, classes, entities), each with its label where it has one: a
 * flowchart as its reader reads it, any other from its declarations and both ends of its arrows; words when none are found.
 */
function namesOf(kind: string, source: string, lines: readonly string[]): Map<string, string | undefined> {
  const names = new Map<string, string | undefined>()
  if (kind === 'flowchart') {
    for (const node of readFlowchart(source)?.nodes.values() ?? []) names.set(node.id, node.label?.text)
    return names
  }
  const arrow = arrowPatterns[kind]
  for (const line of lines) {
    const declared = /^\s*(?:participant|actor|class|state)\s+([\p{L}\p{N}_-]+)/u.exec(line)?.[1]
    if (declared) names.set(declared, undefined)
    const at = arrow?.exec(line)
    if (!at) continue
    const left = /([\p{L}\p{N}_-]+)\s*(?:"[^"]*"\s*)?$/u.exec(line.slice(0, at.index))?.[1]
    const right = /^\s*(?:"[^"]*"\s*)?[+-]?\s*([\p{L}\p{N}_-]+)/u.exec(line.slice(at.index + at[0].length))?.[1]
    for (const name of [left, right]) if (name) names.set(name, undefined)
  }
  if (!names.size) for (const name of source.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)) names.set(name[0], undefined)
  return names
}

// Monaco asks again without an edit (a retrigger, Ctrl+Space, every space now): the whole source is read once per version of the
// model, its names once per version when a suggestion needs them.
type Reading = { version: number; source: string; lines: string[]; names?: Map<string, string | undefined> }
const readings = new WeakMap<Monaco.editor.ITextModel, Reading>()
function reading(model: Monaco.editor.ITextModel): Reading {
  const version = model.getVersionId(), known = readings.get(model)
  if (known?.version === version) return known
  const source = model.getValue(), read = { version, source, lines: source.split('\n') }
  readings.set(model, read)
  return read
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
    // A space too: after a node the arrows come, after an arrow the nodes.
    triggerCharacters: ['-', '.', '=', '<', '|', 'o', '*', '}', ' ', '>', '[', '(', '{'],
    provideCompletionItems(model, position) {
      const { Kind, InsertTextRule } = { Kind: monaco.languages.CompletionItemKind, InsertTextRule: monaco.languages.CompletionItemInsertTextRule }
      const read = reading(model)
      const { source, lines } = read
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
      const names = () => (read.names ??= namesOf(kind, source, lines))
      const current = model.getValueInRange(range)
      const nameItems = (insert: (name: string) => string = name => name) => [...names()]
        .filter(([name]) => name !== current && !reserved.has(name) && !(keywords[kind] ?? []).includes(name))
        // A node is found by its id or its label (typing „Pož“ offers A for „A[Požadavek]“).
        .map(([name, label]) => ({ label: { label: name, description: label }, kind: Kind.Variable, detail: diagramsStrings.completionName,
          insertText: insert(name), filterText: label ? `${name} ${label}` : name, range }))
      const arrowItems = (at: Monaco.Range, after = '') => (arrows[kind] ?? []).map((item, index) => ({
        label: item, kind: Kind.Operator, detail: diagramsStrings.completionArrow, insertText: item.replace('text', '${1:text}') + after,
        sortText: String(index).padStart(2, '0'), // the commonest first, as listed (Monaco sorts `---` before `-->` by its label)
        insertTextRules: InsertTextRule.InsertAsSnippet, filterText: item, range: at,
        // The nodes it may go to are offered at once (Monaco asks nothing after an accepted suggestion by itself).
        command: { id: 'editor.action.triggerSuggest', title: '' },
      }))
      // The forms of a flowchart node once the bracket that starts one is typed after its id (A[ → A[…], A[[…]]…): never for a bare id,
      // whose list would take the Enter that ends the line.
      const opening = kind === 'flowchart' ? /[\p{L}\p{N}_]([[({>])$/u.exec(before)?.[1] : undefined
      if (opening) {
        const at = new monaco.Range(position.lineNumber, position.column - 1, position.lineNumber, position.column)
        return { suggestions: shapes.filter(([open]) => open.startsWith(opening)).map(([open, close], index) => ({
          label: `${open}…${close}`, kind: Kind.Struct, detail: diagramsStrings.completionShape, sortText: String(index).padStart(2, '0'),
          insertText: `${open}\${1:text}${close}`, insertTextRules: InsertTextRule.InsertAsSnippet, filterText: open, range: at,
        })) }
      }
      // A statement that names a node or a participant (`style A`, `note over Alice`): the source's names only.
      if (naming[kind]?.test(before)) return { suggestions: nameItems() }
      // An arrow being typed: the arrows of this kind of diagram, replacing the arrow characters already typed; one typed whole (no
      // longer arrow begins with it) is followed by a name.
      const arrowTyped = /[-=.<>|o*{}x)]+$/.exec(before)?.[0]
      if (arrowTyped && /[-=.<|*}]/.test(arrowTyped)) {
        const whole = (arrows[kind] ?? []).includes(arrowTyped) && !(arrows[kind] ?? []).some(item => item !== arrowTyped && item.startsWith(arrowTyped))
        if (whole) return { suggestions: nameItems() }
        return { suggestions: arrowItems(new monaco.Range(position.lineNumber, position.column - arrowTyped.length, position.lineNumber, position.column)) }
      }
      const arrow = arrowPatterns[kind]
      const words = before.trim().split(/\s+/)
      const statement = (keywords[kind] ?? []).some(item => item.split(' ')[0] === words[0]) || reserved.has(words[0] ?? '') || words[0] === 'direction'
      // After an arrow (and its label): the name of the node it goes to, or a new node's form.
      if (arrow && !statement && new RegExp(`(?:${arrow.source})\\s*(?:\\|[^|]*\\|\\s*)?[+-]?\\s*[\\p{L}\\p{N}_-]*$`, 'u').test(before)) {
        return { suggestions: nameItems() }
      }
      // After a node and a space: the arrows that leave it.
      if (arrow && !statement && /[\p{L}\p{N}_\])}]\s+$/u.test(before) && !/:/.test(before)) {
        return { suggestions: arrowItems(new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column), ' ') }
      }
      // A statement starts a line: after an arrow the word is a node, and offering `class` for a typed `C` turned Enter into `X --> class`.
      const lineStart = /^\s*[\p{L}\p{N}_-]*$/u.test(before)
      const statements = lineStart ? keywords[kind] ?? [] : []
      return { suggestions: [
        ...nameItems(),
        ...statements.map(item => ({ label: item, kind: Kind.Keyword, detail: diagramsStrings.completionKeyword, insertText: item, range })),
        ...(/(?:flowchart|graph|direction)\s+\w*$/.test(before) ? directions.map(direction => ({ label: direction, kind: Kind.EnumMember, detail: diagramsStrings.completionKeyword, insertText: direction, range })) : []),
      ] }
    },
  })
}

/** `setup` of the diagram source editor: the Mermaid language, registered once per page. */
export function setupMermaidSource(monaco: unknown): void {
  register(monaco as typeof Monaco)
}
