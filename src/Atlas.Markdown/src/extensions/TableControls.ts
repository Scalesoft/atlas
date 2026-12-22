import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { createTableControlsView } from '../features/table/overlayView'

export interface TableControlsOptions {
  richTableFeatures: boolean
}

/** Optional view adapter; document operations live in the table feature. */
export const TableControls = Extension.create<TableControlsOptions>({
  name: 'tableControls',
  addOptions: () => ({ richTableFeatures: false }),
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('tableControls'),
      view: view => createTableControlsView(this.editor, view, this.options.richTableFeatures),
    })]
  },
})
