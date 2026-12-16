import { Extension, type Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { parseMarkdownContent } from '../engine/documentCodec'
import { createMarkdownEditorController } from './controller'
import { createMarkdownOverlayOwnerId, markdownOverlayOwnerAttribute, markdownOverlaysFor } from './overlay'
import type { MarkdownPlugin } from './plugins/types'

/**
 * One line of an object's text written in place (AGENTS.md „Every text of every object is Markdown“): a page's or a board's title, a
 * diagram's caption, a chart's title. The page editor's inline variant: the marks one line keeps (bold, italic, strike, code, link,
 * `INLINE_FIELD_FORMATTING`), typed as on a page (`**`, `` ` ``, Ctrl+B/I/E/K), never a block. `createInlineFieldPlugin` is that
 * behaviour for any editor of the line (Atlas's Vue field adds it to its MarkdownEditor); `createInlineMarkdownField` is the field
 * itself where no framework is (a component's own DOM: the diagram's dialog, the chart's inspector). The value is that line of Atlas
 * Markdown; `plainInlineMarkdown` is its plain text (aria, alt, a title attribute), `renderInlineMarkdown` draws it where it is read.
 */
export const INLINE_FIELD_FORMATTING = ['bold', 'italic', 'strike', 'code', 'link'] as const

/** A line read as Markdown stays one line of inline text: a start that would open a block is escaped, line breaks join it. */
export function escapeInlineFieldMarkdown(text: string): string {
  const line = text.replace(/\s*\n\s*/g, ' ')
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return line.replace(/^(\s*)/, '$1\\')
  return line
    .replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+*](?=\s)|```|~~~)/, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2')
}

/** What an editor wrote for the line as one line: block markup pasted in dropped at the start of each line, the lines joined. */
export function inlineFieldMarkdown(markdown: string): string {
  return markdown.split('\n')
    .map(line => line.replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/, '').trim())
    .filter(Boolean).join(' ')
}

/**
 * The value of the line an inline field holds (`createInlineFieldPlugin` keeps it one paragraph): what the editor wrote for it, a start
 * that would open a block escaped (the writer leaves `1) ` and `+ ` as they are).
 */
export function inlineFieldValue(markdown: string): string {
  return escapeInlineFieldMarkdown(markdown.trim())
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/**
 * The plain text of a line of inline Markdown (Atlas.Web `plainTitle`, server `InlineMarkdownText.Plain`): marks, links, escapes and
 * entities gone; a start that would open a block is its text. Several lines (a note) lose their block prefixes.
 */
export function plainInlineMarkdown(markdown: string | null | undefined): string {
  const lines = (markdown ?? '').split('\n')
  return (lines.length > 1 ? lines.map(line => line.replace(/^\s*(?:#{1,6}\s+|>\s?|[-+*]\s+|\d+[.)]\s+)/, '')) : lines)
    .join(' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<((?:https?|mailto):[^\s<>]+)>/gi, '$1')
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\w\\*])([*_])(?=\S)(.+?)(?<=\S)\1(?![\w*])/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+.!|<>~=$:-])/g, '$1')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal?: string, hex?: string, name?: string) =>
      decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name!.toLowerCase()] ?? entity)
    .replace(/\s+/g, ' ').trim()
}

// What can draw differently from its characters: an escape, a mark, a link, an entity, raw HTML, the dialect (==, :emoji:, $math$).
const MARKUP = /[\\*_`~[<$]|==|:[\w+-]+:|&(?:#\d+|#x[\da-f]+|[a-z]+);/i
const ELEMENTS: Record<string, string> = { bold: 'strong', italic: 'em', strike: 's', code: 'code', highlight: 'mark', underline: 'u' }

/**
 * Draws a line of inline Markdown into `target` as inline elements only (`strong`, `em`, `s`, `code`, `mark`), read as `editor` reads
 * Markdown: a link is its text, an inline component its name, never HTML from the text. Without an editor, or without markup, its text.
 */
export function renderInlineMarkdown(target: HTMLElement, markdown: string, editor?: Editor): void {
  const doc = target.ownerDocument
  if (!editor || !MARKUP.test(markdown)) { target.textContent = editor ? markdown : plainInlineMarkdown(markdown); return }
  const inline = (node: PMNode): Node => {
    if (node.isText) {
      return node.marks.reduceRight<Node>((inner, mark) => {
        const name = ELEMENTS[mark.type.name]
        if (!name) return inner
        const element = doc.createElement(name); element.append(inner); return element
      }, doc.createTextNode(node.text ?? ''))
    }
    const attrs = node.attrs as Record<string, unknown>
    const name = [attrs.title, attrs.name, attrs.label, attrs.text, attrs.emoji].find(value => typeof value === 'string') as string | undefined
    return doc.createTextNode(node.type.name === 'hardBreak' ? ' ' : name ?? node.textContent)
  }
  const parts: Node[] = []
  let read: PMNode
  // An editor that reads no Markdown (a bare Tiptap editor) draws its text.
  try { read = parseMarkdownContent(editor, escapeInlineFieldMarkdown(markdown)) } catch { target.textContent = plainInlineMarkdown(markdown); return }
  read.forEach((block, _offset, index) => {
    if (index) parts.push(doc.createTextNode(' '))
    block.forEach(child => { parts.push(inline(child)) })
  })
  target.classList.add('md-inline-markdown')
  target.replaceChildren(...parts)
}

// A start that the editor's input rules would turn into a block (a heading, a list, a quote, a task, a code block, a rule) when typed.
const BLOCK_START = /^\s*(?:#{1,6}|[-+*]|\d+[.)]|>|(?:[-+*]\s+)?\[[ xX]?\]|`{3,}[\w-]*|~{3,}[\w-]*)$/

function atEnd(state: EditorState): boolean {
  return state.selection.empty && state.selection.to >= state.doc.content.size - 1
}
const overlayOpen = (view: EditorView) => markdownOverlaysFor(view.dom).some(overlay => !overlay.hidden && overlay.getAttribute('aria-hidden') !== 'true')

export interface InlineFieldPluginOptions {
  /** Enter, or Down at the end: the caret goes on (to the text below, out of the dialog's head). */
  readonly onContinue?: (event: KeyboardEvent) => void
  /** The host sees Enter and Down first; preventing its default keeps the caret where it is (a host that closes or saves on Enter). */
  readonly onKeydown?: (event: KeyboardEvent) => void
}

/** The behaviour of one line in an editor: no block typed, no line break, Enter and Down at the end hand the caret on. */
export function createInlineFieldPlugin(options: InlineFieldPluginOptions = {}): MarkdownPlugin {
  return {
    id: 'atlas-inline-field', apiVersion: 1,
    create: () => ({
      extensions: [Extension.create({
        name: 'atlasInlineField',
        // Ahead of every extension's input rules and keymaps (a list's Enter, the hard break's Shift+Enter).
        priority: 10_000,
        addProseMirrorPlugins: () => [new Plugin({
          // Whatever made blocks of it (a paste, a block shortcut, a command): one paragraph again, its text blocks' content joined.
          appendTransaction(transactions, _before, state) {
            const doc = state.doc
            if (!transactions.some(transaction => transaction.docChanged) || (doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph')) return null
            const paragraph = state.schema.nodes.paragraph!
            const parts: PMNode[] = []
            doc.descendants(node => {
              if (!node.isTextblock) return true
              if (parts.length && node.content.size) parts.push(state.schema.text(' '))
              node.content.forEach(child => { if (child.type.name !== 'hardBreak' && paragraph.contentMatch.matchType(child.type)) parts.push(child) })
              return false
            })
            const transaction = state.tr.replaceWith(0, doc.content.size, paragraph.create(null, parts))
            return transaction.setSelection(TextSelection.atEnd(transaction.doc))
          },
          props: {
            handleTextInput(view, from, to, text) {
              const $from = view.state.doc.resolve(from)
              const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
              const block = (text === ' ' && BLOCK_START.test(before)) || (text === '-' && /^\s*(?:--|—)$/.test(before))
              if (!block) return false
              // The character as typed: no rule makes a block of the line.
              view.dispatch(view.state.tr.insertText(text, from, to))
              return true
            },
            handleKeyDown(view, event) {
              if ((event.key !== 'Enter' && event.key !== 'ArrowDown') || event.isComposing || overlayOpen(view)) return false
              const modified = event.shiftKey || event.ctrlKey || event.metaKey || event.altKey
              if (event.key === 'ArrowDown' && (modified || !atEnd(view.state))) return false
              // A modified Enter writes no break in a line (Shift+Enter a backslash in its Markdown) and goes on to whoever listens around
              // it (a form's Ctrl+Enter).
              if (modified) return true
              // Its key: the host hears it here, once, not again as it bubbles.
              event.stopPropagation()
              options.onKeydown?.(event)
              // An Enter the host took stays its.
              if (!event.defaultPrevented) options.onContinue?.(event)
              return true
            },
          },
        })],
      })],
    }),
  }
}

export interface InlineMarkdownFieldOptions extends InlineFieldPluginOptions {
  readonly value: string
  /** Its accessible name. */
  readonly label: string
  readonly placeholder?: string
  /** As a field's maxlength: a change past it is not taken. */
  readonly maxLength?: number
  readonly readOnly?: boolean
  /** Every change of the value the person made (never one set from outside). */
  readonly onInput?: (value: string) => void
}

export interface InlineMarkdownField {
  /** The field's element, in the host given: its editable text is `.ProseMirror` inside. */
  readonly element: HTMLElement
  /** The line of Markdown; set from outside it shows the value without reporting it. */
  value: string
  readOnly: boolean
  focus(): void
  destroy(): void
}

/** The inline field where no framework is: the page editor of one line, mounted into `host`. */
export function createInlineMarkdownField(host: HTMLElement, options: InlineMarkdownFieldOptions): InlineMarkdownField {
  const element = host.ownerDocument.createElement('div')
  element.className = 'md-inline-field'
  // Its own popups (the link field) are its, and the editor around it (a chart's block toolbar) is not: an open one of those would
  // take its Enter otherwise.
  element.setAttribute(markdownOverlayOwnerAttribute, createMarkdownOverlayOwnerId())
  host.append(element)
  let last = options.value
  let readOnly = !!options.readOnly
  const controller = createMarkdownEditorController({
    profile: 'markdown-safe', source: { kind: 'local', value: escapeInlineFieldMarkdown(last) }, editable: !readOnly,
    ...(options.placeholder ? { placeholder: options.placeholder } : {}),
    plugins: [createInlineFieldPlugin({ onContinue: event => options.onContinue?.(event), onKeydown: event => options.onKeydown?.(event) })],
  })
  const detach = controller.attachView(element, { ariaLabel: options.label })
  let setting = false, destroyed = false
  const show = (value: string) => {
    setting = true
    try { controller.setValue(escapeInlineFieldMarkdown(value)) } finally { setting = false; revision = controller.state.contentRevision }
  }
  // Only a change of its text the person made counts: a caret, a focus or a value set from outside reports nothing, and an untouched
  // line keeps its own spelling (the editor would write `1. ` as `1\. `, `<` as `&lt;`).
  let revision = controller.state.contentRevision
  const unsubscribe = controller.subscribe(state => {
    if (setting || state.contentRevision === revision) return
    revision = state.contentRevision
    if (state.changeOrigin !== 'local') return
    const next = inlineFieldValue(controller.getValue())
    if (next === last) return
    // Refused as maxlength refuses the character: the field goes back to what it held.
    if (options.maxLength !== undefined && next.length > options.maxLength) { show(last); return }
    last = next
    options.onInput?.(next)
  })
  return {
    element,
    get value() { return last },
    set value(value: string) { if (value !== last) { last = value; show(value) } },
    get readOnly() { return readOnly },
    set readOnly(value: boolean) { readOnly = value; controller.setEditable(!value) },
    focus() {
      // At once, as a field's focus is (Tiptap's focus waits a frame, and a click that opened the field would lose it meanwhile);
      // the caret at the end of the line, where a person continues it.
      const editable = element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')
      if (!editable) { controller.focus(); return }
      editable.focus({ preventScroll: true })
      const editor = editable.editor
      if (editor) editor.commands.setTextSelection(Math.max(1, editor.state.doc.content.size - 1))
    },
    destroy() {
      if (destroyed) return
      destroyed = true; unsubscribe(); detach(); controller.destroy(); element.remove()
    },
  }
}
