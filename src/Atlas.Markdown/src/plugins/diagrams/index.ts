import { estimateDiagramHeight } from './estimate'
import { defineMarkdownBlockModule, pickNamedChoice, plainInlineMarkdown, type MarkdownPlugin } from '../../core'
import { diagramsStrings } from './strings'
import { diagramStarters } from './starters'

/**
 * `layout` and `curve` are optional (5.4): without them a diagram keeps the drawing it always had (dagre, rounded lines), so stored
 * diagrams need no migration. They apply to the kinds whose renderer reads them (flowchart, state, class, ER); others ignore them.
 */
export interface MarkdownDiagramData { version: 1; source: string; caption: string; layout?: 'elk'; curve?: 'step' | 'linear' }
export const DIAGRAM_SOURCE_LIMIT = 20_000
/** Mermaid's maxEdges: a diagram with more lines is not drawn (Mermaid stops it, the editor says why). */
export const DIAGRAM_EDGE_LIMIT = 500
const layouts = ['elk'] as const, curves = ['step', 'linear'] as const
export function normalizeDiagram(value: unknown): MarkdownDiagramData {
  const data = value as Partial<MarkdownDiagramData> | null
  if (!data || data.version !== 1 || typeof data.source !== 'string'
    || data.source.length > DIAGRAM_SOURCE_LIMIT || typeof data.caption !== 'string' || data.caption.length > 500
    || (data.layout !== undefined && !layouts.includes(data.layout)) || (data.curve !== undefined && !curves.includes(data.curve))) {
    throw new TypeError(diagramsStrings.sourceRequired)
  }
  // Source is data, never a channel for changing renderer security or embedding HTML.
  // Front matter after any whitespace Mermaid skips (as the server's StructuredValidators), but the space before `---` holds no line
  // break: with one it was quadratic on a source of many empty lines.
  if (/%%\s*\{|(?:^|[\n\r\u2028\u2029])[\t\v\f \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]*---|<\/?[a-z!]/i.test(data.source)) {
    throw new TypeError(diagramsStrings.htmlNotAllowed)
  }
  return { version: 1, source: data.source, caption: data.caption, ...data.layout && { layout: data.layout }, ...data.curve && { curve: data.curve } }
}
/** A fence longer than any run of its character in the source: backticks, or tildes when the info holds a backtick (an info string of a backtick fence cannot). */
function codeFence(language: string, source: string): string {
  const mark = language.includes('`') ? '~' : '`'
  const run = new RegExp(`${mark === '`' ? '`' : '~'}+`, 'g')
  const fence = mark.repeat(Math.max(3, ...(source.match(run) ?? []).map(found => found.length + 1)))
  return `${fence}${language}\n${source}\n${fence}`
}
/**
 * The options after ```mermaid: `caption="…"` (`\"` and `\\` escaped), `layout=elk`, `curve=step|linear`. Server twin:
 * MarkdownToRich.cs `DiagramOptions`, EditorMarkdownWriter.cs `case "diagram"`. A caption with a line break has no option form:
 * such a diagram keeps its text form (a backtick is fine, the fence is then of tildes).
 */
export function diagramFenceInfo(data: MarkdownDiagramData): string | undefined {
  if (/[\r\n\0]/.test(data.caption)) return undefined
  return [data.caption && `caption="${data.caption.replace(/[\\"]/g, '\\$&')}"`, data.layout && `layout=${data.layout}`, data.curve && `curve=${data.curve}`]
    .filter(Boolean).join(' ')
}
/** What the options after ```mermaid say; anything unknown is left out (the server warns about it). */
export function diagramFenceOptions(info: string): Pick<MarkdownDiagramData, 'caption' | 'layout' | 'curve'> {
  const options: Pick<MarkdownDiagramData, 'caption' | 'layout' | 'curve'> = { caption: '' }
  // The same reading as the server's (MarkdownToRich.DiagramOption): a space is what both runtimes call one, an escape takes any character.
  for (const [, key, quoted, bare] of info.matchAll(/(?<!\w)(\w+)=(?:"((?:[^"\\]|\\[\s\S])*)"|([^\s\u0085]+))/g)) {
    const value = quoted === undefined ? bare! : quoted.replace(/\\([\s\S])/g, '$1')
    if (key === 'caption') options.caption = value.slice(0, /[\ud800-\udbff]/.test(value[499] ?? '') ? 499 : 500)
    else if (key === 'layout' && (layouts as readonly string[]).includes(value)) options.layout = value as 'elk'
    else if (key === 'curve' && (curves as readonly string[]).includes(value)) options.curve = value as 'step' | 'linear'
  }
  return options
}
type Starter = keyof typeof diagramStarters
const starterTitle = (kind: Starter) => ({ flowchart: diagramsStrings.kindFlowchart, sequence: diagramsStrings.kindSequence, class: diagramsStrings.kindClass,
  state: diagramsStrings.kindState, gantt: diagramsStrings.kindGantt })[kind]
