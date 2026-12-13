// @vitest-environment jsdom
import { afterAll, describe, expect, it } from 'vitest'
import { MarkdownPluginRegistry } from '../core/plugins/registry'
import { MarkdownDocumentCodec, readMarkdownLiterally } from '../engine/documentCodec'
import { createTiptapEditor } from '../engine/editorFactory'
import { builtinPlugins } from './builtinPlugins.testSupport'

// The bare links of the editor's reader (5.4): a `==` inside one is text, never a highlight (markdownImportSyntax.ts `inBareLink`, which
// asks markdown-it's linkify). The server reads the same (MarkdownToRich `AddressEqualsParser`, BareLinks.cs) from the patterns this
// test writes, compiled from the very linkify instance the editor uses, and checks itself against the cases below
// (BareLinksTests). After a change of linkify or of the cases:
//   ATLAS_UPDATE_SCHEMA=1 pnpm --filter @atlas/markdown exec vitest run --configLoader runner src/schema/linkify.test.ts
const update = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.ATLAS_UPDATE_SCHEMA === '1'
const fs = await import(/* @vite-ignore */ `node:${'fs'}`) as { existsSync(path: string): boolean; readFileSync(path: string, encoding: 'utf8'): string; writeFileSync(path: string, data: string): void }
// Node's URL: jsdom replaces the global one.
const { fileURLToPath, URL: NodeUrl } = await import(/* @vite-ignore */ `node:${'url'}`) as { fileURLToPath(url: string): string; URL: typeof URL }
const path = fileURLToPath(new NodeUrl('../../schema/linkify-patterns.json', import.meta.url).href)

interface Linkify {
  match(text: string): readonly { index: number; lastIndex: number }[] | null
  re: Record<string, RegExp>
}

const codec = new MarkdownDocumentCodec('rich', new MarkdownPluginRegistry(builtinPlugins(), 'rich'), { profile: 'rich' })
const editor = createTiptapEditor({ element: null, editable: false, extensions: codec.extensions, content: { type: 'doc', content: [{ type: 'paragraph' }] } })
readMarkdownLiterally(editor)
afterAll(() => editor.destroy())
const linkify = (editor.storage as unknown as { markdown: { parser: { md: { linkify: Linkify } } } }).markdown.parser.md.linkify

/** Words as a reader writes them, with an address of each kind linkify knows and look-alikes it does not. */
const WORDS = [
  'https://example.test/a_b?x==y', 'ftp://files.example.test/a==b', '//cdn.example.com/a==b', 'mailto:a==b==c@x.cz', 'www.firma.cz/?a==b==',
  'a==b==c@example.test', 'x==y==z@firma.cz', 'firma.cz/?a==b==', 'example.test/?a==b==', 'pre==fix==x.com', 'sub.example.com?q==x==',
  'a.b==c==d', '1.2.3.4/?a==b==', 'a==b==c@x.co.uk', 'é==a==b@x.cz', 'user@x.cz==y==', 'x.museum/a==b==', 'x.shop==y==', 'x.dev==y==',
  'x.io==y==', 'x.\u212Aw/a==b==', 'x.\u212Bx/a==b==', 'localhost/a==b==', 'xn--80ak6aa92e.com/a==b==', 'příklad.cz/a==b==', 'x.рф/a==b==', '**a==b==c@firma.cz**', '(firma.cz/a==b==)',
  '<https://example.test/a==b>', '"a==b@x.cz"', 'a@b', 'http://a', 'mailto:', 'x==y', 'test.cz.', 'a_b.cz/?c==d==', 'https://a.cz/x==y==z.',
]
/** Paragraphs read by the editor: where a `==` opens or closes a highlight next to bare links. */
const PARAGRAPHS = [
  'a==b==c@example.test', 'x==y==z@firma.cz', 'example.test/?a==b==', 'Před firma.cz/?a==b== po.', '**a==b==c@firma.cz**', '==ano== a firma.cz/?x==y',
  'user@x.cz==y==', 'x.shop==y==', 'pre==fix==x.com', 'a==b== c.cz', '==a firma.cz/b== c==', 'https://example.test/a_b?x==y / **https://example.test/a_b?x==y** po.',
  // A closer is looked for past whole code spans, links and autolinks, as markdown-it skips them.
  '==a `https://a.cz/x==y` b== c', '==a [x](https://a.cz/?q==b) c==', '==a [https://a.cz/?q==b](https://a.cz) c==', '==a <https://a.cz/x==y> b== c',
  '==a \\== b== c', '==a ``x`` firma.cz/?q==b c==', '==a `neuzavřený firma.cz/?q==b c==',
]

function generated(): string {
  // The schema validators compile on first use.
  linkify.match('http://a.cz //a.cz mailto:a@b.cz')
  const source = (name: string) => linkify.re[name]!.source
  const patterns = { schemaSearch: source('schema_search'), http: source('http'), noHttp: source('no_http'), mailto: source('mailto'),
    linkFuzzy: source('link_no_ip_fuzzy_global'), emailFuzzy: source('email_fuzzy_global') }
  const words = WORDS.map(word => ({ word, links: (linkify.match(word) ?? []).map(link => [link.index, link.lastIndex]) }))
  const paragraphs = PARAGRAPHS.map(markdown => ({ markdown, content: codec.parseMarkdown(editor, markdown, { preserveWhitespace: true }).toJSON().content![0]!.content }))
  return `${JSON.stringify({ linkify: patterns, words, paragraphs }, null, 2)}\n`
}

describe('bare links of the editor reader', () => {
  it('are the patterns and cases the server is checked on', () => {
    const text = generated()
    if (update) { fs.writeFileSync(path, text); return }
    const stored = fs.existsSync(path) ? fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
    expect(stored, 'src/Atlas.Markdown/schema/linkify-patterns.json is out of date: regenerate it (see the top of this file)').toBe(text)
  })

  it('read a hand-written == in a bare e-mail or domain as text', () => {
    const read = (markdown: string) => JSON.stringify(codec.parseMarkdown(editor, markdown, { preserveWhitespace: true }).toJSON().content![0]!.content)
    expect(read('x==y==z@firma.cz')).not.toContain('highlight')
    expect(read('firma.cz/?a==b==')).not.toContain('highlight')
    expect(read('==ano== a firma.cz')).toContain('highlight')
  })
})
