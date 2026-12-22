import { dispatchCommand, queryCommand } from '../../core/commands'
import type { MarkdownCommand } from '../../core/types'
import { tableStrings } from '../../ui/strings/table'
import type { MarkdownIntentionProvider } from './intentions'

/** In a table, its row and column (the table toolbar's commands), after what the cell's own content offers. */
export const tableCell: MarkdownIntentionProvider = ({ editor }) => {
  if (!editor.isActive('table')) return []
  const rows: [string, string, MarkdownCommand, boolean?][] = [
    ['row-add-before', tableStrings.insertRowAboveLabel, { type: 'add-row', side: 'before' }],
    ['row-add-after', tableStrings.insertRowBelowLabel, { type: 'add-row', side: 'after' }],
    ['column-add-before', tableStrings.insertColumnLeftLabel, { type: 'add-column', side: 'before' }],
    ['column-add-after', tableStrings.insertColumnRightLabel, { type: 'add-column', side: 'after' }],
    ['row-delete', tableStrings.deleteRowLabel, { type: 'delete-row' }, true],
    ['column-delete', tableStrings.deleteColumnLabel, { type: 'delete-column' }, true],
  ]
  // The commands are the same in both profiles.
  return rows.filter(([, , command]) => queryCommand(editor, 'rich', command).enabled).map(([icon, label, command, destructive], index) =>
    ({ id: `table.${icon}`, label, icon: `svg:${icon}`, group: 'table', priority: 50 + index, destructive, run: () => { dispatchCommand(editor, 'rich', command); editor.view.focus() } }))
}
