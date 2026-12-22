import type { LiveSession } from "../../../editor/liveDocument";

/**
 * Where an edited board text comes from and goes to: the one seam between `BoardTextEditor` and the board's data.
 *
 * A board text is one Markdown string per item (spec §3.4): `read` gives the text when editing starts and `commit` receives
 * the cleaned text once, when editing ends with a change (Esc, a click outside, Enter in an inline text, or the editor going away
 * mid-edit, so nothing typed is lost). `read` follows the item while it is edited: a colleague's text that arrived meanwhile is
 * merged into what goes out, never overwritten (BoardTextEditor, COL2-9).
 *
 * F3: a note's, a text's and a shape's text has a live document of its own (`live`), edited while the editing goes on as a page is:
 * the people typing in it see each other's carets, and the server writes its Markdown into the item's `text`, so search, readers and
 * the static rendering follow it. Its editing ends as one step of the board's history (`record`), never as a batch from this view.
 */
export interface TextBinding {
  read(): string;
  commit(markdown: string): void;
  /**
   * While editing: the text so far, after a pause in typing and at once when the page is hidden or left (a reload, a closed tab),
   * so nothing typed is lost to a reload (review cycle 3, U3-1). The editing goes on; `commit` at its end then only sends what
   * changed since. A binding without it (a contact field, whose save ends the editing) hears only `commit`.
   */
  save?(markdown: string): void;
  /** F3: joins the text's live document for an editing (none: the text is edited alone, as above). */
  live?(signal: AbortSignal): Promise<LiveSession>;
  /** F3: an editing in the live document changed the text from `before` to `after`, which the server writes: one history step, no batch. */
  record?(before: string, after: string): void;
  /** The editing was taken away while its text was over the limit: this text is not stored (the next editing goes on with it). */
  over?(text: string): void;
}
