import { getText, getTextSerializersFromSchema, type Editor, type JSONContent } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { MarkdownPluginRegistry } from '../core/plugins/registry'
import type { MarkdownPlugin } from '../core/plugins/types'
import type { MarkdownRichValue } from '../core/types'
import { RICH_FORMAT } from '../core/types'
import { clonePlainData, deepFreezePlainData } from '../core/plainData'
import { MAX_MARKDOWN_TEXT_LENGTH } from '../core/documentConstraints'
import { markdownBlockTokens, MarkdownDocumentCodec, readMarkdownLiterally } from '../engine/documentCodec'
import { loadedMarkdownDialect, loadMarkdownDialect } from '../engine/markdownDialectLoader'
import { createTiptapEditor } from '../engine/editorFactory'
import { destroyEditor, initializationFailure } from '../engine/editorLifecycle'
import { isDefaultImagePresentation } from '../features/images/presentation'
import { sourceStrings } from '../ui/strings/source'
import type { SourceDiagnostic } from './index'
import { PROTECTED_CLOSE, PROTECTED_ID_PATTERN, PROTECTED_LABEL_PREFIX, PROTECTED_MARKER, PROTECTED_OPEN, protectedFenceLines, protectedMarker, sameProtectedLine } from './protectedFence'

/**
 * Headless Markdown source session (docs/page-source-editor.md, phase 2).
 *
 * The rich document is shown as Markdown; every top-level block that cannot pass
 * through Markdown without loss is replaced by a protected fence:
 *
 *     ```md-protected <id>
 *     Chráněný blok: Graf „Tržby 2025“
 *     …the block's text as the Markdown writer writes it, to read and search…
 *     ```
 *
 * `apply` swaps the fences back for the original nodes, aligns the edited
 * Markdown blocks with the original ones and reuses the original JSON of every
 * untouched block, so an unedited text returns exactly the original value.
 *
 * A list or table whose other items or cells are text protects only the item or cell (P7): it stands in its place as the
 * marker `⟦md-protected <id> Položka seznamu „…“⟧`, which reading gives back as the original item or cell.
 *
 * What Markdown cannot say but its text still identifies is carried instead of protected (`restore`):
 * an image keeps its presentation while its address stays, a page link with the same address and
 * title comes back as the page reference. A heading that holds more than its text says names itself,
 * `## Title {#id …}` (the server's form; a requirement's state is the Atlas plugin's part of it), so
 * it is itself wherever it is moved: its aliases come back by that id, an id the page does not have or
 * a second heading with the same id is an error. The text is read literally: runs of spaces stay and a bare
 * address is text, not a link. Lists of one kind that follow each other are kept apart by a
 * `<!-- -->` line, which Markdown would otherwise read as one list.
 */

export type MarkdownSourceProtectionReason =
  /** `builtinMarkdownLossy` or a plugin `markdownLossy` check on the block alone. */
  | 'lossy'
  /** Serializing and parsing the block alone does not reproduce it. */
  | 'round-trip'
  /** An existing code block whose language starts with `md-protected` (reserved fence syntax). */
  | 'reserved-code'
  /** The block survives alone but not in the whole text (e.g. adjacent lists merge). */
  | 'merge'

export interface MarkdownSourceBlock {
  readonly id: string
  /** The exact label line of the fence. */
  readonly label: string
  /** The block's text shown under the label: the writer's (lossy) Markdown of the node. A view; `apply` never reads it. */
  readonly text: string
  /** Node type name, e.g. `chart` or `paragraph`. */
  readonly kind: string
  readonly reason: MarkdownSourceProtectionReason
  /** Deep-frozen original node JSON. */
  readonly node: Readonly<JSONContent>
  /** A list item or table cell protected inside its editable list or table (P7): `text` is its marker as written, one span of a line. */
  readonly inline?: boolean
}

export interface MarkdownSourceProtectedRange {
  readonly id: string
  /** 1-based line of the opening fence in `text`. */
  readonly startLine: number
  /** 1-based line of the closing fence in `text`. */
  readonly endLine: number
  readonly label: string
  /** The block's text between the label and the closing fence; an item or cell's marker as written. */
  readonly text: string
  /** An item or cell's marker (P7): its 1-based columns on its one line, the end exclusive; absent for a fence of whole lines. */
  readonly startColumn?: number
  readonly endColumn?: number
}

/**
 * A problem found by `apply` (1-based line in the applied text, column when known). The same shape the
 * source editor shows, so it passes straight to `SourceEditor.setDiagnostics`; the session reports only
 * `error` and `warning`.
 */
export type MarkdownSourceDiagnostic = SourceDiagnostic

export type MarkdownSourceApplyResult =
  | { readonly ok: true; readonly value: MarkdownRichValue; readonly changed: boolean; readonly diagnostics: readonly MarkdownSourceDiagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly MarkdownSourceDiagnostic[] }

export interface MarkdownSourceMergeResult {
  readonly text: string
  /** One error per conflict, on its `<<<<<<<` line. */
  readonly diagnostics: readonly MarkdownSourceDiagnostic[]
}

export interface MarkdownSourceApplyOptions {
  /** Page references (`pageReference` nodes) the text links by their address and title: `[[Název]]` the host resolved. */
  readonly pageReferences?: readonly JSONContent[]
}

/** `[[Název]]` in source text: where it stands, how long, and the title. */
export interface MarkdownSourcePageTitleLink { readonly index: number; readonly length: number; readonly title: string; readonly line: number }

/**
 * The page links by title in source text, as the server reads them (MarkdownToRich `PageLinkParser`): `[[Název]]` on one line,
 * without brackets inside, at most 200 characters. An escaped bracket (`\[\[`, as writers put every bracket of text) and code (a
 * fenced block, a code span) are text.
 */
const QUOTED_FENCE = /^([ \t>]*)(`{3,}|~{3,})(.*)$/

export function pageTitleLinks(text: string): MarkdownSourcePageTitleLink[] {
  const found: MarkdownSourcePageTitleLink[] = []
  let fence: { char: string; length: number } | null = null
  let offset = 0
  text.split('\n').forEach((line, index) => {
    const start = offset
    offset += line.length + 1
    // A fence behind a quote's or a callout's prefix is a fence as well.
    const mark = QUOTED_FENCE.exec(line)
    if (fence) {
      if (mark && mark[2]![0] === fence.char && mark[2]!.length >= fence.length && !mark[3]!.trim()) fence = null
      return
    }
    if (mark) { fence = { char: mark[2]![0]!, length: mark[2]!.length }; return }
    for (let at = 0; at < line.length; at++) {
      const char = line[at]
      if (char === '\\') { at++; continue }
      if (char === '`') {
        let run = 1
        while (line[at + run] === '`') run++
        const close = line.indexOf('`'.repeat(run), at + run)
        // An unclosed run is text; a closed one is a code span, whose inside is never read.
        at = close < 0 ? at + run - 1 : close + run - 1
        continue
      }
      if (char !== '[' || line[at + 1] !== '[') continue
      let end = at + 2
      while (end < line.length && line[end] !== '[' && line[end] !== ']') end++
      if (line[end] !== ']' || line[end + 1] !== ']') continue
      const title = line.slice(at + 2, end).trim()
      if (title && title.length <= 200) found.push({ index: start + at, length: end + 2 - at, title, line: index + 1 })
      at = end + 1
    }
  })
  return found
}

export interface MarkdownSourceSessionOptions {
  readonly value: MarkdownRichValue
  /** The same content plugins the document is edited with. */
  readonly plugins?: readonly MarkdownPlugin[]
}

export interface MarkdownSourceSession {
  readonly text: string
  readonly blocks: ReadonlyMap<string, MarkdownSourceBlock>
  readonly protectedBlocks: readonly MarkdownSourceProtectedRange[]
  apply(text: string, options?: MarkdownSourceApplyOptions): MarkdownSourceApplyResult
  /** `[[Název]]` in `text` (`pageTitleLinks`), for the host to resolve before `apply`. */
  pageTitleLinks(text: string): MarkdownSourcePageTitleLink[]
  /**
   * Merges a draft written on an older text of the page (`base`, another session's) into this session's text, line by line
   * (`mergeLines`). A protected block `base` holds as this page still does takes this session's id. `apply` refuses the text
   * while a conflict marker is left in it.
   */
  mergeDraft(base: string, draft: string): MarkdownSourceMergeResult
  destroy(): void
}

