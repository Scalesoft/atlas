// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import type { MarkdownRichValue } from '../core'
import { MarkdownPluginRegistry } from '../core/plugins/registry'
import { MarkdownDocumentCodec } from '../engine/documentCodec'
import { createMarkdownSourceSession } from '../source/session'
import { describeMarkdownSchema } from '.'
import { builtinPlugins } from './builtinPlugins.testSupport'
import { MARKDOWN_FORMS } from './markdownForms'

// The Markdown contract of the schema (docs/markdown/analysis-source-5.4.md §5, contract R1–R4 of the dialect):
// - every node and mark declares its Markdown form (markdownForms.ts);
// - a `standard` or `dialect` one stays editable in the page source in every context (paragraph, heading, lists, task,
//   quote, alert, table cell; a block component also inside a list item and a quote), with every hostile text;
// - an edit next to it keeps it exactly (the edited block is read from Markdown, not given back from the page), and a
//   copy of a block read from its Markdown is the block again (R1);
// - the server writes the same Markdown (R4): the samples go to tests/fixtures/content/conformance.json, whose Markdown
//   EditorMarkdownWriterParityTests writes and the web golden test (src/Atlas.Web/src/wikiImportGolden.test.ts) checks;
//   MarkdownConformanceTests sends an edit through the MCP path.
// The samples come from the web document fixture, which holds every node and mark as the editor saves them, so a new
// component is in the corpus once it is in that fixture (manifest.test.ts requires it there).
// After a change, regenerate the corpus and the server's golden file:
//   ATLAS_UPDATE_SCHEMA=1 pnpm --filter @atlas/markdown exec vitest run --configLoader runner src/schema/conformance.test.ts
//   ATLAS_UPDATE_GOLDEN=1 dotnet test tests/Atlas.Server.Tests --filter EditorMarkdownWriterParityTests
const update = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.ATLAS_UPDATE_SCHEMA === '1'
const fs = await import(/* @vite-ignore */ `node:${'fs'}`) as { readFileSync(path: string, encoding: 'utf8'): string; writeFileSync(path: string, data: string): void; existsSync(path: string): boolean }
const { fileURLToPath } = await import(/* @vite-ignore */ `node:${'url'}`) as { fileURLToPath(url: string): string }
const local = (relative: string) => fileURLToPath(new URL(relative, import.meta.url).href)
const webDocument = JSON.parse(fs.readFileSync(local('../../../../tests/Atlas.Markdown.Sync.Tests/Fixtures/document-schema/web-document.json'), 'utf8')) as MarkdownRichValue
const corpusPath = local('../../../../tests/fixtures/content/conformance.json')

/**
 * What the page source still protects although the form says it could be text, with the reasons it gives and the package
 * that removes it. The test fails when a sample outside this list is protected, when one here is protected for other
 * reasons, and when one here no longer is: the list only shrinks.
 */
const PENDING: Readonly<Record<string, { reasons: string; why: string }>> = {
}

/** Texts that look like Markdown or the dialect (the measurement of the analysis, §3). */
const HOSTILE = [
  'a*b*c', 'a_b_c', 'snake_case', '2 * 3 * 4', '**ne tučně**', '`tick`', 'a ` b', 'C:\\Portal\\data', 'konec\\', 'x\\*y',
  '<tag>', 'a < b > c', '&amp; &lt;yyyy&gt;', 'AT&T', '[ne odkaz]', '[x](y)', '![alt](src)', 'svislá | čára', '# ne nadpis',
  '1. ne seznam', '- ne odrážka', '> ne citace', '---', '===', '~~ne škrt~~', '==ne zvýraznění==', '$5 a $6', '$x$', '$$',
  'https://example.test/a_b?x==y', 'x==y==z@firma.cz', 'firma.cz/?a==b==', ':smile:', '@zmínka', '{#id}', ' mezera na kraji ', 'dvě  mezery', '„uvozovky“', '<!-- komentář -->',
  '<br>', '|a|b|', '1) závorka', '* hvězda', '___', '[[wiki]]', '[^1]', '<https://example.test>', '\\', '*', '_', '`', '|', '<', '&', '=', '$',
  '```', '~~~', '```js', '⟦c:1⟧', ':secret{secretId=1}',
]

