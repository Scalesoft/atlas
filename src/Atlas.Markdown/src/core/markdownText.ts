/** An `&` that would read as an entity (`&lt;`, `&#38;`); written `&amp;`, it reads back as itself. */
const ENTITY_AMPERSAND = /&(?=#\d+;|#[xX][\da-fA-F]+;|[A-Za-z][A-Za-z\d]*;)/g
/**
 * What would open the dialect's markup (§2.5), each only for a schema that has the mark or node (without it the reader
 * leaves the text alone); without an opener nothing closes, so the text reads back as itself:
 * - `==` before a character other than `=` or a space, as markdownImportSyntax `highlight` reads it (not in a word that
 *   starts as an address, `https://`, `ftp://`, `www.`, which the reader's linkify leaves alone);
 * - `$` before a character other than a space, as markdownInput `mathInline` reads it;
 * - the `:` of `:secret{` (secrets/markdown.ts), which would read as a reference to a password, or refuse the text.
 */
const OPENERS = {
  highlight: String.raw`==(?=[^=\s]|$)`,
  mathInline: String.raw`\$(?=\S|$)`,
  secretInlineReference: String.raw`:(?=secret\{)`,
}
/** A word that starts as an address, up to a `$` that ends it (whether that one opens math depends on what follows). */
const ADDRESS = String.raw`(?<=^|\s)(?:(?:https?|ftp):\/\/|www\.)(?:[^\s$]|\$(?=\S))*`
const escapes = new Map<string, RegExp | undefined>()

/**
 * prosemirror-markdown escapes with `text.replace(escapeExtraCharacters, '\\$&')`; this pattern takes an address whole and
 * escapes only its other openers. A lookbehind for the address rescanned the word for every `==`: quadratic.
 */
class AddressAwareEscapes extends RegExp {
  constructor(openers: string, private readonly inAddress?: RegExp) { super(`(${ADDRESS})|${openers}`, 'g') }

  override [Symbol.replace](text: string): string {
    return super[Symbol.replace](text, (match: string, address?: string) =>
      address === undefined ? `\\${match}` : this.inAddress ? address.replace(this.inAddress, '\\$&') : address)
  }
}

function dialectEscapes(active: Array<keyof typeof OPENERS>): RegExp | undefined {
  const source = (names: typeof active) => names.map(name => OPENERS[name]).join('|')
  const others = active.filter(name => name !== 'highlight')
  if (others.length === active.length) return others.length ? new RegExp(source(others), 'g') : undefined
  return new AddressAwareEscapes(source(active), others.length ? new RegExp(source(others), 'g') : undefined)
}

export interface MarkdownTextState {
  options: { escapeExtraCharacters?: RegExp }
  /** The serializer's node and mark specs, by name: what the schema has. */
  nodes: Readonly<Record<string, unknown>>
  marks: Readonly<Record<string, unknown>>
  text(text: string, escape?: boolean): void
  esc(text: string, startOfLine?: boolean): string
}

/**
 * prosemirror-markdown's `esc`, except that an underscore stays unescaped only between two letters or digits (`snake_case`): one
 * beside another underscore (`___`, `__init__`) is escaped too, else the one left between two escaped ones opens emphasis with the
 * next such one of the paragraph. EditorMarkdownWriter `Esc` writes the same.
 */
function esc(this: MarkdownTextState, str: string, startOfLine = false): string {
  const word = /[A-Za-z0-9]/
  str = str.replace(/[`*\\~[\]_]/g, (match, index: number) => match === '_' && index > 0 && index + 1 < str.length && word.test(str[index - 1]!) && word.test(str[index + 1]!) ? match : `\\${match}`)
  if (startOfLine) str = str.replace(/^(\+[ ]|[-*>])/, '\\$&').replace(/^(\s*)(#{1,6})(\s|$)/, '$1\\$2$3').replace(/^(\s*\d+)\.\s/, '$1\\. ')
  if (this.options.escapeExtraCharacters) str = str.replace(this.options.escapeExtraCharacters, '\\$&')
  return str
}

/** prosemirror-markdown's own hook escapes these with its other characters, so a backslash is not escaped twice. */
export function withDialectEscapes<S extends MarkdownTextState>(state: S): S {
  state.esc = esc
  const active = (Object.keys(OPENERS) as Array<keyof typeof OPENERS>).filter(name => name in (name === 'highlight' ? state.marks : state.nodes))
  const key = active.join()
  if (!escapes.has(key)) escapes.set(key, dialectEscapes(active))
  state.options.escapeExtraCharacters = escapes.get(key)
  return state
}

/**
 * Writes text that reads back as itself: Markdown's characters, an `&` of an entity and the dialect's openers are
 * escaped; `tags` also writes `<` and `>` as entities, as a text node does. EditorMarkdownWriter writes the same.
 */
export function writeMarkdownText(state: MarkdownTextState, text: string, tags = false): void {
  const value = text.replace(ENTITY_AMPERSAND, '&amp;')
  withDialectEscapes(state).text(tags ? value.replace(/</g, '&lt;').replace(/>/g, '&gt;') : value)
}

/** Escaped text to write inside other syntax (an image's alt text). */
export function escapeMarkdownText(state: MarkdownTextState, text: string): string {
  return withDialectEscapes(state).esc(text.replace(ENTITY_AMPERSAND, '&amp;'))
}
