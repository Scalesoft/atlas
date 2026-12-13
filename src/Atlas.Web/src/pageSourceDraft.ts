import type { Component, ComputedRef, Ref } from "vue";
import type { MarkdownPlugin, MarkdownRichValue } from "@atlas/markdown/core";
import { createMarkdownEditorController } from "@atlas/markdown/core";
import {
  MarkdownSourcePanel as EditorSourcePanel,
  useMarkdownSourceDraft,
} from "@atlas/markdown/vue";
import type { PageSourceSaveResult } from "./pageSource";
import type { PageSourceBackupStore } from "./editor/pageSourceBackup";

/** The source panel's `toolbar` slot: DocumentEditor puts the status and the actions into the row of its switch. */
export type { MarkdownSourceToolbar } from "@atlas/markdown/vue";

/** The part of the editor's `MarkdownSourceDraft` Atlas drives. */
export interface PageSourceDraft {
  readonly dirty: ComputedRef<boolean>;
  readonly busy: Readonly<Ref<boolean>>;
  apply(): Promise<boolean>;
  discard(): void;
  close(): void;
}

export interface PageSourceDraftOptions {
  value: () => MarkdownRichValue;
  plugins?: () => readonly MarkdownPlugin[];
  readonly?: () => boolean;
  /** `base`: the page the source text was made from (useMarkdownSourceDraft `MarkdownSourceSaveContext`). */
  save(value: MarkdownRichValue, text: string, context: { readonly signal: AbortSignal; readonly base: MarkdownRichValue }): Promise<PageSourceSaveResult>;
  /** Keeps an unsaved draft through a crash or a closed tab (`pageSourceBackup`). */
  backup?: PageSourceBackupStore;
  /** The pages `[[Název]]` links to (the `pages` plugin's source). */
  pages?: { search(query: string, context: { signal: AbortSignal }): Promise<readonly { readonly id: string; readonly title: string; readonly url: string }[]> };
}

// Through `unknown`: in source mode the editor's own declarations carry a second copy of Vue's ref and component
// types, which Atlas's copy does not accept. The runtime objects are the same.
/** The editor's source panel; it is async, so its chunk (and through it Monaco) loads only when the „Zdroj“ tab renders. */
export const MarkdownSourcePanel = EditorSourcePanel as unknown as Component;

/** The draft for the „Zdroj“ tab. Call during setup; the draft logic loads on the first `open()`. */
export function usePageSourceDraft(options: PageSourceDraftOptions): PageSourceDraft {
  return (useMarkdownSourceDraft as unknown as (options: PageSourceDraftOptions) => PageSourceDraft)(options);
}

/** Whether two pages hold the same document, whatever order their keys came in (a server round trip reorders them). */
export function sameDocument(left: { document: unknown }, right: { document: unknown }): boolean {
  const canonical = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item);
  return canonical(left.document) === canonical(right.document);
}

/**
 * The Markdown projection stored with the revision, computed the same way as a normal save: a detached,
 * non-editable controller over the applied value. Its plugins must be fresh instances (plugins bind to
 * the editor that creates them), never the live document's.
 */
export function markdownProjection(value: MarkdownRichValue, plugins: readonly MarkdownPlugin[]): string {
  const controller = createMarkdownEditorController({ profile: "rich", source: { kind: "local", value }, plugins, editable: false });
  try {
    const detach = controller.attachView(document.createElement("div"), { ariaLabel: "Projekce zdroje stránky" });
    try { return controller.getProjection().markdown; } finally { detach(); }
  } finally { controller.destroy(); }
}
