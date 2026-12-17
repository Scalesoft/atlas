// Readable problems of a Mermaid source: what a paste should become, a second diagram glued after the first, unsafe text
// the node refuses and the parser's own errors, each at its line in Czech (docs/diagrams-5.4-analysis.md § 4.2, § 4.3).
// Pure functions: the runtime turns them into editor diagnostics and the sentence under the source.
import { diagramsStrings } from './runtimeStrings'
import { DIAGRAM_EDGE_LIMIT } from './index'

export interface DiagramFix { readonly label: string; readonly source: string }
export interface DiagramProblem {
  /** 1-based line of the original source. */
  readonly line: number
  readonly message: string
  readonly fix?: DiagramFix
}

/** The first word of every kind of diagram (Mermaid 12): the source of the header check here and of completion (monacoSetup.ts). */
export const diagramTypes = ['flowchart', 'graph', 'sequenceDiagram', 'classDiagram', 'classDiagram-v2', 'stateDiagram', 'stateDiagram-v2',
  'erDiagram', 'gantt', 'journey', 'gitGraph', 'mindmap', 'timeline', 'quadrantChart', 'requirementDiagram', 'pie', 'sankey', 'sankey-beta',
  'xychart', 'xychart-beta', 'block-beta', 'packet-beta', 'architecture-beta', 'kanban', 'radar-beta', 'treemap', 'treemap-beta',
  'C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment', 'zenuml'] as const
export const diagramDirections = ['TB', 'TD', 'BT', 'RL', 'LR'] as const
// A line that starts a diagram. `pie` or `graph` alone can be a node name, so those need what follows them.
const plainTypes = diagramTypes.filter(type => !['flowchart', 'graph', 'pie'].includes(type)).sort((a, b) => b.length - a.length)
const header = new RegExp(String.raw`^\s*(?:(?:flowchart|graph)(?:\s+(?:${diagramDirections.join('|')}))?\s*;?$|(?:${plainTypes.join('|')})(?![\w-])|pie(?:\s+(?:showData|title\b).*)?\s*$)`)
const projection = /^\s*Diagram \(Mermaid\):\s*$/
// The marker of a block pasted in the middle of a line: glued to the end of that line's text.
const gluedProjection = /\S\s*Diagram \(Mermaid\):\s*$/
const comment = /^\s*(?:%%.*)?$/

/**
 * The 1-based line where a second diagram starts: a header after the first one, or the editor's text projection
 * („Diagram (Mermaid):“) that a copied block brings along. Undefined for one diagram.
 */
export function secondDiagramLine(source: string): number | undefined {
  const lines = source.split('\n')
  let seenFirst = false
  for (const [index, line] of lines.entries()) {
    if (projection.test(line)) return seenFirst ? index + 1 : undefined
    if (gluedProjection.test(line)) return index + 1
    if (comment.test(line)) continue
    if (!seenFirst) { seenFirst = true; continue }
    if (header.test(line)) return index + 1
  }
  return undefined
}

