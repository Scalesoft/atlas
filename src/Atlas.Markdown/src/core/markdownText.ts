/** An `&` that would read as an entity (`&lt;`, `&#38;`); written `&amp;`, it reads back as itself. */
const ENTITY_AMPERSAND = /&(?=#\d+;|#[xX][\da-fA-F]+;|[A-Za-z][A-Za-z\d]*;)/g
/**
 * What would open the dialect's markup (§2.5), as markdownImportSyntax `highlight` and markdownInput `mathInline` read it:
 * `==` before a character other than `=` or a space (not in a word that starts as an address, `https://`, `ftp://`,
 * `www.`, which the reader's linkify leaves alone) and `$` before
 * one other than a space. Without an opener nothing closes, so the text reads back as itself. Only for a schema that has
 * the mark or the node: without them the reader leaves both as text.
 */
const HIGHLIGHT_OPENER = String.raw`(?<!(?:^|\s)(?:(?:https?|ftp):\/\/|www\.)\S*)==(?=[^=\s]|$)`
const MATH_OPENER = String.raw`\$(?=\S|$)`
const DIALECT_ESCAPES = {
  both: new RegExp(`${HIGHLIGHT_OPENER}|${MATH_OPENER}`, 'g'),
  highlight: new RegExp(HIGHLIGHT_OPENER, 'g'),
  math: new RegExp(MATH_OPENER, 'g'),
}

export interface MarkdownTextState {
  options: { escapeExtraCharacters?: RegExp }
  /** The serializer's node and mark specs, by name: what the schema has. */
  nodes: Readonly<Record<string, unknown>>
  marks: Readonly<Record<string, unknown>>
  text(text: string, escape?: boolean): void
  esc(text: string, startOfLine?: boolean): string
}

/** prosemirror-markdown's own hook escapes these with its other characters, so a backslash is not escaped twice. */
export function withDialectEscapes<S extends MarkdownTextState>(state: S): S {
  const highlight = 'highlight' in state.marks, math = 'mathInline' in state.nodes
  state.options.escapeExtraCharacters = highlight && math ? DIALECT_ESCAPES.both : highlight ? DIALECT_ESCAPES.highlight : math ? DIALECT_ESCAPES.math : undefined
  return state
}

/**
 * Writes text that reads back as itself: Markdown's characters, an `&` of an entity and the dialect's `==` and `$`
 * are escaped; `tags` also writes `<` and `>` as entities, as a text node does. EditorMarkdownWriter writes the same.
 */
export function writeMarkdownText(state: MarkdownTextState, text: string, tags = false): void {
  const value = text.replace(ENTITY_AMPERSAND, '&amp;')
  withDialectEscapes(state).text(tags ? value.replace(/</g, '&lt;').replace(/>/g, '&gt;') : value)
}

/** Escaped text to write inside other syntax (an image's alt text). */
export function escapeMarkdownText(state: MarkdownTextState, text: string): string {
  return withDialectEscapes(state).esc(text.replace(ENTITY_AMPERSAND, '&amp;'))
}