const t = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const p = (content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
/** Inline content in each block that holds it, as a page has it. */
const CONTEXTS: Record<string, (content: JSONContent[]) => JSONContent> = {
  paragraph: p,
  heading: content => ({ type: 'heading', attrs: { level: 2 }, content }),
  bullet: content => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p(content)] }] }),
  ordered: content => ({ type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p(content)] }] }),
  task: content => ({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(content)] }] }),
  quote: content => ({ type: 'blockquote', content: [p(content)] }),
  alert: content => ({ type: 'callout', attrs: { variant: 'note' }, content: [p(content)] }),
  cell: content => ({ type: 'table', content: [
    { type: 'tableRow', content: [{ type: 'tableHeader', content: [p([t('A')])] }, { type: 'tableHeader', content: [p([t('B')])] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', content: [p(content)] }, { type: 'tableCell', content: [p([t('x')])] }] },
  ] }),
}

/** A sample with inline content ends in `po.`; an edit turns it into `potom.` (one word next to the component). */
interface Sample { name: string; blocks: JSONContent[]; inline: boolean }

/** Every node and mark type a value uses, as `MARKDOWN_FORMS` names them. */
function typesOf(nodes: readonly JSONContent[]): Set<string> {
  const types = new Set<string>()
  const visit = (node: JSONContent) => {
    types.add(node.type!)
    for (const mark of node.marks ?? []) types.add(`mark:${mark.type}`)
    node.content?.forEach(visit)
  }
  nodes.forEach(visit)
  return types
}

const schema = new MarkdownDocumentCodec('rich', new MarkdownPluginRegistry(builtinPlugins(), 'rich'), { profile: 'rich' }).schema
/** Whether the schema allows the block (a component inside a list item or a quote). */
function allowed(block: JSONContent): boolean {
  try { schema.nodeFromJSON(block).check(); return true } catch { return false }
}

function samples(): Sample[] {
  const blocks = webDocument.document.content as JSONContent[]
  const result: Sample[] = []
  // Each block of the fixture alone, and inside a list item and a quote where the schema allows it; a chart with the table
  // it draws from, as they come together.
  for (const block of blocks) {
    if (block.type === 'paragraph' && !block.content?.length) continue
    if (block.type === 'chart') continue
    const chart = block.type === 'table' ? blocks.find(item => item.type === 'chart') : undefined
    result.push({ name: `block ${block.type}${chart ? '+chart' : ''}${block.attrs?.textAlign ? ' aligned' : ''}`, blocks: chart ? [block, chart] : [block], inline: false })
    if (chart || block.type === 'paragraph' || block.type === 'heading') continue
    const nested = {
      bullet: { type: 'bulletList', content: [{ type: 'listItem', content: [p([t('Bod')]), block] }] },
      quote: { type: 'blockquote', content: [block] },
    }
    for (const [context, wrapped] of Object.entries(nested)) {
      if (allowed(wrapped)) result.push({ name: `block ${block.type} in ${context}`, blocks: [wrapped], inline: false })
    }
  }
  // Each inline node and marked text of the fixture's paragraph, in every context.
  const inline = (blocks.find(block => block.type === 'paragraph' && (block.content?.length ?? 0) > 5)?.content ?? [])
    .filter(node => node.type !== 'text' || node.marks?.length)
  for (const item of inline) {
    const name = item.type === 'text' ? item.marks!.map(mark => mark.type).join('+') : item.type!
    for (const [context, wrap] of Object.entries(CONTEXTS)) {
      if (context === 'heading' && item.type === 'hardBreak') continue
      // A line break between spaces would start its line with one, which Markdown drops (and nobody sees).
      result.push({ name: `${name} in ${context}`, blocks: [wrap(item.type === 'hardBreak' ? [t('Před'), item, t('po.')] : [t('Před '), item, t(' po.')])], inline: true })
    }
  }
  // Each hostile text, plain and bold, in every context.
  for (const text of HOSTILE) {
    for (const [context, wrap] of Object.entries(CONTEXTS)) {
      result.push({ name: `${JSON.stringify(text)} in ${context}`, blocks: [wrap([t(`Před ${text} po.`)])], inline: true })
      result.push({ name: `${JSON.stringify(text)} bold in ${context}`, blocks: [wrap([t('Před '), t(text, [{ type: 'bold' }]), t(' po.')])], inline: true })
    }
  }
  return result
}

const value = (blocks: JSONContent[]): MarkdownRichValue => ({ format: 'atlas-rich', version: 1, plugins: webDocument.plugins,
  document: { type: 'doc', content: [p([t('Úvod.')]), ...blocks] } as MarkdownRichValue['document'] })

/**
 * The edit of an inline sample: its last text ends in `potom.` instead of `po.`; a space at the edge of bold or italic
 * moves outside the mark, as the writer writes it (`** a**` is not Markdown) and nobody sees.
 */
function edited(blocks: JSONContent[]): JSONContent[] {
  const copy = structuredClone(blocks)
  let last: JSONContent | undefined
  const visit = (node: JSONContent) => {
    if (node.type === 'text' && node.text!.endsWith('po.')) last = node
    if (node.content?.some(child => child.marks?.some(mark => mark.type === 'bold' || mark.type === 'italic'))) node.content = expel(node.content)
    node.content?.forEach(visit)
  }
  copy.forEach(visit)
  last!.text = `${last!.text!.slice(0, -3)}potom.`
  return copy
}

function expel(content: JSONContent[]): JSONContent[] {
  const split = content.flatMap(node => {
    const marks = node.marks?.filter(mark => mark.type !== 'bold' && mark.type !== 'italic') ?? []
    if (node.type !== 'text' || marks.length === (node.marks?.length ?? 0)) return [node]
    const [, lead, core, trail] = /^(\s*)([^]*?)(\s*)$/.exec(node.text!)!
    const outside = (text: string): JSONContent => ({ type: 'text', text, ...(marks.length ? { marks } : {}) })
    return [...lead ? [outside(lead)] : [], ...core ? [{ ...node, text: core }] : [], ...trail ? [outside(trail)] : []]
  })
  return split.reduce<JSONContent[]>((all, node) => {
    const last = all.at(-1)
    return last?.type === 'text' && node.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
      ? [...all.slice(0, -1), { ...last, text: `${last.text}${node.text}` }] : [...all, node]
  }, [])
}

/**
 * Where `actual` differs from `expected`: every key of `expected` must be there (the editor adds attribute defaults), and a
 * heading's id is the source's to give (a copied heading gets a new one).
 */
function difference(actual: unknown, expected: unknown, path = ''): string | undefined {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return `${path}: ${JSON.stringify(actual)?.slice(0, 160)} instead of ${JSON.stringify(expected).slice(0, 160)}`
    for (let index = 0; index < expected.length; index++) {
      const found = difference(actual[index], expected[index], `${path}[${index}]`)
      if (found) return found
    }
    return undefined
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return `${path}: ${JSON.stringify(actual)} instead of an object`
    // Marks are not defaults: one more on a node is a change.
    if ('marks' in actual && !('marks' in expected) && (actual as { marks?: unknown[] }).marks?.length) return `${path}.marks: ${JSON.stringify((actual as { marks: unknown }).marks)} added`
    for (const [key, item] of Object.entries(expected)) {
      if (key === 'headingId') continue
      const found = difference((actual as Record<string, unknown>)[key], item, `${path}.${key}`)
      if (found) return found
    }
    return undefined
  }
  return actual === expected || (expected === null && actual === undefined) ? undefined : `${path}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`
}

beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) })
afterEach(() => { vi.restoreAllMocks() })

