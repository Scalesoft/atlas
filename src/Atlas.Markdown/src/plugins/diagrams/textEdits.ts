// A text of a diagram other than a flowchart, edited where the drawing shows it (handles.ts). Only a whole label is rewritten: the
// text after a line's colon, in quotes or in brackets, a whole line, a title or section, a task's name before its colon. A text that
// is no such label (a keyword, a number Mermaid counts, a name other lines refer to) or that is one of several equal ones is left to
// the source.

type Span = { start: number; end: number }

/** Where the labels of a source are, each with the text it reads as. */
function labels(source: string): (Span & { text: string })[] {
  const found = new Map<string, Span & { text: string }>()
  const add = (start: number, end: number) => {
    const text = source.slice(start, end)
    const inner = text.trim()
    if (!inner) return
    const from = start + text.indexOf(inner)
    found.set(`${from}:${from + inner.length}`, { start: from, end: from + inner.length, text: inner })
  }
  let offset = 0
  for (const line of source.split('\n')) {
    const at = (index: number) => offset + index
    const colon = line.indexOf(':')
    if (colon >= 0) { add(at(colon + 1), at(line.length)); add(at(0), at(colon)) }
    for (const quoted of line.matchAll(/"([^"]*)"/g)) add(at(quoted.index! + 1), at(quoted.index! + 1 + quoted[1]!.length))
    for (const bracketed of line.matchAll(/[[({]{1,3}([^\])}\n]+?)[\])}]{1,3}/g)) add(at(bracketed.index! + bracketed[0].indexOf(bracketed[1]!)), at(bracketed.index! + bracketed[0].indexOf(bracketed[1]!) + bracketed[1]!.length))
    const titled = /^(\s*(?:pie\s+(?:showData\s+)?)?(?:title|section)\s+)(.+)$/.exec(line)
    if (titled) add(at(titled[1]!.length), at(line.length))
    add(at(0), at(line.length))
    offset += line.length + 1
  }
  return [...found.values()]
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** The one label of the source that reads as `text`; undefined when none or several do. */
export function editableText(source: string, text: string): Span | undefined {
  const matching = labels(source).filter(label => sameText(label.text, text))
  return matching.length === 1 ? matching[0] : undefined
}

const namedCodes: Record<string, string> = { quot: '"', lt: '<', gt: '>', amp: '&', apos: "'", nbsp: ' ' }
/**
 * A text as Mermaid shows it: its entity codes (`#59;`, `#quot;`) as the characters they stand for. A name field shows this, and
 * `diagramText` writes it back, so a text renamed twice is not encoded twice.
 */
export const shownText = (text: string) => text.replace(/#(?:(\d+)|([a-z]+));/gi, (all, code?: string, name?: string) =>
  code !== undefined ? Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : all : namedCodes[name!.toLowerCase()] ?? all)

/** Characters that would end or change a label in some diagram, as Mermaid's entity codes (which every kind decodes). */
export const diagramText = (text: string) => text.replace(/\s+/g, ' ').trim()
  .replace(/[#;":<>]/g, character => ({ '#': '#35;', ';': '#59;', '"': '#quot;', ':': '#58;', '<': '#lt;', '>': '#gt;' })[character]!)

/**
 * A reader of a source that keeps its last two readings: the source as it is and an edit of it being tried (a choice is offered when the
 * source it would write reads well), so trying one does not read the source again. The same source is read many times a keystroke, on
 * every pointer move over the drawing and for every choice a selected part offers.
 */
export function remembered<T>(read: (source: string) => T): (source: string) => T {
  const readings: { source: string; value: T }[] = []
  return source => {
    const at = readings.findIndex(item => item.source === source)
    const reading = at >= 0 ? readings.splice(at, 1)[0]! : { source, value: read(source) }
    readings.unshift(reading); readings.length = Math.min(readings.length, 2)
    return reading.value
  }
}

/** A name as a pattern that matches only it. */
export const escapeRegExp = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The source with the 0-based `line` changed by `edit`. */
export const replaceLine = (source: string, line: number, edit: (text: string) => string) =>
  source.split('\n').map((text, index) => index === line ? edit(text) : text).join('\n')

/** Indentation of the last statement, so a new line looks like the ones around it. */
export const indentOf = (source: string) => source.split('\n').reverse().find(line => line.trim())?.match(/^\s*/)![0] || '  '

/** `prefix` and the first number from `start` on that the source does not use as a name yet (`N3`, `P4`). */
export function freeName(source: string, prefix: string, start: number): string {
  let number = start
  while (new RegExp(`(^|[^\\p{L}\\p{N}_])${prefix}${number}($|[^\\p{L}\\p{N}_])`, 'u').test(source)) number++
  return `${prefix}${number}`
}

/** The source with the `: text` at the end of a line (`label`, if it has one) written anew; an empty text removes it. */
export function relabelLine(source: string, at: { line: number; label?: { colon: number; start: number; end: number } }, text: string): string | undefined {
  const next = diagramText(text), { label } = at
  if (!next) return label ? replaceLine(source, at.line, line => line.slice(0, label.colon).trimEnd()) : undefined
  return replaceLine(source, at.line, line => label ? line.slice(0, label.start) + next + line.slice(label.end) : `${line.trimEnd()} : ${next}`)
}

/**
 * The lines without those in `gone` (0-based). A name in `keep` that the rest no longer names stays, as `bare(name)` where the line `at`
 * was (the first removed one unless said): removing a line does not remove what only it mentioned. `at` is a line at the root of the
 * diagram: a bare class put where a declaration inside a `namespace` was would be a member of it. `named` says whether a source names a name.
 */
export function dropLines(lines: readonly string[], gone: ReadonlySet<number>, keep: readonly string[], bare: (name: string) => string, named: (source: string, name: string) => boolean, at = Math.min(...gone)): string {
  const kept = lines.filter((_, line) => !gone.has(line)), indent = lines[at]!.match(/^\s*/)![0]
  const missing = [...new Set(keep)].filter(name => !named(kept.join('\n'), name))
  kept.splice(at - [...gone].filter(line => line < at).length, 0, ...missing.map(name => indent + bare(name)))
  return kept.join('\n')
}

/** The source with its one label `was` written as `next`; undefined when that label is not there once (a colleague changed it). */
export function replaceText(source: string, was: string, next: string): string | undefined {
  const span = editableText(source, was), written = diagramText(next)
  return span && written ? source.slice(0, span.start) + written + source.slice(span.end) : undefined
}