const MAX_LABEL_LENGTH = 80
/** User-perceived characters: an emoji with a skin tone, a flag or a ZWJ sequence is one. */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const FENCE_OPEN = /^([ \t]*)(`{3,}|~{3,})(.*)$/
const FENCE_ID_MENTION = new RegExp(`md-protected[ \\t]+(${PROTECTED_ID_PATTERN})`, 'gi')
/** An item or cell's marker by its id, complete or not (a changed one is still that block's). */
const MARKER_ID = new RegExp(`⟦md-protected (${PROTECTED_ID_PATTERN})`, 'g')
const MARKER_AT_START = new RegExp(`^⟦md-protected (${PROTECTED_ID_PATTERN})[ ⟧]`)
/** The line between two blocks Markdown would read as one (two lists of a kind): an empty HTML comment, as Markdown writers use. */
const BLOCK_SEPARATOR = '<!-- -->'
const LISTS = new Set(['bulletList', 'orderedList', 'taskList'])
/** Blocks whose items or cells are protected one by one (P7). */
const ITEM_LISTS = new Set([...LISTS, 'timedList'])

// Core and built-in plugin nodes; any other content module (`defineMarkdownBlockModule`) brings its own
// label in the node's storage. Getters so a host's setMarkdownStrings (which runs after this module's
// imports) is still honored.
const KIND_LABELS: Readonly<Record<string, string>> = {
  get paragraph() { return sourceStrings.kindParagraph },
  get heading() { return sourceStrings.kindHeading },
  get bulletList() { return sourceStrings.kindBulletList },
  get orderedList() { return sourceStrings.kindOrderedList },
  get taskList() { return sourceStrings.kindTaskList },
  get blockquote() { return sourceStrings.kindBlockquote },
  get codeBlock() { return sourceStrings.kindCodeBlock },
  get table() { return sourceStrings.kindTable },
  get image() { return sourceStrings.kindImage },
  get horizontalRule() { return sourceStrings.kindHorizontalRule },
  get callout() { return sourceStrings.kindCallout },
  get chart() { return sourceStrings.kindChart },
  get contactCard() { return sourceStrings.kindContactCard },
  get attachment() { return sourceStrings.kindAttachment },
  get openapi() { return sourceStrings.kindOpenapi },
  get mathBlock() { return sourceStrings.kindMathBlock },
  get diagram() { return sourceStrings.kindDiagram },
  get tableOfContents() { return sourceStrings.kindTableOfContents },
  get listItem() { return sourceStrings.kindListItem },
  get taskItem() { return sourceStrings.kindTaskItem },
  get timedItem() { return sourceStrings.kindTimedItem },
  get tableCell() { return sourceStrings.kindTableCell },
  get tableHeader() { return sourceStrings.kindTableCell },
}

type JsonRecord = Record<string, unknown>
const isRecord = (value: unknown): value is JsonRecord => !!value && typeof value === 'object' && !Array.isArray(value)

/** Structural JSON equality, independent of key order and prototypes. */
function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length && left.every((item, index) => sameJson(item, right[index]))
  if (!isRecord(left) || !isRecord(right) || Array.isArray(right)) return false
  const keys = Object.keys(left).filter(key => left[key] !== undefined)
  if (keys.length !== Object.keys(right).filter(key => right[key] !== undefined).length) return false
  return keys.every(key => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
}

/**
 * Round-trip comparison ignores heading identities (carried separately), list tightness, a default
 * image presentation (absent from stored JSON, filled in when Markdown is parsed) and a code block's
 * empty language (the same as none).
 */
/**
 * Marks the writer closes before a space at their edge (`** a**` is not Markdown, prosemirror-markdown's
 * `expelEnclosingWhitespace`) where nobody sees the space lose them; a highlighted or struck-through space shows, so it stays protected.
 */
const EXPELLING_MARKS = new Set(['bold', 'italic'])

/**
 * Inline content as the writer leaves it: a space or tab at the edge of bold or italic moves outside the mark,
 * so a block that differs from its text only there reads back as itself (the space stops being bold, which nobody sees).
 */
function expelWhitespace(content: unknown[]): unknown[] {
  const result: JsonRecord[] = []
  const push = (node: JsonRecord) => {
    const last = result.at(-1)
    if (last?.type === 'text' && node.type === 'text' && sameJson(last.marks ?? null, node.marks ?? null)) result[result.length - 1] = { ...last, text: `${last.text}${node.text}` }
    else result.push(node)
  }
  for (const node of content) {
    if (!isRecord(node)) return content
    const marks = node.type === 'text' && Array.isArray(node.marks) ? node.marks as JsonRecord[] : []
    const kept = marks.filter(mark => !EXPELLING_MARKS.has(String(mark.type)))
    const [, lead = '', core = '', trail = ''] = kept.length < marks.length ? /^(\s*)([\s\S]*?)(\s*)$/.exec(String(node.text))! : []
    if (kept.length === marks.length || (!lead && !trail)) { push(node); continue }
    const outside = (text: string): JsonRecord => ({ type: 'text', text, ...(kept.length ? { marks: kept } : {}) })
    if (lead) push(outside(lead))
    if (core) push({ ...node, text: core })
    if (trail) push(outside(trail))
  }
  return result
}

function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable)
  if (!isRecord(value)) return value
  const result: JsonRecord = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === 'content' && Array.isArray(item)) result.content = expelWhitespace(item).map(comparable)
    else if (key === 'attrs' && isRecord(item)) {
      const { headingId: _headingId, tight: _tight, ...attrs } = item
      if (value.type === 'image' && isDefaultImagePresentation(attrs.presentation)) delete attrs.presentation
      if (value.type === 'codeBlock' && !attrs.language) delete attrs.language
      result.attrs = comparable(attrs)
    } else result[key] = comparable(item)
  }
  return result
}

/** A page link by its address and text; Markdown reads an address back percent-encoded, so both sides are compared decoded. */
function pageKey(url: unknown, title: unknown): string {
  let address = String(url ?? '')
  try { address = decodeURI(address) } catch { /* not an encoded address: compared as written */ }
  return `${address}\n${String(title ?? '')}`
}

/**
 * What Markdown has no form for but a block's identity carries (5.4, P7): alignment, column widths, cell colours, row heights, and
 * the ids a table keeps for charts (a chart on the page names its table, `{#id}`; ids left by a deleted one are carried like layout).
 * The same text anywhere on the page is the same block, and a block edited in its place keeps that place's.
 */
// shortcut: a table copied in the source keeps the chart ids of the one it copies (no chart reads them); give the copy new ids if a
// chart ever links to such a table from the source.
const LAYOUT = ['textAlign', 'colwidth', 'backgroundColor', 'height', 'chartRef'] as const

/** A node's types and text without attributes or marks: what pairs a read child with the page's one. */
const skeleton = (node: JSONContent): string => `${node.type}(${node.text ?? ''}${(node.content ?? []).map(skeleton).join(',')})`

/**
 * The children of `read` paired with those of `original`: by their text in order (`skeleton`), and those left between two pairs by
 * place when as many stand on each side. A deleted row's layout goes with it; an edited row keeps its own.
 */
function pairChildren(read: readonly JSONContent[], original: readonly JSONContent[]): Array<[number, number]> {
  const pairs: Array<[number, number]> = []
  let i = 0, j = 0
  for (const [a, b] of [...align(read.map(skeleton), original.map(skeleton)), [read.length, original.length] as [number, number]]) {
    if (a - i === b - j) for (let offset = 0; offset < a - i; offset++) pairs.push([i + offset, j + offset])
    if (a < read.length) pairs.push([a, b])
    i = a + 1
    j = b + 1
  }
  return pairs
}

/**
 * `read` with the layout of `original` where it has none of its own, child by paired child (`pairChildren`). A cell's alignment its
 * column says (the table's first row, GFM's `:---:`) is the text's to change: only one apart from its column is carried.
 */
function withLayout(read: JSONContent, original: JSONContent, columns?: readonly unknown[], column?: unknown): JSONContent {
  if (read.type !== original.type) return read
  let attrs = read.attrs
  for (const key of LAYOUT) {
    if (original.attrs?.[key] == null || read.attrs?.[key] != null) continue
    if (key === 'textAlign' && columns && original.attrs[key] === (column ?? null)) continue
    attrs = { ...attrs, [key]: original.attrs[key] }
  }
  const columnsHere = read.type === 'table' ? (original.content?.[0]?.content ?? []).map(cell => cell.attrs?.textAlign ?? null) : columns
  let content = read.content
  if (read.content && original.content) {
    content = [...read.content]
    for (const [r, o] of pairChildren(read.content, original.content)) {
      content[r] = withLayout(read.content[r]!, original.content[o]!, columnsHere, read.type === 'tableRow' ? columnsHere?.[o] : undefined)
    }
  }
  return { ...read, ...(attrs ? { attrs } : {}), ...(content ? { content } : {}) }
}
/** The layout of a block and its descendants by place: what `withLayout` carries. */
const layoutOf = (node: JSONContent): unknown => [LAYOUT.map(key => node.attrs?.[key] ?? null), ...(node.content ?? []).map(layoutOf)]

function randomId(used: ReadonlySet<string>): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
  for (let length = 4; ; length++) {
    for (let attempt = 0; attempt < 32; attempt++) {
      const bytes = new Uint8Array(length)
      globalThis.crypto.getRandomValues(bytes)
      const id = `b${[...bytes].map(byte => alphabet[byte % alphabet.length]).join('')}`
      if (!used.has(id)) return id
    }
  }
}

function sanitizeLabelText(value: string): string {
  return value.replace(/`/g, '\'').replace(/[⟦⟧]/g, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function formatLabel(kind: string, title: string): string {
  const prefix = `${PROTECTED_LABEL_PREFIX}${sanitizeLabelText(kind)}`
  const clean = sanitizeLabelText(title)
  if (!clean) return prefix.slice(0, MAX_LABEL_LENGTH)
  const room = MAX_LABEL_LENGTH - prefix.length - 3
  const fitted = clean.length <= room ? clean : `${clean.slice(0, Math.max(1, room - 1)).trimEnd()}…`
  return `${prefix} „${fitted}“`
}

/** Whether a heading's Markdown already names it, `## Title {#id …}` (RequirementHeadingMarkdown on the server; the id may be any token of the block). */
const namesHeading = (markdown: string, id: string) => markdown.endsWith('}') && (markdown.includes(`#${id} `) || markdown.includes(`#${id}}`))
const HEADING_LINE = /^#{1,6}(?:[ \t]|$)/

export interface SessionItem {
  readonly kind: 'protected' | 'markdown'
  /** A heading the text names: its id was read from its line (`{#id}`), which is what it is known by wherever it stands. */
  named?: boolean
  /** A top-level heading's 1-based line in the text, for diagnostics. */
  readonly line?: number
  /** The same as an offset in its parsed segment (cached with it). */
  readonly offset?: number
  /** Protected fence id. */
  readonly id?: string
  /** Canonical Markdown of an editable block. */
  readonly key?: string
  readonly json: JSONContent
  /** The protected items and cells (P7) read back inside this block, by id. */
  readonly markers?: readonly string[]
}
interface OriginalItem extends SessionItem {
  readonly index: number
  /** Empty paragraphs that precede this block; Markdown cannot represent them. */
  readonly blanks: readonly JSONContent[]
  /** Reads as one block with a neighbour of its type unless a separator line stands between them. */
  readonly separate?: boolean
}
interface ScannedText {
  readonly items: SessionItem[]
  readonly errors: MarkdownSourceDiagnostic[]
  readonly warnings: MarkdownSourceDiagnostic[]
}

/**
 * Beyond this many LCS cells (16 MiB of table) only the common prefix and suffix are aligned: the
 * blocks in between count as replaced, which still applies correctly but reuses less original JSON.
 */
export const MAX_ALIGNMENT_CELLS = 4 * 1024 * 1024

/** Longest common subsequence of item pairs, with common prefix/suffix trimmed first. */
export function alignItems(left: readonly SessionItem[], right: readonly SessionItem[]): Array<[number, number]> {
  return align(left, right, (a, b) => a.kind === b.kind && (a.kind === 'protected' ? a.id === b.id : a.key === b.key))
}
function align<T>(left: readonly T[], right: readonly T[], equal: (a: T, b: T) => boolean = Object.is): Array<[number, number]> {
  let start = 0
  while (start < left.length && start < right.length && equal(left[start]!, right[start]!)) start++
  let leftEnd = left.length, rightEnd = right.length
  while (leftEnd > start && rightEnd > start && equal(left[leftEnd - 1]!, right[rightEnd - 1]!)) { leftEnd--; rightEnd-- }
  const pairs: Array<[number, number]> = []
  for (let index = 0; index < start; index++) pairs.push([index, index])
  const rows = leftEnd - start, columns = rightEnd - start
  if (rows && columns && rows * columns <= MAX_ALIGNMENT_CELLS) {
    const table = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1))
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = columns - 1; j >= 0; j--) {
        table[i]![j] = equal(left[start + i]!, right[start + j]!) ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
      }
    }
    let i = 0, j = 0
    while (i < rows && j < columns) {
      if (equal(left[start + i]!, right[start + j]!)) { pairs.push([start + i, start + j]); i++; j++ }
      else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++
      else j++
    }
  }
  for (let offset = 0; offset < left.length - leftEnd; offset++) pairs.push([leftEnd + offset, rightEnd + offset])
  return pairs
}

