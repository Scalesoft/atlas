/**
 * The cells of copied spreadsheet text: a tab between cells, a line per row. Excel and Google Sheets quote a cell that holds a tab, a
 * line break or a quote; any other quotes are the cell's own text.
 */
export function parseTabSeparated(text: string): string[][] {
  const rows: string[][] = [[]]
  for (const [, quoted, plain, end] of text.replace(/\r\n?/g, '\n').replace(/\n$/, '').matchAll(/(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/g)) {
    rows.at(-1)!.push(quoted === undefined ? plain! : /[\t\n]|""/.test(quoted) ? quoted.replace(/""/g, '"') : `"${quoted}"`)
    if (end === '\n') rows.push([]); else if (!end) break
  }
  return rows
}
