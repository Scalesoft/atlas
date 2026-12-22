import type { Editor } from '@tiptap/core'

// A table field (core/tableField.ts) in a component's panel is an editor of its own, but no framework stands around it: the page
// editor's Vue controls draw the same table toolbar for it (ui/EditorControls.vue).
const fields = new WeakMap<Editor, Editor[]>()
const listeners = new WeakMap<Editor, Set<() => void>>()

/** The table fields open in the panels of `owner`. */
export const tableFieldsOf = (owner: Editor): readonly Editor[] => fields.get(owner) ?? []

export function registerTableField(owner: Editor, field: Editor): () => void {
  const change = (next: Editor[]) => { fields.set(owner, next); listeners.get(owner)?.forEach(listener => listener()) }
  change([...tableFieldsOf(owner), field])
  return () => change(tableFieldsOf(owner).filter(item => item !== field))
}

export function onTableFieldsChange(owner: Editor, listener: () => void): () => void {
  const set = listeners.get(owner) ?? new Set()
  listeners.set(owner, set.add(listener))
  return () => { set.delete(listener) }
}
