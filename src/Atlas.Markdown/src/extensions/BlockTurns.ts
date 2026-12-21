import { commands as core, createChainableState, Extension, type Command, type CommandProps } from '@tiptap/core'
import { Fragment, type Node } from '@tiptap/pm/model'
import { liftListItem } from '@tiptap/pm/schema-list'
import { AllSelection, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { blocksText } from './PlainTextCopy'

const isList = (node: Node | undefined) => !!node?.type.isInGroup('list')
const isBlank = (node: Node) => node.type.name === 'paragraph' && !node.content.size

/** The blocks a selection over more than one line spans, as children of their container (the page, a callout, a cell); null for one line, cells and a node. */
function selectedBlocks({ selection }: Transaction) {
  if (!(selection instanceof TextSelection || selection instanceof AllSelection) || selection.$from.sameParent(selection.$to) && selection instanceof TextSelection) return null
  const range = selection.$from.blockRange(selection.$to, node => !isList(node) && !/Item$/.test(node.type.name))
  if (!range || /^(?:table|row)$/.test(String(range.parent.type.spec.tableRole ?? ''))) return null
  return { from: range.start, to: range.end, depth: range.depth, nodes: range.parent.children.slice(range.startIndex, range.endIndex) }
}

/** Replaces the blocks and selects what stands in their place. */
function replace(tr: Transaction, from: number, to: number, nodes: readonly Node[]) {
  const all = tr.selection instanceof AllSelection, after = tr.doc.content.size - to
  tr.replaceWith(from, to, nodes)
  tr.setSelection(all ? new AllSelection(tr.doc) : TextSelection.between(tr.doc.resolve(from + 1), tr.doc.resolve(tr.doc.content.size - after - 1)))
}

/** Runs of blocks that `takes`, each written by `write`; the others (a table, a chart) stay between them, blank lines at the edge of a run too. */
function runs(nodes: readonly Node[], takes: (node: Node) => boolean, write: (run: Node[]) => Node): Node[] {
  const out: Node[] = []
  let run: Node[] = []
  const flush = () => {
    let end = run.length
    while (end && isBlank(run[end - 1]!)) end--
    if (end) out.push(write(run.slice(0, end)))
    out.push(...run.slice(end)); run = []
  }
  for (const node of nodes) {
    if (takes(node) && (run.length || !isBlank(node))) run.push(node)
    else { flush(); out.push(node) }
  }
  flush()
  return out
}

/** Several lines into one code block, as they would be copied; of one list only the selected items. */
const toCode = (attributes?: Record<string, unknown>): Command => ({ tr, dispatch }) => {
  const blocks = selectedBlocks(tr), { schema } = tr.doc.type, code = schema.nodes.codeBlock
  if (!blocks || !code || blocks.nodes.every(node => node.type === code || isBlank(node))) return false
  const write = (run: Node[]) => {
    // Paragraphs are lines of the code, one below the other.
    const text = run.map(node => node.type === code ? node.textContent : blocksText(schema, [node])).join('\n')
    return code.create(attributes, text ? schema.text(text) : null)
  }
  if (!dispatch) return true
  const only = blocks.nodes.length === 1 ? blocks.nodes[0]! : undefined
  if (only && isList(only) && tr.selection instanceof TextSelection) {
    const { $from, $to } = tr.selection, first = $from.index(blocks.depth + 1), end = $to.index(blocks.depth + 1) + 1
    const part = (from: number, to: number) => from >= to ? [] : [only.type.create(only.type.name === 'orderedList' ? { ...only.attrs, start: (Number(only.attrs.start) || 1) + from } : only.attrs, only.children.slice(from, to))]
    const before = part(0, first), at = blocks.from + (before[0]?.nodeSize ?? 0)
    const made = write(part(first, end))
    tr.replaceWith(blocks.from, blocks.to, [...before, made, ...part(end, only.childCount)])
    tr.setSelection(TextSelection.create(tr.doc, at + 1, at + made.nodeSize - 1))
    return true
  }
  replace(tr, blocks.from, blocks.to, runs(blocks.nodes, node => node.isTextblock || isList(node), write))
  return true
}

/** Several blocks into one kind of list: a line is an item, a list keeps its items with their nesting. */
const toList = (listName: string, itemName: string): Command => ({ tr, dispatch }) => {
  const blocks = selectedBlocks(tr), { nodes } = tr.doc.type.schema, list = nodes[listName], item = nodes[itemName]
  if (!blocks || !list || !item) return false
  const takes = (node: Node) => isList(node) || (node.isTextblock && !node.type.spec.code)
  const turned = blocks.nodes.filter(node => takes(node) && !isBlank(node))
  // One line in one item, or a part of one list: the list's own toggle.
  if (blocks.nodes.length < 2 || !turned.length) return false
  if (!dispatch) return true
  if (turned.every(node => node.type === list)) {
    // Toggled off: every item is a line of its own.
    const lines = (node: Node): Node[] => isList(node) || /Item$/.test(node.type.name) ? node.children.flatMap(lines) : [node]
    replace(tr, blocks.from, blocks.to, blocks.nodes.flatMap(lines))
    return true
  }
  const items = (node: Node): Node[] => isList(node) ? node.children.map(entry => item.create(null, entry.children.map(child => isList(child) ? list.create(child.type === list ? child.attrs : null, items(child)) : child)))
    : isBlank(node) ? [] : [item.create(null, node.type.name === 'paragraph' ? node : nodes.paragraph!.create(null, node.content))]
  replace(tr, blocks.from, blocks.to, runs(blocks.nodes, takes, run => list.create(null, Fragment.from(run.flatMap(items)))))
  return true
}

/** Several blocks into headings or text: the lines of the page itself, not a table's cells or a list's items. */
const toLines = (name: string, attributes?: Record<string, unknown>): Command => ({ tr, dispatch }) => {
  const blocks = selectedBlocks(tr), type = tr.doc.type.schema.nodes[name]
  if (!blocks || !type || blocks.nodes.length < 2) return false
  const lines = blocks.nodes.filter(node => node.isTextblock && !isBlank(node))
  if (!lines.length || lines.length === blocks.nodes.length) return false
  if (dispatch) {
    let at = blocks.from
    for (const node of blocks.nodes) { if (lines.includes(node)) tr.setBlockType(at, at + node.nodeSize, type, attributes); at += node.nodeSize }
  }
  return true
}

/** The line with the caret out of every list around it; false outside a list. */
const outOfList: Command = ({ state, tr, dispatch }) => {
  let lifted = false
  for (let guard = 0; guard < 50; guard++) {
    const { $from } = tr.selection
    if ($from.depth < 2 || !isList($from.node(-2) as Node | undefined)) break
    if (!liftListItem($from.node(-1).type)(createChainableState({ state, transaction: tr }), dispatch ? () => {} : undefined)) return false
    lifted = true
    if (!dispatch) break
  }
  return lifted
}

/** The command itself, and where a list item refuses the block (a quote, a heading above a nested list) once more with the line out of its list. */
const orOutOfList = (command: () => Command): Command => (props: CommandProps) =>
  command()(props) || (props.state.selection.$from.sameParent(props.state.selection.$to) && props.chain().command(outOfList).command(inner => command()(inner)).run())

/** The block commands over what a selection really holds: a nested list, a table among the lines, a line in a list. */
export const BlockTurns = Extension.create({
  name: 'blockTurns',
  // After the nodes whose commands it takes over.
  priority: 1,
  addCommands() {
    const either = (own: Command, other: () => Command): Command => props => own(props) || other()(props)
    const setHeading = (attributes: { level: number }) => either(toLines('heading', attributes), () => orOutOfList(() => core.setNode('heading', attributes)))
    return {
      setHeading,
      toggleHeading: (attributes: { level: number }): Command => props => props.editor.isActive('heading', attributes)
        ? core.toggleNode('heading', 'paragraph', attributes)(props) : setHeading(attributes)(props),
      setParagraph: () => either(toLines('paragraph'), () => orOutOfList(() => core.setNode('paragraph'))),
      toggleCodeBlock: (attributes?: Record<string, unknown>) => either(toCode(attributes), () => orOutOfList(() => core.toggleNode('codeBlock', 'paragraph', attributes))),
      toggleBlockquote: () => orOutOfList(() => core.toggleWrap('blockquote')),
      toggleList: (list: string | { name: string }, item: string | { name: string }, keepMarks?: boolean, attributes?: Record<string, unknown>) => {
        const name = (type: string | { name: string }) => typeof type === 'string' ? type : type.name
        return either(toList(name(list), name(item)), () => core.toggleList(name(list), name(item), keepMarks, attributes))
      },
    }
  },
})
