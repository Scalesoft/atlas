import type { MarkdownPlugin } from '../core'
import { createAttachmentsPlugin } from '../plugins/attachments'
import { createChartsPlugin } from '../plugins/charts'
import { createConcealedContentPlugin } from '../plugins/concealed'
import { createContactsPlugin } from '../plugins/contacts'
import { createDiagramsPlugin } from '../plugins/diagrams'
import { createEditorToolsPlugin } from '../plugins/editor-tools'
import { createEmojiPlugin } from '../plugins/emoji'
import { createHeadingAnchorsPlugin } from '../plugins/heading-anchors'
import { createMathPlugin } from '../plugins/math'
import { createOpenApiPlugin } from '../plugins/openapi'
import { createPagesPlugin } from '../plugins/pages'
import { createSecretsPlugin } from '../plugins/secrets'
import { createTocPlugin } from '../plugins/toc'
import { createYouTrackPlugin } from '../plugins/youtrack'

/** Every built-in plugin, as a host installs all of them (Atlas does). */
export function builtinPlugins(): MarkdownPlugin[] {
  return [
    createAttachmentsPlugin(), createChartsPlugin(), createConcealedContentPlugin(), createContactsPlugin(), createDiagramsPlugin(),
    createEditorToolsPlugin(), createEmojiPlugin(), createHeadingAnchorsPlugin(), createMathPlugin(), createOpenApiPlugin(), createPagesPlugin(),
    createSecretsPlugin({ services: {
      discover: async () => 'hidden', requestAccess: async () => {}, reveal: async () => { throw new Error('unused') },
      copy: async () => {}, subscribeRevocation: () => () => {},
    } }),
    createTocPlugin(), createYouTrackPlugin({ client: { search: async () => [] } }),
  ]
}
