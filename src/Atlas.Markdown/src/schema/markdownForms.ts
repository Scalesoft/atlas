/**
 * How each node and mark of the built-in schema is written in Markdown (docs/markdown/analysis-source-5.4.md §5):
 * - `standard`: CommonMark, GFM or the dialect's unprefixed forms (`==`, `$`, ```mermaid, `> [!NOTE]`, `{#id}`);
 * - `dialect`: an `a-` fence or link (```a-chart, `[…](a-contact:…)`) or a directive (`::secret{…}`);
 * - `token`: no form that reads back yet; the page source shows the component as a protected block.
 * The page source edits a `standard` or `dialect` one as text in a paragraph, list, quote and table cell; the conformance
 * test (conformance.test.ts) fails for a node or mark missing here and for one that does not behave as declared.
 */
export type MarkdownForm = 'standard' | 'dialect' | 'token'

export const MARKDOWN_FORMS: Readonly<Record<string, MarkdownForm>> = {
  doc: 'standard', text: 'standard', paragraph: 'standard', heading: 'standard', blockquote: 'standard', callout: 'standard',
  bulletList: 'standard', orderedList: 'standard', listItem: 'standard', taskList: 'standard', taskItem: 'standard',
  timedList: 'standard', timedItem: 'standard', codeBlock: 'standard', horizontalRule: 'standard', hardBreak: 'standard',
  image: 'standard', table: 'standard', tableRow: 'standard', tableHeader: 'standard', tableCell: 'standard',
  diagram: 'standard', mathBlock: 'standard', mathInline: 'standard',
  // Written as a link or a character; the page source gives the page's own node back by that text (identity, `restore`).
  pageReference: 'standard', youtrackIssue: 'standard', emoji: 'standard',
  // A chart's rows and cells are its grid, written with it.
  chart: 'dialect', chartRow: 'dialect', chartCell: 'dialect', contactCard: 'dialect', contactInline: 'dialect', secretReference: 'dialect', secretInlineReference: 'dialect',
  tableOfContents: 'dialect', openapi: 'dialect', concealedContent: 'dialect',
  // Owner 2026-12-08: an attachment stays a token in the source (no ```a-attachment).
  attachment: 'token',
  'mark:link': 'standard', 'mark:bold': 'standard', 'mark:italic': 'standard', 'mark:strike': 'standard',
  'mark:highlight': 'standard', 'mark:code': 'standard', 'mark:underline': 'token',
}
