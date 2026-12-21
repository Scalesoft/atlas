import { Extension, InputRule } from '@tiptap/core'

/**
 * Three replacements that cannot damage technical text: `--`, `->` and `<-` typed between words, `...` after a word, each once the next
 * word begins (`npm test -- --watch` has none). Never in inline code being typed or on a line with a command's options. Quotes, fractions,
 * `(c)` and `x^2` stay as typed.
 */
const between = (typed: string, sign: string, before = '\\S ') => new InputRule({
  find: new RegExp(`${before}${typed.replaceAll('.', '\\.')} [^\\s-]$`, 'u'),
  handler: ({ state, range }) => {
    const $at = state.doc.resolve(range.to), line = $at.parent.textBetween(0, $at.parentOffset, undefined, ' ')
    if (line.split('`').length % 2 === 0 || /(?:^|\s)--?[a-z]/i.test(line)) return null
    const end = range.to - ' x'.length
    state.tr.insertText(sign, end - typed.length, end)
  },
})

export const Typography = Extension.create({
  name: 'typography',
  addInputRules: () => [between('--', '—'), between('->', '→'), between('<-', '←'), between('...', '…', '\\p{L}')],
})