const conflictOpen = () => `<<<<<<< ${sourceStrings.mergeYours}`
const conflictClose = () => `>>>>>>> ${sourceStrings.mergeCurrent}`
const sameLines = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((line, index) => line === right[index])

/**
 * Three-way merge of lines (diff3): `mine` and `theirs` both changed `base`. A part only one side changed takes that change, a part
 * both changed alike takes it once, and a part both changed differently is written as a conflict between `<<<<<<< Váš návrh`,
 * `=======` and `>>>>>>> Aktuální verze` (its 1-based line in `conflicts`). Beyond MAX_ALIGNMENT_CELLS a side's changed middle
 * counts as rewritten as a whole, which can only widen a conflict.
 */
export function mergeLines(base: readonly string[], mine: readonly string[], theirs: readonly string[]): { lines: string[]; conflicts: number[] } {
  const matched = (side: readonly string[]) => {
    const at = new Int32Array(base.length).fill(-1)
    for (const [i, j] of align(base, side)) at[i] = j
    return at
  }
  const inMine = matched(mine), inTheirs = matched(theirs)
  const lines: string[] = [], conflicts: number[] = []
  const add = (part: readonly string[]) => { for (const line of part) lines.push(line) }
  let i = 0, j = 0, k = 0
  while (i < base.length || j < mine.length || k < theirs.length) {
    if (i < base.length && inMine[i] === j && inTheirs[i] === k) { lines.push(base[i]!); i++; j++; k++; continue }
    // The next base line both sides kept ends the changed part.
    let next = i
    while (next < base.length && (inMine[next]! < 0 || inTheirs[next]! < 0)) next++
    const mineEnd = next < base.length ? inMine[next]! : mine.length, theirsEnd = next < base.length ? inTheirs[next]! : theirs.length
    const was = base.slice(i, next), ours = mine.slice(j, mineEnd), current = theirs.slice(k, theirsEnd)
    if (sameLines(ours, was) || sameLines(ours, current)) add(current)
    else if (sameLines(current, was)) add(ours)
    else { conflicts.push(lines.length + 1); add([conflictOpen(), ...ours, '=======', ...current, conflictClose()]) }
    i = next; j = mineEnd; k = theirsEnd
  }
  return { lines, conflicts }
}

class SourceSession implements MarkdownSourceSession {
  text = ''
  protectedBlocks: readonly MarkdownSourceProtectedRange[] = []
  private readonly protectedMap = new Map<string, MarkdownSourceBlock>()
  private readonly original: MarkdownRichValue
  private readonly normalized: MarkdownRichValue
  private readonly registry: MarkdownPluginRegistry
  private readonly codec: MarkdownDocumentCodec<'rich'>
  private editor: Editor | null = null
  private items: OriginalItem[] = []
  private trailingBlanks: JSONContent[] = []
  private segmentCache = new Map<string, readonly SessionItem[]>()
  /** Carried image presentations by address, and inline components by the link or text they are written as (see `restore`). */
  private readonly presentations = new Map<string, unknown>()
  private readonly references = new Map<string, unknown>()
  /** The texts of components known by a symbol, to find them inside text. */
  private symbols = new Set<string>()
  /** The page as opened: the context a block is written in (a chart and the table it draws from). */
  private page: Node | undefined
  /** The page's tables a chart can draw from, by their id; a read cell's new id to the page's cell id. */
  private readonly linkedTables = new Map<string, JSONContent>()
  private readonly cellIds = new Map<string, string>()
  /** Items and cells protected inside an editable list or table (P7), by id: the marker's text, the type it is read as, the original. */
  private readonly markers = new Map<string, { readonly text: string; readonly type: string; readonly node: JSONContent; said?: string }>()
  /** The markers `restore` gave back in the block being read, and those it found changed or out of place (by id, the message). */
  private markersRead: string[] = []
  private markerIssues = new Map<string, string>()
  /** The page's blocks by their Markdown, to carry their layout; `null` where two of one text differ in it. */
  private layouts = new Map<string, JSONContent | null>()
  /** The top-level headings' attributes by id, and the ids the stored page has twice (not this session's to judge). */
  private readonly headings = new Map<string, Record<string, unknown>>()
  private readonly repeatedIds = new Set<string>()
  /** What a heading read from plain `## Title` holds. */
  private plainHeading: Record<string, unknown> = {}
  /** Headings an apply would strip of their name: errors of the last `merge`. */
  private stripped: MarkdownSourceDiagnostic[] = []
  private destroyed = false

  constructor(options: MarkdownSourceSessionOptions) {
    if (!isRecord(options)) throw new TypeError('Source session options are required.')
    this.original = clonePlainData(options.value)
    this.registry = new MarkdownPluginRegistry(options.plugins ?? [], 'rich')
    try {
      this.codec = new MarkdownDocumentCodec('rich', this.registry, { profile: 'rich' })
      this.normalized = this.codec.normalize(this.original)
      this.editor = createTiptapEditor({ element: null, editable: false, extensions: this.codec.extensions,
        content: { type: 'doc', content: [{ type: 'paragraph' }] } })
      readMarkdownLiterally(this.editor)
      this.analyze()
    } catch (error) {
      const errors = destroyEditor(this.editor)
      this.editor = null
      try { this.registry.destroy() } catch (cleanupError) { errors.push(cleanupError) }
      throw initializationFailure(error, errors)
    }
  }

  get blocks(): ReadonlyMap<string, MarkdownSourceBlock> { return this.protectedMap }

  mergeDraft(base: string, draft: string): MarkdownSourceMergeResult {
    if (this.destroyed) throw new Error('Source session is destroyed.')
    // Every session names its blocks anew: a fence of `base` followed by the very lines of a block here is that block.
    const baseLines = base.split('\n')
    const free = [...this.protectedMap.values()].filter(block => !block.inline).map(block => ({ id: block.id, lines: protectedFenceLines(block.id, block.label, block.text).slice(1) }))
    const ids = new Map<string, string>()
    baseLines.forEach((line, index) => {
      const id = PROTECTED_OPEN.exec(line)?.[1]
      const found = id && !ids.has(id) ? free.findIndex(block => block.lines.every((expected, offset) => baseLines[index + 1 + offset] === expected)) : -1
      if (found >= 0) ids.set(id!, free.splice(found, 1)[0]!.id)
    })
    // An item or cell's marker of `base` is the one here that reads the same but for its id.
    const inline = [...this.protectedMap.values()].filter(block => block.inline)
    const unnamed = (marker: string, id: string) => marker.replace(`⟦md-protected ${id}`, '⟦md-protected')
    for (const line of baseLines) {
      for (const match of line.matchAll(PROTECTED_MARKER)) {
        const found = ids.has(match[1]!) ? -1 : inline.findIndex(block => unnamed(block.text, block.id) === unnamed(match[0], match[1]!))
        if (found >= 0) ids.set(match[1]!, inline.splice(found, 1)[0]!.id)
      }
    }
    const renamed = (lines: string[]) => lines.map(line => {
      const id = ids.get(PROTECTED_OPEN.exec(line)?.[1] ?? '')
      return id ? protectedFenceLines(id, '')[0]! : line.replace(PROTECTED_MARKER, (marker, old: string) => ids.has(old) ? marker.replace(`⟦md-protected ${old}`, `⟦md-protected ${ids.get(old)}`) : marker)
    })
    const merged = mergeLines(renamed(baseLines), renamed(draft.split('\n')), this.text.split('\n'))
    return { text: merged.lines.join('\n'), diagnostics: merged.conflicts.map(line => this.conflict(line)) }
  }

  private conflict(line: number): MarkdownSourceDiagnostic {
    return { line, message: sourceStrings.mergeConflict, severity: 'error' }
  }

  pageTitleLinks(text: string): MarkdownSourcePageTitleLink[] { return pageTitleLinks(text) }

