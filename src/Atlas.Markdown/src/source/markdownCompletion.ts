// Completion of the page source (Markdown): what a reader may write, offered where it can be written. Plain logic over one line,
// no Monaco; `monaco/editor.ts` registers it, so it travels in the lazy source editor chunk. The syntax is the one the page
// source reads back (the writer's forms: `a-*` fences of markdownDialect.ts, GitHub alerts, an escaped date of a timed item).

import type { SourceCompletionLabels } from '../ui/strings/source'

/** Words of the suggestion list; `markdownStrings.source.completion` follows the host's dictionary. */
export type { SourceCompletionLabels }

export const SOURCE_COMPLETION_LABELS: SourceCompletionLabels = {
  codeBlock: 'Blok kódu', language: 'Jazyk bloku kódu', table: 'Tabulka', chart: 'Graf', contact: 'Kontakt', overview: 'Přehled',
  toc: 'Obsah dokumentu', diagram: 'Diagram', math: 'Vzorec', callout: 'Informační box', note: 'Poznámka', tip: 'Tip',
  important: 'Důležité', warning: 'Upozornění', caution: 'Pozor', heading: 'Nadpis', bulletList: 'Odrážky',
  orderedList: 'Číslovaný seznam', taskList: 'Úkoly', timedList: 'Časová odrážka', quote: 'Citace', rule: 'Vodorovná čára',
  page: 'Odkaz na stránku', openapi: 'Specifikace OpenAPI', concealed: 'Skrytý obsah',
}

export type SourceCompletionKind = 'component' | 'language' | 'callout' | 'block'

/** One suggestion. `insert` is a Monaco snippet; it replaces the line from column `from` (1-based) to the cursor. */
export interface SourceCompletion {
  readonly label: string
  readonly detail: string
  readonly insert: string
  readonly kind: SourceCompletionKind
  readonly from: number
}

/** `[[` was typed: the host's pages matching `query` replace the line from `from` to `to` (columns, 1-based, `to` exclusive). */
export interface SourcePageQuery {
  readonly query: string
  readonly from: number
  readonly to: number
}

const LANGUAGES = ['bash', 'powershell', 'csharp', 'typescript', 'javascript', 'json', 'yaml', 'sql', 'html', 'css', 'xml', 'python', 'java', 'go', 'markdown', 'text']
const CALLOUTS = [['NOTE', 'note'], ['TIP', 'tip'], ['IMPORTANT', 'important'], ['WARNING', 'warning'], ['CAUTION', 'caution']] as const

/** Bodies of the fenced components (after the language word, before the closing fence), as the writer prints them. */
const COMPONENTS: readonly (readonly [name: string, label: keyof SourceCompletionLabels, body: readonly string[]])[] = [
  ['a-table', 'table', ['- cells:', '    - header: true', '      content: ${1}', '    - header: true', '      content: ${2}', '- cells:', '    - content: ${3}', '    - content: ${4}']],
  ['a-chart', 'chart', ['title: ${1}', '---', '| ${2} | ${3} |', '| --- | --- |', '| ${4} | ${5} |']],
  ['a-contact', 'contact', ['- name: ${1}']],
  ['a-overview', 'overview', ['kind: ${1|contacts,issues,requirements|}']],
  ['a-toc', 'toc', ['minLevel: ${1:2}', 'maxLevel: ${2:3}']],
  ['a-openapi', 'openapi', ['filename: ${1:openapi.yaml}', '---', 'openapi: 3.1.0', 'info:', '  title: ${2}', "  version: '${3:1.0}'", 'paths: {}']],
  ['mermaid', 'diagram', ['${1|flowchart LR,sequenceDiagram,classDiagram,stateDiagram-v2,erDiagram,gantt|}', '  $0']],
]

/**
 * Whether `line` (1-based) lies inside a fenced block that opens above it: a fence typed there closes the block. `lineAt` reads a
 * line by its 1-based number (Monaco's model, without copying the text).
 */
export function insideFence(lineAt: (line: number) => string, line: number): boolean {
  let open: string | undefined
  for (let index = 1; index < line; index++) {
    const text = lineAt(index)
    const fence = /^\s*(?:>\s?)*(`{3,}|~{3,})/.exec(text)?.[1]
    if (!fence) continue
    if (!open) open = fence
    // A closing fence: the same character, at least as long, and nothing after it.
    else if (fence[0] === open[0] && fence.length >= open.length && /^\s*(?:>\s?)*(`{3,}|~{3,})\s*$/.test(text)) open = undefined
  }
  return !!open
}