/** The body of a paste wrapped in a ```mermaid fence, read by lines: a regex over the whole paste was quadratic on a long one. */
function unfenced(text: string): string | undefined {
  const lines = text.trim().split('\n'), open = /^(`{3,}|~{3,})\s*mermaid\b/.exec(lines[0] ?? '')
  return open && lines.length >= 3 && lines.at(-1)!.trim() === open[1] ? lines.slice(1, -1).join('\n') : undefined
}

/**
 * What a paste into the source becomes: without the ```mermaid fence and the „[caption]\nDiagram (Mermaid):“ projection
 * a copied block carries, and replacing the whole source when it is a diagram of its own and the source already holds
 * one (or the same text): never two diagrams glued together (§ 4.3).
 */
export function cleanPaste(pasted: string, current: string): { text: string; replace: boolean } {
  let text = pasted.replace(/\r\n?/g, '\n')
  text = unfenced(text) ?? text
  const lines = text.split('\n')
  const at = lines.findIndex(line => projection.test(line))
  if (at >= 0 && at <= 1) text = lines.slice(at + 1).join('\n')
  // The same copied block twice (the owner's case): what follows a second „Diagram (Mermaid):“ repeats what came before it, perhaps
  // with the copy's caption line above the marker. One copy is kept.
  const rest = text.split('\n'), again = rest.findIndex((line, index) => index > 0 && projection.test(line))
  if (again > 0) {
    const second = rest.slice(again + 1).join('\n').trim()
    if ([rest.slice(0, again), rest.slice(0, again - 1)].some(first => first.join('\n').trim() === second)) text = second
  }
  const statements = text.split('\n').filter(line => !comment.test(line))
  const currentFirst = current.split('\n').find(line => !comment.test(line)) ?? ''
  // A whole diagram: a header and something under it. A pasted first line alone (`flowchart TD` over `flowchart LR`) is an edit.
  const replace = text.trim() !== '' && (text.trim() === current.trim() || (statements.length > 1 && header.test(statements[0]!) && header.test(currentFirst)))
  return { text, replace }
}

/** Text the node refuses (`normalizeDiagram`), at its line and with what to write instead. */
export function unsafeProblem(source: string): DiagramProblem | undefined {
  const lines = source.split('\n')
  for (const [index, line] of lines.entries()) {
    if (/%%\s*\{/.test(line)) return { line: index + 1, message: diagramsStrings.problemDirective }
    if (/^\s*---/.test(line)) return { line: index + 1, message: diagramsStrings.problemFrontMatter }
    if (/<\/?[a-z!]/i.test(line)) return { line: index + 1, message: diagramsStrings.problemAngle }
  }
  return undefined
}

/**
 * Mermaid parses the source without its `%%` comment lines and leading blank lines (`cleanupComments` in mermaid's
 * preprocessDiagram); a line it reports is a line of that text. Returns the 1-based line of the original source.
 */
export function originalLine(source: string, cleanedLine: number): number {
  const text = source.replace(/\r\n?/g, '\n')
  const origin: number[] = []
  let at = 0
  for (const match of text.matchAll(/^\s*%%(?!\{)[^\n]+\n?/gm)) {
    for (let index = at; index < match.index; index++) origin.push(index)
    at = match.index + match[0].length
  }
  for (let index = at; index < text.length; index++) origin.push(index)
  let start = 0
  while (start < origin.length && /\s/.test(text[origin[start]!]!)) start++
  let line = 1, position = start
  for (; position < origin.length && line < cleanedLine; position++) if (text[origin[position]!] === '\n') line++
  const offset = origin[position] ?? text.length
  return text.slice(0, offset).split('\n').length
}

// The tokens a parser names most often, as a reader writes them.
const tokens: Record<string, string> = {
  PS: '(', PE: ')', SQS: '[', SQE: ']', DIAMOND_START: '{', DIAMOND_STOP: '}', PIPE: '|', AMP: '&', COLON: ':', SEMI: ';',
  COMMA: ',', MINUS: '-', TAGEND: '>', TAGSTART: '<', STADIUMEND: '])', SUBROUTINEEND: ']]', CYLINDEREND: ')]', DOUBLECIRCLEEND: ')))',
}
const named = (token: string): string | undefined => {
  const plain = token.replace(/^'|'$/g, '')
  if (tokens[plain]) return `„${tokens[plain]}“`
  return ({
    NODE_STRING: diagramsStrings.tokenNode, ALPHA: diagramsStrings.tokenNode, ID: diagramsStrings.tokenNode, ACTOR: diagramsStrings.tokenNode,
    NEWLINE: diagramsStrings.tokenLineEnd, NL: diagramsStrings.tokenLineEnd, EOF: diagramsStrings.tokenEnd,
    LINK: diagramsStrings.tokenArrow, ARROW: diagramsStrings.tokenArrow, '-->': diagramsStrings.tokenArrow, link: diagramsStrings.tokenArrow,
    STR: diagramsStrings.tokenString, STRING: diagramsStrings.tokenString, TEXT: diagramsStrings.tokenText, UNICODE_TEXT: diagramsStrings.tokenText,
    GRAPH: diagramsStrings.tokenDiagram,
  } as Record<string, string>)[plain]
}
const quoted = (text: string) => `„${text.trim()}“`

/**
 * `text` with quotes around each label from `open` to the next `close` (no quote or line end between) that holds a parenthesis,
 * after a node id when `named`. Where each place's label would end is found once from the right: the regexes this replaces were
 * retried from every opener, 93 s for one line of 20 000 characters, at every reader's paint.
 */
function quoteBetween(text: string, open: string, close: string, named: boolean): string {
  const stop = new Int32Array(text.length + 1), paren = new Int32Array(text.length + 1)
  stop[text.length] = paren[text.length] = text.length
  for (let at = text.length - 1; at >= 0; at--) {
    const char = text[at]
    stop[at] = char === '"' || char === close || char === '\n' ? at : stop[at + 1]!
    paren[at] = char === '(' || char === ')' ? at : paren[at + 1]!
  }
  let result = '', done = 0
  for (let at = text.indexOf(open); at >= 0; at = text.indexOf(open, at + 1)) {
    const end = stop[at + 1]!
    if (text[end] !== close || paren[at + 1]! >= end || (named && !/[\w-]/.test(text[at - 1] ?? ''))) continue
    result += `${text.slice(done, at + 1)}"${text.slice(at + 1, end)}"`; done = at = end
  }
  return result + text.slice(done)
}

/** A label with a bracket in it, put in quotes: the fix for „got 'PS'“ and its kin. */
function quoteLabels(line: string): string | undefined {
  const fixed = quoteBetween(quoteBetween(quoteBetween(line, '[', ']', true), '{', '}', true), '|', '|', false)
  return fixed === line ? undefined : fixed
}

interface JisonHash { token?: string | number; text?: string; expected?: string[]; loc?: { first_line: number; last_line: number } }
interface LangiumError { line?: number; column?: number; message?: string; token?: { image?: string; startLine?: number } }

/** The parser's error as one Czech sentence at its line, with a fix when the cause is a known pattern. */
export function describeParseError(cause: unknown, source: string): DiagramProblem {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const lastLine = Math.max(1, lines.length - [...lines].reverse().findIndex(line => line.trim() !== ''))
  const error = cause as { name?: string; message?: string; hash?: JisonHash; result?: { lexerErrors?: LangiumError[]; parserErrors?: LangiumError[] } } | null
  if (error?.name === 'UnknownDiagramError' || /No diagram type detected/.test(error?.message ?? '')) {
    const first = lines.findIndex(line => !comment.test(line))
    return { line: first + 1 || 1, message: diagramsStrings.problemUnknownType }
  }
  const hash = error?.hash
  // Mermaid's own limit on lines (maxEdges): no line of its own, the whole diagram is too large.
  if (/Edge limit exceeded/i.test(error?.message ?? '')) return { line: lastLine, message: diagramsStrings.problemTooManyEdges(DIAGRAM_EDGE_LIMIT) }
  if (hash?.loc) {
    // Jison names the end of the text with its number (1) when a bracket is left open at the end, as while a label is typed.
    const token = typeof hash.token === 'string' ? hash.token : hash.token === 1 ? 'EOF' : ''
    if (token === 'EOF') return { line: lastLine, message: diagramsStrings.problemUnfinished }
    const line = Math.min(originalLine(source, hash.loc.last_line), lines.length)
    const what = named(token) ?? (hash.text?.trim() ? quoted(hash.text.slice(0, 24)) : diagramsStrings.tokenText)
    const fixed = /^(PS|PE|DIAMOND_START|DIAMOND_STOP|SQS|SQE)$/.test(token) ? quoteLabels(lines[line - 1] ?? '') : undefined
    // With a quote fix at hand one expected closer says enough; otherwise up to three.
    const expected = [...new Set((hash.expected ?? []).map(named).filter((item): item is string => !!item))].slice(0, fixed === undefined ? 3 : 1)
    return {
      line, message: diagramsStrings.problemUnexpected(what, expected, !!fixed),
      fix: fixed === undefined ? undefined : { label: diagramsStrings.fixQuote, source: lines.map((text, index) => index === line - 1 ? fixed : text).join('\n') },
    }
  }
  const langium = error?.result?.lexerErrors?.[0] ?? error?.result?.parserErrors?.[0]
  if (langium) {
    const cleanedLine = langium.line ?? langium.token?.startLine ?? 1
    const image = langium.token?.image ?? langium.message?.match(/->(.+?)<-/)?.[1]
    const what = image === undefined ? diagramsStrings.tokenText : image.trim() ? quoted(image) : diagramsStrings.tokenLineEnd
    return { line: Math.min(originalLine(source, cleanedLine), lines.length), message: diagramsStrings.problemUnexpected(what, [], false) }
  }
  return { line: lastLine, message: diagramsStrings.problemGeneric }
}

/**
 * A second diagram glued after the first, the likely cause when Mermaid refuses a source (its own error would only name a confusing
 * token). Asked only after Mermaid failed: a node may well be called `timeline` or `pie`. The fix keeps the source before the second
 * diagram; a caption a copied block carried above its „Diagram (Mermaid):“ goes with it. That line is the caption when Mermaid
 * (`parses`) does not read the first diagram with it, and either it stands as a paragraph of its own (a blank line above it: how a
 * copy's text separates blocks and how Markdown reads the text form back) or Mermaid reads the first diagram without it. A line Mermaid
 * reads as a statement of the first diagram (a one-word caption is a node) stays: the drawing shows it, and no statement is lost.
 */
export async function twoDiagramsProblem(source: string, parses: (text: string) => Promise<boolean>): Promise<DiagramProblem | undefined> {
  const second = secondDiagramLine(source)
  if (second === undefined) return undefined
  const lines = source.split('\n'), before = lines.slice(0, second - 1)
  const fix = (first: string) => ({ line: second, message: diagramsStrings.problemTwoDiagrams(second), fix: { label: diagramsStrings.fixKeepFirst, source: first } })
  // The diagram's own block pasted into its source at the caret: `head` + marker + the whole source again + the rest of the line
  // the caret split. That copy repeats `head`, then the rest twice; the original is `head` and the rest once.
  const markerLine = lines[second - 1]!
  if (gluedProjection.test(markerLine) || projection.test(markerLine)) {
    const marker = before.join('\n').length + (before.length ? 1 : 0) + markerLine.lastIndexOf('Diagram (Mermaid):')
    const end = source.indexOf('\n', marker), head = source.slice(0, marker), copy = end < 0 ? '' : source.slice(end + 1)
    const rest = copy.startsWith(head) ? copy.slice(head.length) : undefined, half = rest === undefined ? -1 : rest.length / 2
    if (rest && Number.isInteger(half) && rest.slice(0, half) === rest.slice(half)) return fix(head + rest.slice(0, half))
    if (!projection.test(markerLine)) return fix(head.trimEnd())
  }
  let first = before.join('\n').trimEnd()
  if (projection.test(lines[second - 1]!)) {
    let above = before.length - 1
    while (above >= 0 && !before[above]!.trim()) above--
    const without = before.slice(0, above).join('\n').trimEnd()
    const paragraph = above > 0 && !before[above - 1]!.trim()
    if (above > 0 && without.split('\n').some(line => !comment.test(line)) && !(await parses(first)) && (paragraph || await parses(without))) first = without
  }
  return fix(first)
}

/**
 * The source Mermaid renders: what would fetch while it draws, before the drawing is cleaned (drawing.ts), is taken out of it here.
 * An image shape's `img:` (Mermaid loads it to measure it) and a style's outside `url(` would be a tracking pixel for every reader.
 * The document keeps its source as written; only the render sees this, line for line, so a click still finds its line.
 */
export function withoutFetches(source: string): string {
  // Shape data that names an image in any spelling (a quoted key, a YAML escape such as \x69mg), also over several lines and past a
  // quoted `}`, goes whole but its line breaks: the node keeps its default shape and every line its number.
  // ends[at]: the `}` that closes shape data read from `at` outside a quote, -1 for none. Found once from the right: a regex scanned
  // to the end from every unclosed `@{` (126 ms for 18 KB, at every reader's paint).
  const ends = new Int32Array(source.length + 1).fill(-1)
  for (let at = source.length - 1, double = -1, single = -1; at >= 0; at--) {
    const char = source[at]
    ends[at] = char === '}' ? at : char === '"' ? (double < 0 ? -1 : ends[double + 1]!) : char === "'" ? (single < 0 ? -1 : ends[single + 1]!) : ends[at + 1]!
    if (char === '"') double = at; else if (char === "'") single = at
  }
  let shapes = '', done = 0
  for (let at = source.indexOf('@{'); at >= 0; at = source.indexOf('@{', at + 1)) {
    const end = ends[at + 2]!
    if (end < 0) continue
    const data = source.slice(at, end + 1)
    shapes += source.slice(done, at) + (/img|\\[xu]/i.test(data) ? data.replace(/[^\n]/g, '') : data); done = end + 1; at = end
  }
  shapes += source.slice(done)
  return shapes.split('\n').map(line => {
    // CSS escapes could spell url( or image-set( past the next step (a statement after `;` too): read them as the browser would, and
    // where that spells one, the line is taken read so (a label with a backslash keeps it otherwise).
    const read = line.replace(/\\([\da-f]{1,6})\s?/gi, (_, code: string) => String.fromCodePoint(Math.min(parseInt(code, 16) || 0xfffd, 0x10ffff))).replace(/\\(.)/g, '$1')
    const text = read !== line && fetching.test(read) ? read : line
    return text.replace(new RegExp(fetching.source, 'gi'), 'none')
  }).join('\n')
}
const fetching = /(?:-webkit-)?(?:url|image-set|image|cross-fade|src)\(\s*(?!['"]?#)[^)\n]*\)?/i