  apply(text: string, options: MarkdownSourceApplyOptions = {}): MarkdownSourceApplyResult {
    // A page the host found for `[[Název]]` (written by it as its link): known for this application only, as the page's own are.
    const added = (options.pageReferences ?? []).flatMap(node => {
      const key = pageKey(node.attrs?.url, node.attrs?.title)
      if (this.references.has(key)) return []
      this.references.set(key, { type: node.type, attrs: { ...node.attrs } })
      return [key]
    })
    try { return this.applyText(text) } finally { added.forEach(key => this.references.delete(key)) }
  }

  private applyText(text: string): MarkdownSourceApplyResult {
    if (this.destroyed) throw new Error('Source session is destroyed.')
    if (typeof text !== 'string') throw new TypeError('Source text must be a string.')
    if (text.length > MAX_MARKDOWN_TEXT_LENGTH) {
      return { ok: false, diagnostics: [{ line: 1, message: sourceStrings.sourceTooLarge, severity: 'error' }] }
    }
    // A marker the page shows itself (a sample of this feature) is its text, not a conflict.
    const shown = new Set(this.text.split('\n'))
    const markers = new Set([conflictOpen(), conflictClose()].filter(marker => !shown.has(marker)))
    const unresolved = text.split(/\r\n?|\n/).flatMap((line, index) => markers.has(line.trimEnd()) ? [this.conflict(index + 1)] : [])
    if (unresolved.length) return { ok: false, diagnostics: unresolved }
    const scanned = this.scan(text, true)
    // A heading named in the text is a heading of the page, and the only one of that name.
    const named = scanned.items.filter(item => item.named)
    for (const item of named) {
      const id = item.json.attrs!.headingId as string
      if (!this.headings.has(id)) scanned.errors.push({ line: item.line ?? 1, message: sourceStrings.unknownHeadingId(id), severity: 'error' })
    }
    // The scanner's own errors name a swallowed protected block more precisely.
    if (text !== this.text && !scanned.errors.length) scanned.errors.push(...this.fenceErrors(text))
    if (scanned.errors.length) return { ok: false, diagnostics: this.sorted([...scanned.errors, ...scanned.warnings]) }
    const content = this.merge(scanned.items)
    if (this.stripped.length) return { ok: false, diagnostics: this.sorted([...this.stripped, ...scanned.warnings]) }
    const owners = new Map<unknown, number>()
    for (const node of content) if (node.type === 'heading' && node.attrs?.headingId != null) owners.set(node.attrs.headingId, (owners.get(node.attrs.headingId) ?? 0) + 1)
    const twice = named.filter(item => owners.get(item.json.attrs!.headingId)! > 1 && !this.repeatedIds.has(item.json.attrs!.headingId as string))
    if (twice.length) {
      const last = new Map(twice.map(item => [item.json.attrs!.headingId as string, item.line ?? 1]))
      return { ok: false, diagnostics: this.sorted([...scanned.warnings, ...[...last].map(([id, line]) => ({ line, message: sourceStrings.duplicateHeadingId(id), severity: 'error' as const }))]) }
    }
    const originalContent = (this.normalized.document.content ?? []) as unknown[]
    if (sameJson(content, originalContent)) {
      return { ok: true, value: structuredClone(this.original), changed: false, diagnostics: this.sorted(scanned.warnings) }
    }
    const schemaPlugins = this.registry.schemaPlugins
    const value = structuredClone({
      format: RICH_FORMAT, version: 1,
      document: { ...this.normalized.document, content },
      ...(schemaPlugins.length ? { plugins: schemaPlugins.map(plugin => ({ id: plugin.id, version: plugin.version })) } : {}),
    }) as MarkdownRichValue
    // The codec's strict rich input boundary: plugin metadata, schema, content and builtin constraints.
    try { this.codec.parseRichDocument(value) }
    catch (error) {
      return { ok: false, diagnostics: this.sorted([...scanned.warnings, {
        line: 1, message: sourceStrings.invalidResultDocument(error instanceof Error ? error.message : String(error)), severity: 'error',
      }]) }
    }
    return { ok: true, value, changed: true, diagnostics: this.sorted(scanned.warnings) }
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.segmentCache.clear()
    const errors = destroyEditor(this.editor)
    this.editor = null
    try { this.registry.destroy() } catch (error) { errors.push(error) }
    if (errors.length) throw new AggregateError(errors, 'Source session cleanup failed.')
  }

  // -------------------------------------------------------------------------
  // Construction
  // -------------------------------------------------------------------------

  private analyze(): void {
    const editor = this.editor!
    const document = this.page = this.codec.parseRichDocument(this.normalized)
    const json = (this.normalized.document.content ?? []) as JSONContent[]
    const textSerializers = getTextSerializersFromSchema(editor.schema)
    const usedIds = new Set<string>()
    const pending: Array<{ index: number; node: Node; key?: string; comparable?: unknown; reason?: MarkdownSourceProtectionReason; blanks: JSONContent[]; separate?: boolean
      /** The items or cells protected alone inside this list or table (P7). */
      parts?: string[] }> = []
    let blanks: JSONContent[] = []

    // Only what one text stands for on the whole page is carried: an address shown in two sizes, or a page link that is
    // a reference in one place and a plain link in another, is left as Markdown reads it (the block that loses by it is protected).
    const ambiguous = new Set<string>()
    // `null` is the plain form (a default presentation, an ordinary link), which needs no carrying.
    const carry = (pool: Map<string, unknown>, key: string, value: unknown) => {
      if (pool.has(key) && !sameJson(pool.get(key), value)) ambiguous.add(key)
      else pool.set(key, value)
    }
    const keys = new Map<string, string | undefined>()
    const tables = new Set<string>()
    document.descendants(node => {
      // Two tables of one id (a pasted copy) are known by neither.
      if (node.type.name === 'table' && typeof node.attrs.chartRef === 'string') {
        if (tables.has(node.attrs.chartRef)) this.linkedTables.delete(node.attrs.chartRef)
        else { tables.add(node.attrs.chartRef); this.linkedTables.set(node.attrs.chartRef, node.toJSON() as JSONContent) }
      }
      if (node.type.name === 'image') carry(this.presentations, String(node.attrs.src), isDefaultImagePresentation(node.attrs.presentation) ? null : node.attrs.presentation)
      // An inline component written as one link or one text (a page reference, a YouTrack issue, an emoji) is known by it.
      if (node.isInline && node.isAtom && !node.isText) {
        const json = JSON.stringify(node.toJSON())
        if (!keys.has(json)) keys.set(json, this.identityKey(node))
        const key = keys.get(json)
        if (key !== undefined) carry(this.references, key, { type: node.type.name, attrs: { ...node.attrs } })
      }
      const link = node.isText ? node.marks.find(mark => mark.type.name === 'link') : undefined
      if (link) carry(this.references, pageKey(link.attrs.href, node.text), null)
    })
    for (const pool of [this.presentations, this.references]) {
      for (const [key, value] of pool) if (value === null || ambiguous.has(key)) pool.delete(key)
    }
    // A component known by one character (an emoji) is found inside text; one known by a word would take ordinary text. The
    // same character as text elsewhere on the page (outside code) is ambiguous: a typed one could be either.
    this.symbols = new Set([...this.references.keys()].filter(key => key.startsWith('\n') && [...graphemes.segment(key.slice(1))].length === 1
      && !/[\p{L}\p{N}\s]/u.test(key.slice(1))).map(key => key.slice(1)))
    if (this.symbols.size) document.descendants(node => {
      if (node.type.spec.code) return false
      if (node.isText && !node.marks.some(mark => mark.type.spec.code)) {
        for (const { segment } of graphemes.segment(node.text!)) if (this.symbols.delete(segment)) this.references.delete(pageKey('', segment))
      }
      return true
    })
    document.forEach(node => {
      const id = node.type.name === 'heading' ? node.attrs.headingId as unknown : null
      if (typeof id !== 'string') return
      if (this.headings.has(id)) this.repeatedIds.add(id)
      this.headings.set(id, { ...node.attrs })
    })
    const heading = this.codec.schema.nodes.heading
    if (heading) this.plainHeading = { ...heading.create({ level: 1 }).attrs }
    document.forEach((node, _offset, index) => {
      const reason = this.protectionReason(node)
      if (!reason && node.type.name === 'paragraph' && node.childCount === 0) { blanks.push(json[index]!); return }
      pending.push({ index, node, key: reason ? undefined : this.key(node), reason, blanks })
      blanks = []
    })
    this.trailingBlanks = blanks
    // Never pick an id that already occurs in editable text (e.g. a code sample about fences).
    for (const entry of pending) for (const match of entry.key?.matchAll(FENCE_ID_MENTION) ?? []) usedIds.add(match[1]!)

    const protect =(entry: typeof pending[number], reason: MarkdownSourceProtectionReason) => {
      const id = randomId(usedIds)
      usedIds.add(id)
      entry.reason = reason
      let text = entry.key
      try { text ??= this.key(entry.node) } catch { text = '' }
      this.protectedMap.set(id, deepFreezePlainData({ id, label: this.label(entry.node, textSerializers), text, kind: entry.node.type.name, reason,
        node: deepFreezePlainData(clonePlainData(json[entry.index]!)) }))
      return id
    }
    // A list or table whose other items or cells are text protects only those that are not (P7).
    const protectParts = (entry: typeof pending[number], reason: MarkdownSourceProtectionReason) => {
      const found = this.protectParts(entry.node, json[entry.index]!, reason, usedIds, textSerializers)
      if (found) Object.assign(entry, { key: found.key, parts: found.ids, reason: undefined })
      return !!found
    }
    const ids = new Map<number, string>()
    for (const entry of pending) if (entry.reason && !protectParts(entry, entry.reason)) ids.set(entry.index, protect(entry, entry.reason))

    // Actual round trip, checked on the whole text: a block that does not come back as itself
    // (ignoring heading ids and list tightness) is protected. The block alone decides the reason:
    // failing alone is 'round-trip', failing only next to its neighbours (adjacent lists merge) is 'merge'.
    // Parsing the whole text once instead of every block alone keeps large pages fast.
    // A block whose text reads back as the same block written differently (a list's tightness) is shown as read back.
    const reread = new Set<typeof pending[number]>()
    for (let pass = 0; pass <= 2 * pending.length; pass++) {
      const layouts = new Map<string, JSONContent | null>()
      for (const entry of pending) {
        if (ids.has(entry.index)) continue
        const known = layouts.get(entry.key!)
        layouts.set(entry.key!, known === undefined || (known && sameJson(layoutOf(known), layoutOf(json[entry.index]!))) ? json[entry.index]! : null)
      }
      // A segment read with other layouts is read again.
      if (layouts.size !== this.layouts.size || [...layouts].some(([key, known]) => this.layouts.get(key) !== known)) this.segmentCache.clear()
      this.layouts = layouts
      this.items = pending.map(entry => ({
        index: entry.index, json: json[entry.index]!, blanks: entry.blanks, separate: entry.separate,
        ...(ids.has(entry.index) ? { kind: 'protected' as const, id: ids.get(entry.index)! } : { kind: 'markdown' as const, key: entry.key!, ...(entry.parts ? { markers: entry.parts } : {}) }),
      }))
      this.render()
      const scanned = this.scan(this.text)
      // A block whose own text does not read (a link of a kind the editor does not know) is protected, so it never keeps the page closed.
      const unread = scanned.errors.length ? pending.filter(entry => !ids.has(entry.index) && !this.reads(entry.key!)) : []
      if (scanned.errors.length && !unread.length) throw new Error(`Source session produced an invalid text: ${scanned.errors[0]!.message}`)
      const matched = new Map(alignItems(this.items, scanned.items))
      let rewritten = false
      const failing = unread.length ? unread : pending.filter((entry, position) => {
        if (ids.has(entry.index)) return false
        const counterpart = matched.get(position)
        if (counterpart === undefined) {
          const key = reread.has(entry) ? undefined : this.roundTrip(entry.node, entry.key!)
          reread.add(entry)
          if (key === undefined) return true
          // Reads back alone but not here: it joins a neighbour (two lists of a kind). A separator line keeps them apart.
          if (key === entry.key) {
            if (entry.separate) return true
            entry.separate = true
          } else entry.key = key
          rewritten = true
          return false
        }
        // A heading that holds more than its text says and is not named in it (a requirement without a lasting id) would be
        // known by its place only: it stays protected.
        if (entry.node.type.name === 'heading' && !scanned.items[counterpart]!.named && this.holdsMore(entry.node.attrs)) return true
        entry.comparable ??= comparable(entry.node.toJSON())
        // A protected item or cell comes back as stored; the block is compared with its attributes' defaults, as the page's.
        const read = scanned.items[counterpart]!.json
        try { return !sameJson(comparable(entry.parts ? this.withDefaults(read) : read), entry.comparable) } catch { return true }
      })
      if (!failing.length && !rewritten) {
        this.items.forEach((item, position) => { item.named = scanned.items[matched.get(position) ?? -1]?.named })
        return
      }
      for (const entry of failing) {
        const reason = this.roundTrip(entry.node, entry.key!) === undefined ? 'round-trip' : 'merge'
        if (!entry.parts && reason === 'round-trip' && protectParts(entry, reason)) continue
        // Its parts did not hold in its place: the whole block is protected, with its own text.
        if (entry.parts) {
          for (const id of entry.parts) { this.protectedMap.delete(id); this.markers.delete(id) }
          entry.parts = undefined
          entry.key = undefined
        }
        ids.set(entry.index, protect(entry, reason))
      }
    }
    throw new Error('Source session could not stabilize protected blocks.')
  }

