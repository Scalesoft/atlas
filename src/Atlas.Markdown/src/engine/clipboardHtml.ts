import type { Slice } from '@tiptap/pm/model'

/**
 * Pasted HTML rewritten to what the document's parse rules read, so nothing of it is lost or refused: Word's paragraphs with `mso-list`
 * are lists, check boxes are tasks, a table's widths belong to its real columns, digits of `sub`/`sup` keep their place as characters.
 */
export interface NormalizedPaste {
  readonly html: string
  /** Images the document cannot load (a `file:` or `cid:` address of Word and Outlook), taken out. */
  readonly skippedImages: number
}

/** Whether a paste holds more than a picture: Word, Excel and browsers add a picture of the copied text or cells to it. */
export function hasPastedText(slice: Slice): boolean {
  let found = false
  slice.content.descendants(node => {
    if (node.isText ? node.text!.trim() : node.type.name === 'table' || (node.isAtom && !['image', 'hardBreak'].includes(node.type.name))) found = true
    return !found
  })
  return found
}

const styleOf = (element: Element) => element.getAttribute('style') ?? ''

const wordListLevel = (element: Element) => Number(/mso-list:[^;"']*\blevel(\d)/i.exec(styleOf(element))?.[1] ?? 0)

/** The number of a Word marker („3.“, „1.2.“); null for a letter or a roman numeral („i)“ is either), undefined for a bullet. */
function markerNumber(marker: string): number | null | undefined {
  const match = /^\(?(?:\d+\.)*(\d+|[a-z]|[ivxlcdm]+)[.)]?$/i.exec(marker)
  // Word's hollow bullet is the letter „o“ alone.
  if (!match || (!/\d/.test(marker) && !/[.)]$/.test(marker))) return undefined
  return /^\d/.test(match[1]!) ? Number(match[1]) : null
}

function wordLists(root: DocumentFragment): void {
  const doc = root.ownerDocument
  let open: { list: HTMLElement; level: number; next: number | undefined }[] = []
  for (const block of root.querySelectorAll<HTMLElement>('[style*="mso-list"]')) {
    const level = wordListLevel(block)
    if (!level || !/^(?:P|DIV|H[1-6])$/.test(block.tagName)) continue
    const marker = [...block.querySelectorAll('span')].find(span => /mso-list:\s*ignore/i.test(styleOf(span)))
    const text = marker?.textContent?.trim() ?? ''
    // A numbered heading stays a heading, its number text before it.
    if (block.tagName.startsWith('H')) { marker?.replaceWith(`${text} `); continue }
    marker?.remove()
    if (block.previousElementSibling !== open[0]?.list) open = []
    while (open.length && open.at(-1)!.level > level) open.pop()
    // A letter continues the open numbered list of its level.
    const marked = markerNumber(text), same = open.at(-1)?.level === level ? open.at(-1) : undefined
    const number = marked === null ? same?.next ?? 1 : marked
    // Another kind of list, or a number that does not follow, is a list of its own.
    if (same && same.next !== number) open.pop()
    if (open.at(-1)?.level !== level) {
      const list = doc.createElement(number === undefined ? 'ul' : 'ol')
      list.dataset.tight = 'true'
      if (number !== undefined) list.setAttribute('start', String(number))
      const parent = open.at(-1)?.list.lastElementChild
      if (parent) parent.append(list)
      else block.before(list)
      open.push({ list, level, next: number })
    }
    const current = open.at(-1)!, item = doc.createElement('li')
    block.removeAttribute('style')
    current.list.append(item)
    item.append(block)
    if (current.next !== undefined) current.next++
  }
}

function checkboxes(root: DocumentFragment): void {
  const task = (item: Element, checked: boolean) => {
    const list = item.parentElement as HTMLElement
    list.dataset.type = 'taskList'
    // A task list holds only tasks: an item without a box becomes one not done yet.
    for (const child of list.children) if (child.tagName === 'LI' && !child.hasAttribute('data-type')) { child.setAttribute('data-type', 'taskItem'); child.setAttribute('data-checked', 'false') }
    item.setAttribute('data-checked', String(checked))
  }
  for (const box of root.querySelectorAll('input[type="checkbox" i]')) {
    const item = box.closest('li'), checked = box.hasAttribute('checked')
    if (item?.parentElement?.tagName === 'UL' && item.querySelector('input[type="checkbox" i]') === box) { task(item, checked); box.remove() }
    else box.replaceWith(checked ? '[x] ' : '[ ] ')
  }
  for (const item of root.querySelectorAll('ul > li[role="checkbox"]')) task(item, item.getAttribute('aria-checked') === 'true')
}

function tables(root: DocumentFragment): void {
  for (const table of root.querySelectorAll('table')) {
    if (table.caption) {
      const line = table.ownerDocument.createElement('div')
      line.append(...table.caption.childNodes)
      table.before(line)
      table.caption.remove()
    }
    const columns = [...table.children].filter(child => child.tagName === 'COLGROUP').flatMap(group => [...group.children]).flatMap(column => {
      // „auto“, „20%“ and „2*“ say nothing in pixels: 0 is a column without a width.
      const width = /^\s*\d+(?:\.\d+)?(?:px)?\s*$/i.test(column.getAttribute('width') ?? '') ? Math.min(Math.round(parseFloat(column.getAttribute('width')!)), 10_000) : 0
      return Array<number>(Math.min(Number(column.getAttribute('span')) || 1, 1000)).fill(width)
    })
    for (const section of [table.tHead, ...table.tBodies, table.tFoot]) {
      // Rows each column is still covered for by a merged cell above.
      const covered: number[] = []
      const rows = [...section?.rows ?? []]
      rows.forEach((row, index) => {
        let column = 0
        for (const cell of row.cells) {
          while (covered[column]) column++
          const colspan = cell.colSpan
          // rowspan="0" reaches to the end of the section, as any longer one does.
          const rowspan = Math.min(cell.rowSpan || Infinity, rows.length - index)
          // A span past the limit stays for the guard that refuses the table (engine/pasteInputGuard.ts).
          if (cell.hasAttribute('colspan') && !(Number(cell.getAttribute('colspan')) > colspan)) cell.setAttribute('colspan', String(colspan))
          if (cell.hasAttribute('rowspan')) cell.setAttribute('rowspan', String(rowspan))
          const widths = Array.from({ length: colspan }, (_, offset) => columns[column + offset] ?? 0)
          if (widths.some(Boolean)) cell.setAttribute('colwidth', widths.join(','))
          for (let offset = 0; offset < colspan; offset++) covered[column + offset] = rowspan
          column += colspan
        }
        covered.forEach((left, at) => { covered[at] = Math.max(0, left - 1) })
      })
    }
    for (const group of [...table.children]) if (group.tagName === 'COLGROUP') group.remove()
  }
}

const PLAIN = '0123456789+-=()', RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾', LOWERED = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'

function characters(root: DocumentFragment): void {
  for (const element of root.querySelectorAll('sub, sup')) {
    const text = element.textContent!.trim(), to = element.tagName === 'SUB' ? LOWERED : RAISED
    if (!text || ![...text].every(char => PLAIN.includes(char))) continue
    const moved = [...text].map(char => to[PLAIN.indexOf(char)]).join(''), link = element.querySelector('a')
    if (!link) element.replaceWith(moved)
    // A footnote's link stays around its number; several links stay as they are.
    else if (link.textContent!.trim() === text) { link.textContent = moved; element.replaceWith(link) }
  }
  for (const element of root.querySelectorAll('span[style*="mso-highlight"]')) {
    const mark = root.ownerDocument.createElement('mark')
    mark.append(...element.childNodes)
    element.append(mark)
  }
}

/** `loads` says whether the document may hold an image of this address. */
export function normalizePastedHtml(doc: Document, html: string, loads: (source: string) => boolean): NormalizedPaste {
  // The editor's own copy is exact already.
  if (/\bdata-pm-slice\b/.test(html)) return { html, skippedImages: 0 }
  // An inert template: nothing is loaded or executed while the markup is rewritten.
  const template = doc.createElement('template')
  template.innerHTML = html
  const root = template.content
  wordLists(root)
  checkboxes(root)
  tables(root)
  characters(root)
  let skippedImages = 0
  for (const image of root.querySelectorAll('img[src]')) {
    if (loads(image.getAttribute('src')!)) continue
    skippedImages++
    const line = image.closest('p')
    image.remove()
    // The paragraph that held only the image goes with it.
    if (line && !line.textContent!.trim() && !line.querySelector('img')) line.remove()
  }
  return { html: template.innerHTML, skippedImages }
}
