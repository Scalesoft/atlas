import type { Editor } from '@tiptap/core'

/** A collaborator's caret as document positions, with both variants of the person's colour (or 'transparent' for none). */
export interface MarkdownOutsideCaret { id: number; name: string; light: string; dark: string; anchor: number; head: number }

/**
 * The carets for a view outside the editor's own, where the text of a node is written elsewhere (a diagram's source in Monaco in its
 * dialog): the editor's view publishes a caret only while it has the focus, so a colleague saw nobody there.
 */
export interface MarkdownOutsideCarets {
  /** This person's caret at document positions; `undefined` takes it back (only one published here: the view takes back only its own). */
  publishOutside(caret: { anchor: number; head: number } | undefined): void
  /** Collaborators' carets whose positions resolve. */
  carets(): readonly MarkdownOutsideCaret[]
  /** Calls `listener` when a collaborator's caret comes, moves or goes; returns the unsubscribe. */
  watch(listener: () => void): () => void
}

/** The outside carets of a collaborative editor (its CollaborationCarets' storage); undefined without collaboration. */
export const markdownOutsideCarets = (editor: Editor | undefined): MarkdownOutsideCarets | undefined =>
  (editor?.storage as { collaborationCaret?: MarkdownOutsideCarets } | undefined)?.collaborationCaret