  /**
   * P7: a list or table whose items or cells are text but for some protects only those, each as its marker in its place. An item is
   * text when a list of only it reads back as itself, a cell when its blocks do; the block with the markers must read back as itself
   * too. Undefined, and nothing kept, when none or every one of them is text.
   */
  private protectParts(node: Node, json: JSONContent, reason: MarkdownSourceProtectionReason, used: Set<string>,
    serializers: ReturnType<typeof getTextSerializersFromSchema>): { key: string; ids: string[] } | undefined {
    const table = node.type.name === 'table'
    if (!table && !ITEM_LISTS.has(node.type.name)) return undefined
    const children: Array<{ path: [number] | [number, number]; node: Node }> = []
    if (table) node.forEach((row, _offset, r) => row.forEach((cell, _cellOffset, c) => children.push({ path: [r, c], node: cell })))
    else node.forEach((item, _offset, index) => children.push({ path: [index], node: item }))
    const lossy = (blocks: readonly Node[]) => this.codec.getMarkdownLossy(this.codec.schema.topNodeType.create(null, blocks), { ignoreIdentity: true })
    const text = (child: Node) => {
      try {
        if (table) return !lossy([...child.content.content]) && child.content.content.every(block => this.roundTrip(block, this.key(block)) !== undefined)
        const alone = node.type.create(node.attrs, [child])
        return !lossy([alone]) && this.roundTrip(alone, this.key(alone)) !== undefined
      } catch { return false }
    }
    // One reading of the whole block tells which items or cells do not come back; read in another shape, each is checked alone.
    const shape = (block: JSONContent | undefined) => table ? block?.content?.map(row => row.content?.length ?? 0).join() : String(block?.content?.length)
    let read: JSONContent[] | undefined
    try {
      const parsed = this.parse(this.key(node))
      const whole = node.toJSON() as JSONContent
      const block = parsed.childCount === 1 ? this.withDefaults(withLayout(this.restore(parsed.child(0).toJSON() as JSONContent, true), whole)) : undefined
      if (block && shape(block) === shape(whole)) read = table ? block.content!.flatMap(row => row.content ?? []) : block.content
    } catch { read = undefined }
    const kept = children.filter((child, index) => read ? !sameJson(comparable(read[index]), comparable(child.node.toJSON())) : !text(child.node))
    if (!kept.length || kept.length === children.length) return undefined
    const substitute = structuredClone(json)
    const ids: string[] = []
    for (const child of kept) {
      const id = randomId(used)
      used.add(id)
      ids.push(id)
      const original = child.path.length === 1 ? json.content![child.path[0]] : json.content![child.path[0]]!.content![child.path[1]!]
      const marker = protectedMarker(id, this.label(child.node, serializers))
      this.markers.set(id, { text: marker, type: child.node.type.name, node: deepFreezePlainData(clonePlainData(original!)) })
      const place = child.path.length === 1 ? substitute.content! : substitute.content![child.path[0]]!.content!
      place[child.path.at(-1)!] = { type: child.node.type.name, ...(original!.attrs ? { attrs: original!.attrs } : {}), content: [{ type: 'paragraph', content: [{ type: 'text', text: marker }] }] }
    }
    const undo = () => { for (const id of ids) this.markers.delete(id) }
    try {
      const key = this.key(this.codec.schema.nodeFromJSON(substitute))
      const parsed = this.parse(key)
      this.markersRead = []
      const read = parsed.childCount === 1 ? this.restore(parsed.child(0).toJSON() as JSONContent, true) : undefined
      const whole = node.toJSON() as JSONContent
      if (!read || this.markersRead.length !== ids.length || !sameJson(comparable(this.withDefaults(withLayout(read, whole))), comparable(whole))) { undo(); return undefined }
      kept.forEach((child, index) => {
        const id = ids[index]!
        const at = key.indexOf(`⟦md-protected ${id} `)
        const lossyAlone = (() => { try { return lossy(table ? [...child.node.content.content] : [node.type.create(node.attrs, [child.node])]) } catch { return true } })()
        this.protectedMap.set(id, deepFreezePlainData({ id, label: this.label(child.node, serializers), text: key.slice(at, key.indexOf('⟧', at) + 1),
          kind: child.node.type.name, reason: lossyAlone ? 'lossy' : reason === 'lossy' ? 'round-trip' : reason, node: this.markers.get(id)!.node, inline: true }))
      })
      return { key, ids }
    } catch { undo(); return undefined }
  }

  private protectionReason(node: Node): MarkdownSourceProtectionReason | undefined {
    if (node.type.name === 'codeBlock' && /^md-protected/i.test(String(node.attrs.language ?? ''))) return 'reserved-code'
    // A table GFM cannot carry is written as ```a-table (dialect §4.12): the round trip decides what that fence keeps.
    if (node.type.name === 'table') return undefined
    // Heading ids (see merge), image presentation and page references (see restore) are carried separately, so their loss does not protect a block.
    // A chart is checked with the table it draws from, which its Markdown names ({#id}) and the source reads with it.
    const tableId = isRecord(node.attrs.data) && isRecord(node.attrs.data.source) ? node.attrs.data.source.tableId : undefined
    // Only the table's structure and cell ids: its own presentation (colours, widths) is the table block's to answer for.
    let table: Node | undefined
    if (typeof tableId === 'string') this.page?.forEach(block => { if (block.type.name === 'table' && block.attrs.chartRef === tableId) table ??= block })
    const structure = (json: JSONContent): JSONContent => ({ type: json.type, ...(json.text !== undefined ? { text: json.text } : {}),
      ...(json.attrs?.chartRef ? { attrs: { chartRef: json.attrs.chartRef } } : {}), ...(json.content ? { content: json.content.map(structure) } : {}) })
    const linked = table ? [this.codec.schema.nodeFromJSON(structure(table.toJSON() as JSONContent)), node] : [node]
    return this.codec.getMarkdownLossy(this.codec.schema.topNodeType.create(null, linked), { ignoreIdentity: true }) ? 'lossy' : undefined
  }

