import { Extension, getTextBetween, getTextSerializersFromSchema } from '@tiptap/core'
import type { Fragment, Node, ResolvedPos, Schema } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'

const isList = (node: Node) => node.type.isInGroup('list')

/**
 * Blocks as plain text for an e-mail, a terminal or a spreadsheet: a list with its markers and nesting, a table with a tab between cells
 * and a line per row, blank lines only between blocks. No Markdown escapes: „2 * 3_a“ stays.
 */
export function blocksText(schema: Schema, blocks: Fragment | readonly Node[], separator = '\n\n'): string {
  const textSerializers = getTextSerializersFromSchema(schema)
  const line = (node: Node) => { const doc = schema.topNodeType.create(null, node); return getTextBetween(doc, { from: 0, to: doc.content.size }, { textSerializers }) }
  const children = (node: Node | Fragment) => { const all: Node[] = []; node.forEach(child => { all.push(child) }); return all }
  const text = (node: Node): string => {
    if (textSerializers[node.type.name] || node.isTextblock || node.isLeaf) return line(node)
    if (node.type.spec.tableRole === 'table') return children(node).map(text).join('\n')
    if (node.type.spec.tableRole === 'row') return children(node).map(cell => join(children(cell), '\n').replace(/\s*\n\s*/g, ' ')).join('\t')
    if (!isList(node)) return join(children(node), '\n\n')
    return children(node).map((item, index) => {
      const marker = node.type.name === 'orderedList' ? `${(Number(node.attrs.start) || 1) + index}. ` : item.type.name === 'taskItem' ? `- [${item.attrs.checked ? 'x' : ' '}] ` : '- '
      return marker + join(children(item), '\n').replace(/\n(?=.)/g, `\n${node.type.name === 'orderedList' ? ' '.repeat(marker.length) : '  '}`)
    }).join('\n')
  }
  const join = (nodes: readonly Node[], between: string) => nodes.map(text).filter(Boolean).join(between)
  return join('forEach' in blocks && !Array.isArray(blocks) ? children(blocks as Fragment) : blocks as readonly Node[], separator)
}

/** The lists a slice opens in, numbered from their first copied item: a slice keeps the start of the whole list. */
function numbered(content: Fragment, $from: ResolvedPos, openStart: number, depth = 1): Fragment {
  const node = content.firstChild
  if (!node || depth > openStart) return content
  const attrs = node.type.name === 'orderedList' ? { ...node.attrs, start: (Number(node.attrs.start) || 1) + $from.index(depth) } : node.attrs
  return content.replaceChild(0, node.type.create(attrs, numbered(node.content, $from, openStart, depth + 1), node.marks))
}

export const PlainTextCopy = Extension.create({
  name: 'plainTextCopy',
  priority: 200, // before the core clipboard text serializer
  addProseMirrorPlugins() {
    const { schema } = this.editor
    return [new Plugin({
      key: new PluginKey('plainTextCopy'),
      props: { clipboardTextSerializer: (slice, view) => {
        let { content, openStart, openEnd } = slice
        content = numbered(content, view.state.selection.$from, openStart)
        // Part of one line carries every parent of it: only the line itself was selected.
        while (openStart > 0 && openEnd > 0 && content.childCount === 1 && (content.firstChild!.isTextblock || content.firstChild!.childCount === 1)) {
          if (content.firstChild!.isTextblock) return blocksText(schema, content)
          content = content.firstChild!.content; openStart--; openEnd--
        }
        // Copied cells are rows without their table.
        return blocksText(schema, content, content.firstChild?.type.name === 'tableRow' ? '\n' : '\n\n')
      } },
    })]
  },
})
