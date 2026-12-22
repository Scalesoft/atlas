/**
 * The cells of copied spreadsheet text: a tab between cells, a line per row. Excel and Google Sheets quote a cell that holds a tab, a
 * line break or a quote; any other quotes are the cell's own text.
 */
export function parseTabSeparated(text: string): string[][] {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), rows: string[][] = [[]], ends = /[\t\n]|$/g
  // Read by hand: a pattern for a quoted cell overflows the stack on a long one.
  for (let at = 0; ;) {
    let close = source[at] === '"' ? source.indexOf('"', at + 1) : -1
    while (close >= 0 && source[close + 1] === '"') close = source.indexOf('"', close + 2)
    const quoted = close >= 0 && /^[\t\n]?$/.test(source.slice(close + 1, close + 2)) ? source.slice(at + 1, close) : undefined
    ends.lastIndex = quoted === undefined ? at : close + 1
    const end = ends.exec(source)!.index
    rows.at(-1)!.push(quoted === undefined ? source.slice(at, end) : /[\t\n]|""/.test(quoted) ? quoted.replace(/""/g, '"') : `"${quoted}"`)
    if (end === source.length) return rows
    if (source[end] === '\n') rows.push([])
    at = end + 1
  }
}