  /** JSON as the schema holds it, every attribute's default filled in (`toJSON` of the page's own nodes). */
  private withDefaults(json: JSONContent): JSONContent {
    return this.codec.schema.nodeFromJSON(json).toJSON() as JSONContent
  }

  /** A block's Markdown; `attrs` are a read heading's once `restore` gave it its aliases. */
  private key(node: Node, attrs: Record<string, unknown> = node.attrs, context: Node | undefined = this.page): string {
    const markdown = this.codec.serializeMarkdown(this.editor!, node, context).replace(/\n+$/, '')
    // A heading with aliases names itself, so they follow it by its id. Without a reader of the form it does not read back and stays protected.
    const id = node.type.name === 'heading' && attrs.aliases ? attrs.headingId as unknown : null
    return typeof id === 'string' && !markdown.includes('\n') && !namesHeading(markdown, id) ? `${markdown} {#${id}}` : markdown
  }

  /** Whether a heading holds more than `## Title` says (and its id and layout, carried apart): aliases, a host's attributes. */
  private holdsMore(attrs: Record<string, unknown>): boolean {
    return Object.keys(attrs).some(name => name !== 'level' && name !== 'headingId' && !(LAYOUT as readonly string[]).includes(name)
      && !sameJson(attrs[name] ?? null, this.plainHeading[name] ?? null))
  }

  /** Markdown as the source reads it: runs of spaces inside a line are kept, not collapsed like HTML. */
  private parse(markdown: string): Node {
    return this.codec.parseMarkdown(this.editor!, markdown, { preserveWhitespace: true })
  }

  /**
   * Gives a block read from Markdown back what its text identifies but cannot say: an image with an
   * address the page already shows gets that image's presentation (size, crop, caption), and a link
   * with the address and title of a page reference of the page (and no tooltip of its own) is that reference again.
   */
  private restore(read: JSONContent, top = false): JSONContent {
    // P7: an item or cell that is the marker of a protected one is that one again; it is put in after the rest is read.
    const kept = top && this.markers.size && (ITEM_LISTS.has(read.type!) || read.type === 'table') ? this.protectedChildren(read) : []
    const restored = this.restoreRead(read, top)
    if (!kept.length) return restored
    const content = [...restored.content ?? []]
    for (const { path, node } of kept) {
      if (path.length === 1) content[path[0]!] = node
      else content[path[0]!] = { ...content[path[0]!], content: (content[path[0]!]!.content ?? []).map((cell, index) => index === path[1] ? node : cell) }
    }
    return { ...restored, content }
  }

  /** The items or cells of a read list or table that are markers of protected ones, with the originals (P7). */
  private protectedChildren(read: JSONContent): Array<{ path: number[]; node: JSONContent }> {
    const found: Array<{ path: number[]; node: JSONContent }> = []
    const visit = (child: JSONContent, path: number[]) => {
      const only = child.content?.length === 1 ? child.content[0] : undefined
      const leaf = only?.type === 'paragraph' && only.content?.length === 1 ? only.content[0] : undefined
      const text = leaf?.type === 'text' && !leaf.marks?.length ? leaf.text ?? '' : ''
      const id = MARKER_AT_START.exec(text)?.[1]
      const known = id ? this.markers.get(id) : undefined
      if (!known) return
      // What its line says beside the marker (a task's box, a cell's span in ```a-table) is the item's too: it stays as first read.
      const said = JSON.stringify(Object.entries(child.attrs ?? {}).filter(([key, item]) => item != null && key !== 'align' && !(LAYOUT as readonly string[]).includes(key)).sort())
      if (text !== known.text) this.markerIssues.set(id!, sourceStrings.protectedBlockContentChanged(id!, this.protectedMap.get(id!)?.text ?? known.text))
      else if (child.type !== known.type) this.markerIssues.set(id!, sourceStrings.protectedItemMisplaced(id!))
      else if (known.said !== undefined && known.said !== said) this.markerIssues.set(id!, sourceStrings.protectedItemStateChanged(id!))
      else { known.said ??= said; this.markersRead.push(id!); found.push({ path, node: known.node }) }
    }
    if (read.type === 'table') read.content?.forEach((row, r) => row.content?.forEach((cell, c) => visit(cell, [r, c])))
    else read.content?.forEach((item, index) => visit(item, [index]))
    return found
  }

  /**
   * A known marker left as text (changed, or not a whole item or cell of a top-level list or table) is the reader's mistake (P7), and so
   * is a marker of an id the page has none of (its id changed): applied, its text would replace the protected item. One the page's own
   * text shows (a sample of this feature) is text.
   */
  private strayMarkers(node: JSONContent): void {
    for (const match of node.type === 'text' ? node.text!.matchAll(MARKER_ID) : []) {
      const id = match[1]!
      if (this.markerIssues.has(id)) continue
      if (this.markers.has(id)) this.markerIssues.set(id, sourceStrings.protectedItemMisplaced(id))
      else if (!this.text.includes(match[0])) this.markerIssues.set(id, sourceStrings.unknownProtectedBlock(id))
    }
    node.content?.forEach(child => this.strayMarkers(child))
  }

  private restoreRead(read: JSONContent, top: boolean): JSONContent {
    // A top-level heading its line names (`{#id}`) is the page's heading of that id: named alone it holds what that one held;
    // with more in its block it holds that, the aliases (which the block does not say) and what the host makes of the change.
    // Its text is restored as any other (a page reference in it).
    if (top && read.type === 'heading') {
      const node = read.content ? { ...read, content: read.content.flatMap(child => this.restoreInline(child)) } : read
      const id = node.attrs?.headingId as unknown
      const original = typeof id === 'string' && !this.repeatedIds.has(id) ? this.headings.get(id) : undefined
      if (!original) return node
      if (!this.holdsMore(node.attrs!)) return { ...node, attrs: { ...original, level: node.attrs!.level } }
      const attrs = { ...node.attrs, aliases: original.aliases }
      const storages = Object.values(this.editor!.storage as unknown as Record<string, { markdown?: { headingRead?: (attrs: Record<string, unknown>, original: Record<string, unknown>) => Record<string, unknown> } } | undefined>)
      const host = storages.find(storage => typeof storage?.markdown?.headingRead === 'function')?.markdown!.headingRead
      return { ...node, attrs: host ? host(attrs, original) : attrs }
    }
    let node = read
    // Code is code: nothing in it is a component.
    if (this.codec.schema.nodes[node.type!]?.spec.code) return node
    // A table a chart draws from is known by its id ({#id}): its rows and cells keep their ids by position, which Markdown
    // reads anew (dialect N4), and a chart read with it points at them again. A table or chart that moved is the same one.
    const original = node.type === 'table' && typeof node.attrs?.chartRef === 'string' ? this.linkedTables.get(node.attrs.chartRef) : undefined
    if (original) node = withLayout(this.withCellIds(node, original), original)
    const source = node.type === 'chart' && isRecord(node.attrs?.data) && isRecord(node.attrs.data.source) ? node.attrs.data.source : undefined
    if (source && Array.isArray(source.cells)) {
      const cells = (source.cells as unknown[][]).map(row => row.map(id => (typeof id === 'string' && this.cellIds.get(id)) || id))
      node = { ...node, attrs: { ...node.attrs, data: { ...node.attrs!.data as JsonRecord, source: { ...source, cells } } } }
    }
    if (node.type === 'image' && isDefaultImagePresentation(node.attrs?.presentation) && this.presentations.has(String(node.attrs?.src))) {
      return { ...node, attrs: { ...node.attrs, presentation: this.presentations.get(String(node.attrs?.src)) } }
    }
    return node.content ? { ...node, content: node.content.flatMap(child => this.restoreInline(child)) } : node
  }

  /**
   * Text that is an inline component of the page as it is written: a link with the address and text of a page reference or a
   * YouTrack issue (and no tooltip of its own) is that component again, and so is the character of an emoji inside text.
   */
  private restoreInline(node: JSONContent): JSONContent[] {
    if (node.type !== 'text') return [this.restore(node)]
    const link = node.marks?.find(mark => mark.type === 'link')
    if (link) {
      const reference = !link.attrs?.title && this.references.get(pageKey(link.attrs?.href, node.text))
      if (!reference) return [node]
      const marks = node.marks!.filter(mark => mark !== link)
      return [{ ...reference as JSONContent, ...(marks.length ? { marks } : {}) }]
    }
    if (!this.symbols.size || node.marks?.some(mark => mark.type === 'code')) return [node]
    // Whole characters only: 👍 is not the start of 👍🏽, nor 🇨 of 🇨🇿.
    const parts: JSONContent[] = []
    let text = ''
    for (const { segment } of graphemes.segment(node.text!)) {
      if (!this.symbols.has(segment)) { text += segment; continue }
      if (text) parts.push({ ...node, text })
      text = ''
      parts.push({ ...this.references.get(pageKey('', segment)) as JSONContent, ...(node.marks?.length ? { marks: node.marks } : {}) })
    }
    if (!parts.length) return [node]
    if (text) parts.push({ ...node, text })
    return parts
  }

  /** A read table or chart with what it refers to on the page (the charts drawing from the table, the chart's table), to be written in. */
  private linkContext(node: Node): Node {
    const partners: Node[] = []
    const source = isRecord(node.attrs.data) && isRecord(node.attrs.data.source) ? node.attrs.data.source.tableId : undefined
    this.page?.forEach(block => {
      const draws = isRecord(block.attrs.data) && isRecord(block.attrs.data.source) ? block.attrs.data.source.tableId : undefined
      if (node.type.name === 'table' && block.type.name === 'chart' && draws === node.attrs.chartRef) partners.push(block)
      if (node.type.name === 'chart' && block.type.name === 'table' && block.attrs.chartRef === source) partners.push(block)
    })
    return this.codec.schema.topNodeType.create(null, node.type.name === 'chart' ? [...partners, node] : [node, ...partners])
  }

