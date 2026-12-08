// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import type { MarkdownRichValue } from '../core'
import { createMarkdownSourceSession } from '../source/session'
import { describeMarkdownSchema } from '.'
import { builtinPlugins } from './builtinPlugins.testSupport'
import { MARKDOWN_FORMS } from './markdownForms'

// The Markdown contract of the schema (docs/markdown/analysis-source-5.4.md §5, contract R1–R4 of the dialect):
// - every node and mark declares its Markdown form (markdownForms.ts);
// - a `standard` or `dialect` one stays editable in the page source in every context (paragraph, list, task, quote, alert,
//   table cell, heading), with every hostile text, and unchanged text gives back the same page (R1);
// - the server writes the same Markdown (R4): the samples go to tests/fixtures/content/conformance.json, whose Markdown
//   EditorMarkdownWriterParityTests writes and the web golden test (src/Atlas.Web/src/wikiImportGolden.test.ts) checks.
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
 * What the page source still protects although the form says it could be text, with the package that removes it. The
 * test fails both when a sample outside this list is protected and when one listed here no longer is: shrink it.
 */
const PENDING: Readonly<Record<string, string>> = {
  'block heading aligned': 'Markdown carries no alignment of a paragraph or heading; carrying it by the block\'s identity is 5.5 (P7).',
  'block bulletList': 'A nested ordered list from 3 does not interrupt its item\'s paragraph (CommonMark: only from 1); both writers should separate it with a blank line, 5.5 (P7).',
  'block table+chart': 'P5: the source checks a chart without the table it draws from.',
}

/** Texts that look like Markdown or the dialect (the measurement of the analysis, §3). */
const HOSTILE = [
  'a*b*c', 'a_b_c', 'snake_case', '2 * 3 * 4', '**ne tučně**', '`tick`', 'a ` b', 'C:\\Portal\\data', 'konec\\', 'x\\*y',
  '<tag>', 'a < b > c', '&amp; &lt;yyyy&gt;', 'AT&T', '[ne odkaz]', '[x](y)', '![alt](src)', 'svislá | čára', '# ne nadpis',
  '1. ne seznam', '- ne odrážka', '> ne citace', '---', '===', '~~ne škrt~~', '==ne zvýraznění==', '$5 a $6', '$x$', '$$',
  'https://example.test/a_b?x==y', ':smile:', '@zmínka', '{#id}', ' mezera na kraji ', 'dvě  mezery', '„uvozovky“', '<!-- komentář -->',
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

interface Sample { name: string; blocks: JSONContent[] }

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

function samples(): Sample[] {
  const blocks = webDocument.document.content as JSONContent[]
  const result: Sample[] = []
  // Each block of the fixture alone; a chart with the table it draws from, as they come together.
  for (const block of blocks) {
    if (block.type === 'paragraph' && !block.content?.length) continue
    if (block.type === 'chart') continue
    const chart = block.type === 'table' ? blocks.find(item => item.type === 'chart') : undefined
    result.push({ name: `block ${block.type}${chart ? '+chart' : ''}${block.attrs?.textAlign ? ' aligned' : ''}`, blocks: chart ? [block, chart] : [block] })
  }
  // Each inline node and marked text of the fixture's paragraph, in every context.
  const inline = (blocks.find(block => block.type === 'paragraph' && (block.content?.length ?? 0) > 5)?.content ?? [])
    .filter(node => node.type !== 'text' || node.marks?.length)
  for (const item of inline) {
    const name = item.type === 'text' ? item.marks!.map(mark => mark.type).join('+') : item.type!
    for (const [context, wrap] of Object.entries(CONTEXTS)) {
      if (context === 'heading' && item.type === 'hardBreak') continue
      // A line break between spaces would start its line with one, which Markdown drops (and nobody sees).
      result.push({ name: `${name} in ${context}`, blocks: [wrap(item.type === 'hardBreak' ? [t('Před'), item, t('po.')] : [t('Před '), item, t(' po.')])] })
    }
  }
  // Each hostile text, plain and bold, in every context.
  for (const text of HOSTILE) {
    for (const [context, wrap] of Object.entries(CONTEXTS)) {
      result.push({ name: `${JSON.stringify(text)} in ${context}`, blocks: [wrap([t(`Před ${text} po.`)])] })
      result.push({ name: `${JSON.stringify(text)} bold in ${context}`, blocks: [wrap([t('Před '), t(text, [{ type: 'bold' }]), t(' po.')])] })
    }
  }
  return result
}

const value = (blocks: JSONContent[]): MarkdownRichValue => ({ format: 'atlas-rich', version: 1, plugins: webDocument.plugins,
  document: { type: 'doc', content: [p([t('Úvod.')]), ...blocks] } as MarkdownRichValue['document'] })

beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) })
afterEach(() => { vi.restoreAllMocks() })

