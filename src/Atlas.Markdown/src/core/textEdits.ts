/** One replacement in the text before: `before.slice(from, to)` becomes `text`. */
export interface TextEdit { readonly from: number; readonly to: number; readonly text: string }

// Lines compared pairwise at most: past it the middle part is replaced as one edit (a pasted rewrite, not a keystroke or a gesture).
const LINE_PAIRS_LIMIT = 250_000

/** The single edit inside one changed stretch: its common start and end stay. */
function tightened(before: string, after: string, offset: number): TextEdit | undefined {
  if (before === after) return undefined
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { from: offset + start, to: offset + before.length - end, text: after.slice(start, after.length - end) }
}

const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

/**
 * The few edits that turn `before` into `after`, ascending and apart, each as small as its stretch allows: unchanged lines between
 * two changes stay untouched. Written into shared text (Yjs) they keep what a colleague types meanwhile around and between them; one
 * edit over the whole stretch would delete and retype the lines in between, and the colleague's characters there with them.
 */
export function textEdits(before: string, after: string): TextEdit[] {
  if (before === after) return []
  // A keystroke or a paste changes one stretch: the common start and end decide it at once.
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  // Back to a line start, so the lines compared below are whole.
  start = start ? before.lastIndexOf('\n', start - 1) + 1 : 0
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  const oldLines = lines(before.slice(start, before.length - end)), newLines = lines(after.slice(start, after.length - end))
  if (oldLines.length <= 1 || newLines.length <= 1 || oldLines.length * newLines.length > LINE_PAIRS_LIMIT) {
    // One stretch: as tight as the whole texts allow (the line start above was only for comparing whole lines).
    const edit = tightened(before, after, 0)
    return edit ? [edit] : []
  }
  // The longest common sequence of whole lines; what lies between two kept lines is one changed stretch.
  const rows = oldLines.length + 1, columns = newLines.length + 1, common = new Uint32Array(rows * columns)
  for (let i = oldLines.length - 1; i >= 0; i--) {
    for (let j = newLines.length - 1; j >= 0; j--) {
      common[i * columns + j] = oldLines[i] === newLines[j] ? common[(i + 1) * columns + j + 1]! + 1 : Math.max(common[(i + 1) * columns + j]!, common[i * columns + j + 1]!)
    }
  }
  const edits: TextEdit[] = []
  let i = 0, j = 0, oldAt = start, removed = '', added = '', stretchAt = start
  const flush = () => { const edit = tightened(removed, added, stretchAt); if (edit) edits.push(edit); removed = added = '' }
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      flush(); oldAt += oldLines[i]!.length; stretchAt = oldAt; i++; j++
    } else if (j < newLines.length && (i === oldLines.length || common[i * columns + j + 1]! >= common[(i + 1) * columns + j]!)) {
      added += newLines[j]!; j++
    } else {
      removed += oldLines[i]!; oldAt += oldLines[i]!.length; i++
    }
  }
  flush()
  return edits
}

/** `before` with the edits applied (they are ascending and apart). */
export function applyTextEdits(before: string, edits: readonly TextEdit[]): string {
  let result = '', at = 0
  for (const edit of edits) { result += before.slice(at, edit.from) + edit.text; at = edit.to }
  return result + before.slice(at)
}

/**
 * `mine` and `theirs`, two versions of `base`, as one text with both changes, or undefined when they change the same place (overlap
 * or touch). For a field that holds text its document refused while a colleague changes the document.
 */
export function mergeTexts(base: string, mine: string, theirs: string): string | undefined {
  const own = textEdits(base, mine), other = textEdits(base, theirs)
  if (own.some(a => other.some(b => a.from <= b.to && b.from <= a.to))) return undefined
  return applyTextEdits(base, [...own, ...other].sort((a, b) => a.from - b.from))
}

/** Where a position of the text before stands after the edits: one inside a replaced stretch goes to its end. */
export function mapTextPosition(position: number, edits: readonly TextEdit[]): number {
  let shift = 0
  for (const edit of edits) {
    if (position < edit.from) break
    if (position <= edit.to && edit.to > edit.from) return edit.from + shift + edit.text.length
    shift += edit.text.length - (edit.to - edit.from)
  }
  return position + shift
}