  /** A read table with the ids of the page's table in the same places; a read cell's id maps to the page's (`cellIds`). */
  private withCellIds(read: JSONContent, original: JSONContent): JSONContent {
    return { ...read, content: (read.content ?? []).map((row, r) => {
      const was = original.content?.[r]
      const id = (node: JSONContent | undefined) => typeof node?.attrs?.chartRef === 'string' ? node.attrs.chartRef : undefined
      return { ...row, ...(id(was) ? { attrs: { ...row.attrs, chartRef: id(was) } } : {}), content: (row.content ?? []).map((cell, c) => {
        const kept = id(was?.content?.[c])
        if (!kept) return cell
        if (id(cell)) this.cellIds.set(id(cell)!, kept)
        return { ...cell, attrs: { ...cell.attrs, chartRef: kept } }
      }) }
    }) }
  }

  /** The link or the text an inline component reads back as, when it is one: its key for `restoreInline`. */
  private identityKey(node: Node): string | undefined {
    try {
      const read = this.parse(this.codec.serializeMarkdown(this.editor!, this.codec.schema.nodes.paragraph!.create(null, [node.mark([])]))).firstChild
      const text = read?.childCount === 1 ? read.firstChild : null
      const link = text?.marks.find(mark => mark.type.name === 'link')
      if (!text?.isText || text.marks.length > (link ? 1 : 0) || link?.attrs.title) return undefined
      return pageKey(link?.attrs.href ?? '', text.text)
    } catch { return undefined }
  }

  private reads(markdown: string): boolean {
    try { this.parse(markdown); return true } catch { return false }
  }

  /** The Markdown of the block that `markdown` alone reads back, when that is `node` again. */
  private roundTrip(node: Node, markdown: string): string | undefined {
    try {
      const parsed = this.parse(markdown)
      const read = parsed.childCount === 1 ? this.restore(parsed.child(0).toJSON() as JSONContent, true) : undefined
      if (!read) return undefined
      const key = this.key(parsed.child(0), read.attrs)
      const known = this.layouts.get(key)
      // A protected item or cell (P7) comes back as stored: compared with every attribute's default, as the page's node.
      return sameJson(comparable(this.withDefaults(known ? withLayout(read, known) : read)), comparable(node.toJSON())) ? key : undefined
    } catch { return undefined }
  }

  private label(node: Node, textSerializers: ReturnType<typeof getTextSerializersFromSchema>): string {
    const moduleLabel = (this.editor!.storage as unknown as Record<string, { label?: unknown } | undefined>)[node.type.name]?.label
    const kind = KIND_LABELS[node.type.name] ?? (typeof moduleLabel === 'string' && moduleLabel ? moduleLabel : sourceStrings.kindUnknown(node.type.name))
    const data = isRecord(node.attrs.data) ? node.attrs.data : undefined
    const text = (value: unknown) => typeof value === 'string' ? value : ''
    let title = text(data?.title) || text(data?.name)
    if (!title && Array.isArray(data?.contacts)) title = data.contacts.map(contact => isRecord(contact) ? text(contact.name) : '').filter(Boolean).join(', ')
    if (!title && node.type.name === 'image') title = text(node.attrs.alt) || text(node.attrs.title) || text(node.attrs.src).split(/[/?#]/).filter(Boolean).pop() || ''
    if (!title && node.type.name === 'codeBlock') title = text(node.attrs.language)
    if (!title && node.type.name !== 'image') title = text(node.attrs.title)
    if (!title) {
      try {
        const plain = getText(this.codec.schema.topNodeType.create(null, [node]), { blockSeparator: '\n', textSerializers })
        title = plain.split('\n').map(line => line.trim()).find(Boolean) ?? ''
        if (node.isAtom) title = title.split(' · ')[0]!
      } catch { title = '' }
    }
    return formatLabel(kind, title)
  }

  private render(): void {
    const chunks: string[] = []
    const ranges: MarkdownSourceProtectedRange[] = []
    let line = 1
    let previous: OriginalItem | undefined
    for (const item of this.items) {
      if (previous && (item.separate || previous.separate) && item.kind === 'markdown' && previous.kind === 'markdown' && item.json.type === previous.json.type) {
        chunks.push(BLOCK_SEPARATOR)
        line += 2
      }
      previous = item
      let chunk: string
      if (item.kind === 'protected') {
        const block = this.protectedMap.get(item.id!)!
        const lines = protectedFenceLines(block.id, block.label, block.text)
        chunk = lines.join('\n')
        ranges.push(Object.freeze({ id: block.id, startLine: line, endLine: line + lines.length - 1, label: block.label, text: block.text }))
      } else {
        chunk = item.key!
        // An item or cell's marker is a span of its line (P7).
        const chunkLines = chunk.split('\n')
        for (const id of item.markers ?? []) {
          const block = this.protectedMap.get(id)!
          const at = chunkLines.findIndex(text => text.includes(block.text))
          const column = chunkLines[at]!.indexOf(block.text) + 1
          ranges.push(Object.freeze({ id, startLine: line + at, endLine: line + at, startColumn: column, endColumn: column + block.text.length, label: block.label, text: block.text }))
        }
      }
      chunks.push(chunk)
      line += chunk.split('\n').length + 1
    }
    this.text = chunks.length ? `${chunks.join('\n\n')}\n` : ''
    this.protectedBlocks = Object.freeze(ranges)
  }

  // -------------------------------------------------------------------------
  // Apply
  // -------------------------------------------------------------------------

  /**
   * Own line scanner: protected fences and reserved `md-protected` fences outside code.
   */
  private scan(text: string, strict = false): ScannedText {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const items: SessionItem[] = []
    const errors: MarkdownSourceDiagnostic[] = []
    const warnings: MarkdownSourceDiagnostic[] = []
    const seen = new Map<string, number>()
    /** Where each protected item or cell (P7) was read first. */
    const seenMarkers = new Map<string, number>()
    let segment: string[] = []
    let segmentStart = 1
    let fence: { char: string; length: number; line: number } | null = null

    const cache = new Map<string, readonly SessionItem[]>()
    const isList = (item: SessionItem | undefined) => item?.kind === 'markdown' && LISTS.has(item.json.type!)
    /** Where a separator line stood after a list, until the block after it is known: not a list, and the line is text. */
    let separator: number | undefined
    const settle = () => {
      if (separator === undefined) return
      if (!isList(items[separator])) {
        const node = this.parse(`\\${BLOCK_SEPARATOR}`).child(0)
        items.splice(separator, 0, { kind: 'markdown', key: this.key(node), json: deepFreezePlainData(node.toJSON() as JSONContent) })
      }
      separator = undefined
    }
    const flush = (nextStart: number) => {
      const markdown = segment.join('\n')
      const cached = this.segmentCache.get(markdown) ?? cache.get(markdown)
      const start = segmentStart
      // The lines of the segment that hold an item or cell's marker, in order: the n-th use of a marker is on the n-th.
      const markerLines = (id: string) => segment.flatMap((text, index) => text.includes(`⟦md-protected ${id}`) ? [start + index] : [])
      const place = (parsed: readonly SessionItem[]) => {
        items.push(...parsed.map(item => item.offset === undefined ? item : { ...item, line: start + item.offset }))
        const used = new Map<string, number>()
        for (const id of parsed.flatMap(item => item.markers ?? [])) {
          const nth = used.get(id) ?? 0
          used.set(id, nth + 1)
          const line = markerLines(id)[nth] ?? start
          if (seenMarkers.has(id)) errors.push({ line, column: 1, severity: 'error', message: sourceStrings.duplicateProtectedBlock(id, seenMarkers.get(id)!) })
          else seenMarkers.set(id, line)
        }
      }
      if (cached) { place(cached); cache.set(markdown, cached) }
      else if (markdown.trim()) {
        try {
          const parsed: SessionItem[] = []
          const read = () => this.parse(markdown)
          // Strict for what the reader wrote (5.4): an unknown or invalid `a-` component is an error on its line, not a code block
          // that replaces it on save. Opening reads leniently: a chart whose table stands in another, protected segment is
          // protected by the round trip, and an untouched segment is taken from the cache of what opening read.
          const { result, errors: refused } = loadedMarkdownDialect()?.withMarkdownDialectSession(strict, read) ?? { result: read(), errors: [] }
          for (const issue of refused) errors.push({ line: start + issue.line - 1, column: issue.column, message: issue.message, severity: 'error' })
          // Where each top-level heading's line is: the heading lines outside code, in order (when every heading is such a line).
          let code: string | null = null
          const headingLines = segment.flatMap((text, index) => {
            const mark = FENCE_OPEN.exec(text)?.[2]
            if (code ? mark?.startsWith(code) : mark) { code = code ? null : mark!; return [] }
            return !code && HEADING_LINE.test(text) ? [index] : []
          })
          let headings = 0
          result.forEach(node => { if (node.type.name === 'heading') headings++ })
          let heading = 0
          this.markerIssues = new Map()
          result.forEach(node => {
            if (node.type.name === 'paragraph' && node.childCount === 0 && !node.attrs.textAlign) return
            this.markersRead = []
            const json = this.restore(node.toJSON() as JSONContent, true)
            this.strayMarkers(json)
            const markers = this.markersRead
            // A table or chart that got its page ids back is written with them, as the page's own block is.
            const linked = json.type === 'chart' || (json.type === 'table' && json.attrs?.chartRef) ? this.codec.schema.nodeFromJSON(json) : undefined
            const key = linked ? this.key(linked, json.attrs, this.linkContext(linked)) : this.key(node, json.attrs)
            const known = this.layouts.get(key)
            const item: SessionItem = { kind: 'markdown', key, json: deepFreezePlainData(known ? withLayout(json, known) : json), ...(markers.length ? { markers } : {}) }
            if (node.type.name !== 'heading') { parsed.push(item); return }
            // Markdown reads no heading id but from a heading's own block: such a heading is named.
            const offset = headings === headingLines.length ? headingLines[heading++] : undefined
            parsed.push({ ...item, ...(node.attrs.headingId != null ? { named: true } : {}), ...(offset !== undefined ? { offset } : {}) })
          })
          place(parsed)
          for (const [id, message] of this.markerIssues) errors.push({ line: markerLines(id)[0] ?? start, column: 1, message, severity: 'error' })
          // A refused construct is reported again when its text is read again.
          if (!refused.length && !this.markerIssues.size) cache.set(markdown, parsed)
        } catch (error) {
          errors.push({ line: segmentStart, message: sourceStrings.markdownParseFailed(error instanceof Error ? error.message : String(error)), severity: 'error' })
        }
      }
      if (items.length > (separator ?? Infinity)) settle()
      segment = []
      segmentStart = nextStart
    }

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]!
      const lineNumber = index + 1
      if (fence) {
        segment.push(line)
        const close = FENCE_OPEN.exec(line)
        if (close && close[2]![0] === fence.char && close[2]!.length >= fence.length && !close[3]!.trim()) fence = null
        else {
          // Session ids are random: a known fence inside code means a broken code fence swallowed it.
          const swallowed = PROTECTED_OPEN.exec(line)
          if (swallowed && this.protectedMap.has(swallowed[1]!)) {
            errors.push({ line: lineNumber, column: 1, severity: 'error',
              message: sourceStrings.protectedBlockInsideUnclosedCode(swallowed[1]!, fence.line, fence.char.repeat(fence.length)) })
          }
        }
        continue
      }
      const open = FENCE_OPEN.exec(line)
      if (open && /^md-protected/i.test(open[3]!.trim())) {
        const strict = PROTECTED_OPEN.exec(line)
        if (!strict) {
          errors.push({ line: lineNumber, column: open[1]!.length + 1, severity: 'error',
            message: sourceStrings.protectedLanguageReserved })
          segment.push(line)
          fence = { char: open[2]![0]!, length: open[2]!.length, line: lineNumber }
          continue
        }
        flush(lineNumber)
        const id = strict[1]!
        const idColumn = line.indexOf(' ') + 2
        const found = this.protectedMap.get(id)
        // An item or cell's id (P7) is no fence's.
        const block = found?.inline ? undefined : found
        // The whole block must stand as written: its label and text are a view of the node, not a place to edit it.
        const expected = block ? protectedFenceLines(id, block.label, block.text) : []
        const damaged = expected.findIndex((expectedLine, offset) => index + offset >= lines.length || !sameProtectedLine(lines[index + offset]!, expectedLine))
        if (!block) {
          errors.push({ line: lineNumber, column: idColumn, message: sourceStrings.unknownProtectedBlock(id), severity: 'error' })
        } else if (seen.has(id)) {
          errors.push({ line: lineNumber, column: idColumn, severity: 'error',
            message: sourceStrings.duplicateProtectedBlock(id, seen.get(id)!) })
        } else {
          seen.set(id, lineNumber)
          if (damaged < 0) { items.push({ kind: 'protected', id, json: block.node as JSONContent }); settle() }
          else if (damaged === expected.length - 1) {
            errors.push({ line: Math.min(lineNumber + damaged, lines.length), column: 1, severity: 'error',
              message: sourceStrings.protectedBlockMustClose(id) })
          } else {
            errors.push({ line: Math.min(lineNumber + damaged, lines.length), column: 1, severity: 'error',
              message: sourceStrings.protectedBlockContentChanged(id, expected[damaged]!) })
          }
        }
        index = block && damaged < 0 ? index + expected.length - 1 : this.protectedFenceEnd(lines, index)
        segmentStart = index + 2
        continue
      }
      if (open && !(open[2]![0] === '`' && open[3]!.includes('`'))) {
        fence = { char: open[2]![0]!, length: open[2]!.length, line: lineNumber }
        segment.push(line)
        continue
      }
      // A separator line on its own between two lists: they are read apart. Anywhere else the line is the writer's text
      // (after a list it waits for what follows: `settle`).
      if (line === BLOCK_SEPARATOR && !lines[index - 1]?.trim() && !lines[index + 1]?.trim()) {
        flush(lineNumber)
        // One line separates: a second one right after it is the writer's.
        if (separator === undefined && isList(items[items.length - 1])) {
          separator = items.length
          segmentStart = lineNumber + 1
          continue
        }
      }
      segment.push(line)
    }
    flush(lines.length + 1)
    settle()
    // Only the latest text's segments are kept: an edit reparses just the segments it touched.
    this.segmentCache = cache
    return { items, errors, warnings }
  }