describe('Markdown contract of the schema', () => {
  it('declares the Markdown form of every node and mark', () => {
    const manifest = describeMarkdownSchema(builtinPlugins())
    const declared = new Set(Object.keys(MARKDOWN_FORMS))
    const types = [...manifest.nodes.map(node => node.name), ...manifest.marks.map(mark => `mark:${mark.name}`)]
    expect(types.filter(type => !declared.has(type)), 'Declare it in schema/markdownForms.ts').toEqual([])
    expect([...declared].filter(type => !types.includes(type)), 'Remove it from schema/markdownForms.ts').toEqual([])
  })

  it('keeps every standard and dialect form editable in the page source, and an edit next to it keeps it exactly', () => {
    const plugins = builtinPlugins()
    const mismatches: string[] = []
    const pending = new Set<string>()
    for (const sample of samples()) {
      const token = [...typesOf(sample.blocks)].some(type => MARKDOWN_FORMS[type] === 'token')
      const session = createMarkdownSourceSession({ value: value(sample.blocks), plugins })
      try {
        const reasons = [...new Set([...session.blocks.values()].map(block => block.reason))].join(', ')
        const listed = PENDING[sample.name]
        if (listed) {
          if (reasons && reasons !== listed.reasons) mismatches.push(`${sample.name}: protected (${reasons}), PENDING says ${listed.reasons}`)
          if (reasons) pending.add(sample.name)
        } else if (reasons && !token) mismatches.push(`${sample.name}: protected (${reasons})`)
        else if (!reasons && token) mismatches.push(`${sample.name}: a token is editable, declare its form`)
        const unchanged = session.apply(session.text)
        if (!unchanged.ok || unchanged.changed) mismatches.push(`${sample.name}: unchanged text ${unchanged.ok ? 'changes the page' : `is refused: ${unchanged.diagnostics[0]?.message}`}`)
        if (reasons) continue
        // A block its Markdown names (a table a chart draws from, `{#id}`) is one block: a copy is not it again. The next test edits it.
        if (!sample.inline && /^\{#/m.test(session.text)) continue
        // The edited block is read from its Markdown; a copy of a block after a paragraph is read from Markdown as well.
        const body = session.text.slice('Úvod.\n\n'.length)
        const at = session.text.lastIndexOf('po.')
        const [text, expected] = sample.inline
          ? [`${session.text.slice(0, at)}potom.${session.text.slice(at + 3)}`, edited(sample.blocks)]
          : [`${session.text}\nOddělovač.\n\n${body}`, [...sample.blocks, p([t('Oddělovač.')]), ...sample.blocks]]
        const result = session.apply(text)
        const found = result.ok ? difference((result.value.document.content as unknown as JSONContent[]).slice(1), expected) : `refused: ${result.diagnostics[0]?.message}`
        if (found) mismatches.push(`${sample.name}: the edit ${found}`)
      } finally {
        session.destroy()
      }
    }
    expect(mismatches).toEqual([])
    expect(Object.keys(PENDING).filter(name => !pending.has(name)), 'No longer protected: remove from PENDING').toEqual([])
  }, 180_000)

  it('protects only the item or cell that holds a token; the rest of its list or table stays text and an edit there keeps it (P7)', () => {
    const blocks = webDocument.document.content as JSONContent[]
    const isToken = (nodes: JSONContent[]) => [...typesOf(nodes)].some(type => MARKDOWN_FORMS[type] === 'token')
    const inline = (blocks.find(block => block.type === 'paragraph' && (block.content?.length ?? 0) > 5)?.content ?? []).filter(item => isToken([item]))
    // What an item or cell holds: a paragraph with an inline token, or a block token after a paragraph.
    const holders = [...inline.map(item => [p([t('Před '), item, t(' po.')])]), ...blocks.filter(block => isToken([block])).map(block => [p([t('Bod')]), block])]
    const plain = (text: string) => [p([t(text)])]
    const contexts: Record<string, (contents: JSONContent[][]) => JSONContent> = {
      bullet: contents => ({ type: 'bulletList', content: contents.map(content => ({ type: 'listItem', content })) }),
      ordered: contents => ({ type: 'orderedList', attrs: { start: 1 }, content: contents.map(content => ({ type: 'listItem', content })) }),
      task: contents => ({ type: 'taskList', content: contents.map(content => ({ type: 'taskItem', attrs: { checked: false }, content })) }),
      cell: contents => ({ type: 'table', content: [
        { type: 'tableRow', content: [{ type: 'tableHeader', content: [p([t('A')])] }, { type: 'tableHeader', content: [p([t('B')])] }, { type: 'tableHeader', content: [p([t('C')])] }] },
        { type: 'tableRow', content: contents.map(content => ({ type: 'tableCell', content })) },
      ] }),
    }
    expect(holders.length).toBeGreaterThan(0)
    const mismatches: string[] = []
    for (const holder of holders) {
      for (const [context, wrap] of Object.entries(contexts)) {
        const block = wrap([plain('jedna'), holder, plain('tři po.')])
        const name = `${[...typesOf(holder)].filter(type => MARKDOWN_FORMS[type] === 'token').join('+')} in ${context}`
        if (!allowed(block)) continue
        const session = createMarkdownSourceSession({ value: value([block]), plugins: builtinPlugins() })
        try {
          const kept = [...session.blocks.values()]
          if (kept.length !== 1 || !kept[0]!.inline) { mismatches.push(`${name}: protected ${kept.map(item => `${item.kind}${item.inline ? ' alone' : ''}`).join(', ')}`); continue }
          const at = session.text.lastIndexOf('po.')
          const result = session.apply(`${session.text.slice(0, at)}potom.${session.text.slice(at + 3)}`)
          const found = result.ok ? difference((result.value.document.content as unknown as JSONContent[]).slice(1), edited([block])) : `refused: ${result.diagnostics[0]?.message}`
          if (found) mismatches.push(`${name}: the edit ${found}`)
        } finally {
          session.destroy()
        }
      }
    }
    expect(mismatches).toEqual([])
  })

  it('keeps a chart linked to the table it draws from, and the table\'s layout, when that table is edited in the source', () => {
    // P5: a chart and its table were protected together. The table's cells keep their ids by position, so the chart stays linked;
    // P7: its column widths, colour, row height and a cell aligned apart from its column come back by the table's id the same way.
    const blocks = webDocument.document.content as JSONContent[]
    const table = blocks.find(block => block.type === 'table')!, chart = blocks.find(block => block.type === 'chart')!
    const session = createMarkdownSourceSession({ value: value([table, chart]), plugins: builtinPlugins() })
    try {
      expect([...session.blocks.values()].map(block => block.reason)).toEqual([])
      expect(session.text).toContain('Leden')
      const result = session.apply(session.text.replace('| Leden', '| Březen'))
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
      const [readTable, readChart] = (result.value.document.content as unknown as JSONContent[]).slice(1)
      const ids = (node: JSONContent): unknown => [node.attrs?.chartRef ?? null, ...(node.content ?? []).filter(child => child.type !== 'paragraph').map(ids)]
      expect(ids(readTable!)).toEqual(ids(table))
      expect(difference(readTable, JSON.parse(JSON.stringify(table).replace('"Leden"', '"Březen"')))).toBeUndefined()
      const data = readChart!.attrs!.data as { source: unknown }
      expect(data.source).toEqual((chart.attrs!.data as { source: unknown }).source)
      expect(readChart.content![1]!.content![0]!.attrs!.value).toBe('Březen')
    } finally {
      session.destroy()
    }
  })

  it('keeps the corpus the server writer is checked on', () => {
    // The server writer's output must equal the editor's for each document (golden file). One document per context, its
    // samples in one list, quote, alert or table, keeps the file small; the page source checks above take them one by one.
    const merged = (blocks: JSONContent[]) => blocks.reduce<JSONContent[]>((all, block) => {
      const last = all.at(-1)
      if (!last || last.type !== block.type || !['bulletList', 'orderedList', 'taskList', 'blockquote', 'callout', 'table'].includes(block.type!)) return [...all, block]
      return [...all.slice(0, -1), { ...last, content: [...last.content!, ...block.content!.slice(block.type === 'table' ? 1 : 0)] }]
    }, [])
    const contexts = Object.keys(CONTEXTS)
    const blocks = webDocument.document.content as JSONContent[]
    const inline = (blocks.find(block => block.type === 'paragraph' && (block.content?.length ?? 0) > 5)?.content ?? [])
      .filter(node => node.type !== 'text' || node.marks?.length)
    const corpus = [
      { name: 'blocks', content: value(blocks.filter(block => block.type !== 'paragraph' || block.content?.length)) },
      ...contexts.map(context => ({ name: `inline in ${context}`, content: value(merged(inline
        .filter(item => context !== 'heading' || item.type !== 'hardBreak')
        .map(item => CONTEXTS[context]!(item.type === 'hardBreak' ? [t('Před'), item, t('po.')] : [t('Před '), item, t(' po.')])))) })),
      ...contexts.map(context => ({ name: `hostile in ${context}`, content: value(merged(HOSTILE
        .map(text => CONTEXTS[context]!([t(`Před ${text} / `), t(text, [{ type: 'bold' }]), t(' po.')])))) })),
    ]
    // A document per line, as EditorMarkdownWriterParityTests writes the golden file of it.
    const generated = `[\n${corpus.map(entry => JSON.stringify(entry)).join(',\n')}\n]\n`
    if (update) { fs.writeFileSync(corpusPath, generated); return }
    const stored = fs.existsSync(corpusPath) ? fs.readFileSync(corpusPath, 'utf8').replace(/\r\n/g, '\n') : ''
    expect(stored, 'tests/fixtures/content/conformance.json is out of date: regenerate it (see the top of this file)').toBe(generated)
  })
})