const starter = (text: string) => pickNamedChoice(text, (Object.keys(diagramStarters) as Starter[]).map(kind => [kind, starterTitle(kind), kind, ...diagramStarters[kind].names] as const))

const module = defineMarkdownBlockModule<MarkdownDiagramData>({
  id: 'diagrams', name: 'diagram', textField: 'source', openOnInsert: true, stubHeight: estimateDiagramHeight, dataValidator: 'diagram', get label() { return diagramsStrings.title }, get description() { return diagramsStrings.slashDescription }, icon: 'workflow', keywords: ['diagram', 'mermaid', 'schema', 'flowchart', 'proces'],
  defaults: { version: 1, source: diagramStarters.flowchart.source, caption: '' },
  parameter: { get label() { return diagramsStrings.title }, data: text => { const kind = starter(text); return kind && { version: 1, source: diagramStarters[kind].source, caption: '' } },
    title: text => starterTitle(starter(text)!) },
  normalize: normalizeDiagram,
  // The caption's words: it is one line of inline Markdown, and the text has no marks.
  text: data => `${data.caption ? `${plainInlineMarkdown(data.caption)}\n` : ''}Diagram (Mermaid):\n${data.source}`,
  // The editor dialect parses a ```mermaid fence back into a diagram, its caption and options from the fence line.
  markdown: data => {
    const info = diagramFenceInfo(data)
    return info === undefined || /[\r\0]/.test(data.source) ? undefined : codeFence(info ? `mermaid ${info}` : 'mermaid', data.source)
  },
  html: data => ['figure', {}, ['pre', {}, ['code', {}, data.source]], ['figcaption', {}, plainInlineMarkdown(data.caption)]],
  // Core marks a ```mermaid fence (editor dialect), and a diagram's text form; source failing validation stays a code block.
  parseHTML: [{ tag: 'div[data-md-fence="mermaid"]', data: element => ({ version: 1, source: element.getAttribute('data-md-source') ?? '', ...diagramFenceOptions(element.getAttribute('data-md-info') ?? '') }) }],
  load: () => import('./runtime').then(module => module.diagramRuntime),
})
export const createDiagramsPlugin = (): MarkdownPlugin => ({
  // 3 (5.4): the optional layout and curve; a tab of version 2 would drop them, so it reloads (CollaborationSchema). Nothing moves.
  // 4 (5.4): the source is the node's text, so two people typing into it merge per character; the content repair that runs after the
  // migrations (repairLegacyDocument) moves it, the server likewise (LegacyDocumentRepair).
  ...module.createPlugin(), schemaVersion: 4,
  migrations: [{ from: 1, to: 2, migrate: document => ({ ...document }) }, { from: 2, to: 3, migrate: document => ({ ...document }) },
    { from: 3, to: 4, migrate: document => ({ ...document }) }],
})
export const insertDiagram = module.insert
export const createDiagramNode = module.node