  /**
   * A code block an edit left open, or one holding a ```lang line it cannot close (the page „Záloha databází“, 5.3.7: a
   * ```json block took in the headings and ```powershell blocks after it). The writer writes neither, so both are an edit's
   * mistake; as errors they are fixed before the page changes (a warning would be gone with the text the save regenerates).
   * markdown-it decides what is a fence, as the reader does, in lists and quotes too.
   */
  private fenceErrors(text: string): MarkdownSourceDiagnostic[] {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const errors: MarkdownSourceDiagnostic[] = []
    for (const token of markdownBlockTokens(this.editor!, lines.join('\n'))) {
      if (token.type !== 'fence' || !token.map) continue
      const [start, end] = token.map
      const char = token.markup[0]!, length = token.markup.length
      // The closing line, after the prefix of the quote or list the block stands in.
      const last = lines[end - 1]!.replace(/^[ \t>]*/, '').trimEnd()
      if (end - 1 <= start || last.length < length || [...last].some(character => character !== char)) {
        errors.push({ line: start + 1, column: 1, severity: 'error', message: sourceStrings.unclosedCode(start + 1, token.markup) })
      }
      const content = token.content.split('\n')
      const inner = content.findIndex(line => {
        const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
        return !!open && open[1]![0] === char && open[1]!.length >= length && !!open[2]!.trim() && !(char === '`' && open[2]!.includes('`'))
      })
      if (inner >= 0) errors.push({ line: start + 2 + inner, column: 1, severity: 'error', message: sourceStrings.fenceInsideCode(start + 1, content[inner]!.trim(), token.markup) })
    }
    return errors
  }

  /** Recovery for a damaged protected fence: skip to its closing line so the rest still scans. */
  private protectedFenceEnd(lines: readonly string[], open: number): number {
    for (let index = open + 1; index < lines.length; index++) {
      if (PROTECTED_CLOSE.test(lines[index]!)) return index
      if (PROTECTED_OPEN.test(lines[index]!)) return index - 1
    }
    return open + 1 < lines.length && !FENCE_OPEN.test(lines[open + 1]!) ? open + 1 : open
  }

  /** Swap fences for original nodes and reuse original JSON for every aligned block. */
  private merge(items: readonly SessionItem[]): JSONContent[] {
    const original = this.items
    const pairs = alignItems(original, items)
    const content: JSONContent[] = []
    const namedNow = new Set(items.filter(item => item.named).map(item => item.json.attrs!.headingId))
    this.stripped = []
    let left = 0, right = 0
    const gap = (leftEnd: number, rightEnd: number) => {
      const removed = original.slice(left, leftEnd)
      const added = items.slice(right, rightEnd)
      // A named heading whose line is still there without its name would silently become another heading (a requirement
      // would be gone): the name comes back, or the whole heading goes.
      for (const old of removed) {
        if (!old.named || namedNow.has(old.json.attrs!.headingId)) continue
        const bare = added.find(item => item.kind === 'markdown' && item.json.type === 'heading' && !item.named
          && item.json.attrs?.level === old.json.attrs?.level && sameJson(item.json.content, old.json.content))
        if (bare) this.stripped.push({ line: bare.line ?? 1, message: sourceStrings.headingNameRemoved(String(old.json.attrs!.headingId)), severity: 'error' })
      }
      // An edited heading in the same slot keeps its identity (share links, TOC).
      const oldHeadings = removed.filter(item => item.kind === 'markdown' && item.json.type === 'heading' && item.json.attrs?.headingId != null && !item.named)
      const newHeadings = added.filter(item => item.kind === 'markdown' && item.json.type === 'heading' && item.json.attrs?.headingId == null)
      const carried = new Map<SessionItem, unknown>()
      newHeadings.slice(0, oldHeadings.length).forEach((item, index) => carried.set(item, oldHeadings[index]!.json.attrs!.headingId))
      const sameSlots = removed.length === added.length
      added.forEach((item, index) => {
        if (item.kind === 'protected') { content.push(item.json); return }
        // A block edited in its place keeps that place's layout.
        const was = sameSlots && removed[index]!.kind === 'markdown' ? removed[index]!.json : undefined
        if (sameSlots) content.push(...removed[index]!.blanks)
        const json = was ? withLayout(item.json, was) : item.json
        content.push(carried.has(item) ? { ...json, attrs: { ...json.attrs, headingId: carried.get(item) } } : json)
      })
    }
    for (const [leftIndex, rightIndex] of pairs) {
      gap(leftIndex, rightIndex)
      const item = original[leftIndex]!
      content.push(...item.blanks, item.json)
      left = leftIndex + 1
      right = rightIndex + 1
    }
    gap(original.length, items.length)
    content.push(...this.trailingBlanks)
    return content.length ? content : [{ type: 'paragraph' }]
  }

  private sorted(diagnostics: MarkdownSourceDiagnostic[]): readonly MarkdownSourceDiagnostic[] {
    return Object.freeze(diagnostics.sort((a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0)).map(item => Object.freeze(item)))
  }
}

/** Creates a detached source session; call `destroy()` when the source view closes. */
export function createMarkdownSourceSession(options: MarkdownSourceSessionOptions): MarkdownSourceSession {
  return new SourceSession(options)
}

/** The source is Markdown: its dialect loads first (an open editor has usually loaded it already). */
export async function openMarkdownSourceSession(options: MarkdownSourceSessionOptions): Promise<MarkdownSourceSession> {
  await loadMarkdownDialect()
  return new SourceSession(options)
}