describe('Markdown contract of the schema', () => {
  it('declares the Markdown form of every node and mark', () => {
    const manifest = describeMarkdownSchema(builtinPlugins())
    const declared = new Set(Object.keys(MARKDOWN_FORMS))
    const types = [...manifest.nodes.map(node => node.name), ...manifest.marks.map(mark => `mark:${mark.name}`)]
    expect(types.filter(type => !declared.has(type)), 'Declare it in schema/markdownForms.ts').toEqual([])
    expect([...declared].filter(type => !types.includes(type)), 'Remove it from schema/markdownForms.ts').toEqual([])
    // The fixture the samples come from holds every one of them.
    const used = typesOf([webDocument.document as JSONContent])
    expect(types.filter(type => !used.has(type))).toEqual([])
  })

  it('keeps every standard and dialect form editable in the page source, and unchanged text the same page', () => {
    const plugins = builtinPlugins()
    const mismatches: string[] = []
    const pending = new Set<string>()
    for (const sample of samples()) {
      const token = [...typesOf(sample.blocks)].some(type => MARKDOWN_FORMS[type] === 'token')
      const session = createMarkdownSourceSession({ value: value(sample.blocks), plugins })
      try {
        const reasons = [...session.blocks.values()].map(block => block.reason)
        if (sample.name in PENDING) {
          if (reasons.length) pending.add(sample.name)
        } else if (reasons.length && !token) mismatches.push(`${sample.name}: protected (${reasons.join(', ')})`)
        else if (!reasons.length && token) mismatches.push(`${sample.name}: a token is editable, declare its form`)
        const result = session.apply(session.text)
        if (!result.ok || result.changed) mismatches.push(`${sample.name}: unchanged text ${result.ok ? 'changes the page' : `is refused: ${result.diagnostics[0]?.message}`}`)
      } finally {
        session.destroy()
      }
    }
    expect(mismatches).toEqual([])
    expect(Object.keys(PENDING).filter(name => !pending.has(name)), 'No longer protected: remove from PENDING').toEqual([])
  }, 120_000)

  it('keeps the corpus the server writer is checked on', () => {
    // The server writer's output must equal the editor's for each document (golden file). One document per context, its
    // samples in one list, quote or table, keeps the file small; the page source checks above take them one by one.
    const merged = (blocks: JSONContent[]) => blocks.reduce<JSONContent[]>((all, block) => {
      const last = all.at(-1)
      if (!last || last.type !== block.type || !['bulletList', 'blockquote', 'table'].includes(block.type!)) return [...all, block]
      return [...all.slice(0, -1), { ...last, content: [...last.content!, ...block.content!.slice(block.type === 'table' ? 1 : 0)] }]
    }, [])
    const contexts = ['paragraph', 'heading', 'bullet', 'quote', 'cell'] as const
    const blocks = webDocument.document.content as JSONContent[]
    const inline = (blocks.find(block => block.type === 'paragraph' && (block.content?.length ?? 0) > 5)?.content ?? [])
      .filter(node => node.type !== 'text' || node.marks?.length)
    const corpus = [
      { name: 'blocks', content: value(blocks.filter(block => block.type !== 'paragraph' || block.content?.length)) },
      ...contexts.map(context => ({ name: `inline in ${context}`, content: value(merged(inline
        .filter(item => context !== 'heading' || item.type !== 'hardBreak').map(item => CONTEXTS[context]!([t('Před '), item, t(' po.')])))) })),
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