const pad = (value: number) => String(value).padStart(2, '0')

/**
 * The suggestions for the cursor at `column` (1-based) of `line`. `explicit`: the reader asked (Ctrl+Space); block starters are
 * offered only then, never while typing. Returns a page query after `[[`, nothing where nothing can be offered. `insideFence` reads
 * the lines above, so it runs only once the current line could offer something (it is asked on every key).
 */
export function markdownCompletions(line: string, column: number, options: { explicit: boolean; insideFence: () => boolean; labels?: SourceCompletionLabels; now?: Date }): readonly SourceCompletion[] | SourcePageQuery | undefined {
  const labels = options.labels ?? SOURCE_COMPLETION_LABELS
  const before = line.slice(0, column - 1)
  const fence = /^(\s*(?:>\s?)*)(`{3,}|~{3,})([\w+#.-]*)$/.exec(before)
  const callout = /^(\s*(?:>\s?)+)\[!?([A-Za-z]*)$/.exec(before)
  const page = /\[\[([^[\]]*)$/.exec(before)
  const start = options.explicit ? /^(\s*(?:>\s?)*)$/.exec(before) : null
  if ((!fence && !callout && !page && !start) || options.insideFence()) return undefined
  // Continuation lines of a block in a quote (a callout) keep its `> `.
  const quoted = (prefix: string, text: string) => text.split('\n').join(`\n${prefix}`)

  if (fence) {
    const [, prefix = '', marks = '', typed = ''] = fence
    const from = column - typed.length
    return [
      // First, so Enter right after the fence makes an empty block with the caret inside.
      { label: marks, detail: labels.codeBlock, insert: quoted(prefix, `\n$0\n${marks}`), kind: 'block', from },
      ...COMPONENTS.map(([name, label, body]): SourceCompletion =>
        ({ label: marks + name, detail: labels[label], insert: quoted(prefix, [name, ...body, marks].join('\n')), kind: 'component', from })),
      ...LANGUAGES.map((name): SourceCompletion =>
        ({ label: marks + name, detail: labels.language, insert: quoted(prefix, `${name}\n$0\n${marks}`), kind: 'language', from })),
    ]
  }

  if (callout) {
    const prefix = callout[1]!.replace(/\s*$/, ' ')
    const from = column - (callout[0].length - callout[1]!.length)
    return [...CALLOUTS.map(([kind, label]): SourceCompletion =>
      ({ label: `[!${kind}]`, detail: `${labels.callout} · ${labels[label]}`, insert: `[!${kind}]\n${prefix}$0`, kind: 'callout', from })),
    // The concealed block is the same quote with the dialect's marker (5.4).
    { label: '[!a-concealed]', detail: labels.concealed, insert: `[!a-concealed]\n${prefix}$0`, kind: 'callout', from }]
  }

  if (page) {
    // The editor closes a typed `[` itself: the `]]` after the caret goes with the link.
    const closing = /^\]{0,2}/.exec(line.slice(column - 1))![0].length
    return { query: page[1]!, from: page.index + 1, to: column + closing }
  }

  if (start) {
    const prefix = start[1]!
    const now = options.now ?? new Date()
    // A date at the start of an item is escaped (`3\.`), else Markdown reads a numbered list; `\\` is a backslash in a snippet.
    const date = `${now.getDate()}\\\\. ${now.getMonth() + 1}. ${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    const block = (label: string, detail: string, insert: string): SourceCompletion => ({ label, detail, insert: quoted(prefix, insert), kind: 'block', from: column })
    return [
      block('##', labels.heading, '## $0'),
      block('-', labels.bulletList, '- $0'),
      block('1.', labels.orderedList, '1. $0'),
      block('- [ ]', labels.taskList, '- [ ] $0'),
      block('- D. M. RRRR', labels.timedList, `- ${date} — $0`),
      block('| |', labels.table, '| ${1} | ${2} |\n| --- | --- |\n| ${3} | ${4} |'),
      block('>', labels.quote, '> $0'),
      block('> [!…]', labels.callout, '> [!${1|NOTE,TIP,IMPORTANT,WARNING,CAUTION|}]\n> $0'),
      block('```', labels.codeBlock, '```${1}\n$0\n```'),
      block('$$', labels.math, '\\$\\$\n$0\n\\$\\$'),
      block('---', labels.rule, '---\n$0'),
      ...COMPONENTS.map(([name, label, body]) => block('```' + name, labels[label], ['```' + name, ...body, '```'].join('\n'))),
    ]
  }
  return undefined
}
