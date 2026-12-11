import { ref, shallowRef } from "vue";
import type { Editor } from "@tiptap/core";
import type { MarkdownCollaborationAdapter, MarkdownEditorController, MarkdownEditorState, MarkdownRichValue } from "@atlas/markdown/core";
import { errorMessage } from "../api";
import { collaborationSessionCheck, type CollaborationLease } from "../collaboration";
import { createUnsentEdits } from "./unsentEdits";

export type LiveSession = { lease: CollaborationLease; adapter: MarkdownCollaborationAdapter };

/**
 * One live document an editor edits while it is open (F2: a board block's), with a page editor's session rules (DocumentEditor): the
 * hub ending a replaced generation (`[SUPERSEDED]`, `[FORBIDDEN]`) is joined again once when the session had been online, and what was
 * typed and never acknowledged goes into the next session (createUnsentEdits). A join that fails, or a session that ends otherwise,
 * leaves `failure`; the host edits without a session then.
 */
export function useLiveDocument(options: {
  join: (signal: AbortSignal) => Promise<LiveSession>;
  /** The shared editor's ProseMirror editor, for the unsent edits. */
  editor: () => Editor | undefined;
  /** The document is one block (a board block's): unsent edits replace it whole. */
  single?: boolean;
  /** The others in the document, while online (carets, avatars). */
  peers?: (peers: MarkdownEditorState["peers"]) => void;
}) {
  const session = shallowRef<LiveSession>();
  const failure = shallowRef<MarkdownEditorState["error"]>(null);
  const joining = ref(false);
  /** The shared editor holds the document. */
  const ready = ref(false);
  /** What the shared document held when its session ended: the host's editor goes on with it when it does not join again. */
  const last = shallowRef<MarkdownRichValue>();
  const unsent = createUnsentEdits(options.editor, { single: options.single === true });
  let request: AbortController | undefined;
  let controller: MarkdownEditorController<"rich"> | undefined;
  let unsubscribe: (() => void) | undefined;
  let rejoins = false;

  function detach() {
    unsubscribe?.();
    unsubscribe = undefined;
    controller = undefined;
    session.value = undefined;
    ready.value = false;
    options.peers?.([]);
  }

  async function open() {
    request?.abort();
    detach();
    const current = request = new AbortController();
    joining.value = true;
    failure.value = null;
    try {
      const joined = await options.join(current.signal);
      if (!current.signal.aborted) session.value = joined;
    } catch (error) {
      if (!current.signal.aborted) failure.value = { kind: "collaboration", message: errorMessage(error), recoverable: true };
    } finally {
      if (request === current) joining.value = false;
    }
  }

  function close() {
    request?.abort();
    request = undefined;
    joining.value = false;
    rejoins = false;
    // An editing ended: what its document held goes with it (a later editing whose join fails starts from the host's value, not this).
    last.value = undefined;
    detach();
  }

  function ended(error: NonNullable<MarkdownEditorState["error"]>) {
    const rejoin = rejoins;
    rejoins = false;
    const replaced = /\[(SUPERSEDED|FORBIDDEN)\]/.test(error.message);
    try { last.value = controller?.getValue(); } catch { /* the host keeps what it had */ }
    unsent.capture(replaced, controller?.state.pendingChanges ?? 0);
    detach();
    if (replaced && rejoin) void open();
    else failure.value = error;
  }

  /** The shared editor's controller, once created: its states drive the session. */
  function observe(instance: MarkdownEditorController<"rich">) {
    if (controller === instance) return;
    unsubscribe?.();
    controller = instance;
    const check = collaborationSessionCheck();
    const seen = () => {
      const state = instance.state;
      check(state.connection);
      if (state.lifecycle === "failed" && state.error) { ended(state.error); return; }
      if (state.connection === "online") rejoins = true;
      if (state.lifecycle === "ready" && state.binding === "collaborative") ready.value = true;
      options.peers?.(state.connection === "online" ? state.peers ?? [] : []);
      unsent.track(state);
    };
    unsubscribe = instance.subscribe(seen);
    seen();
  }

  /** The shared editor failed before it was ready (it never gave a controller to observe): its session ends as a failed one. */
  function failed(error: NonNullable<MarkdownEditorState["error"]>) {
    if (!controller && session.value) ended(error);
  }

  return { session, failure, joining, ready, last, open, close, observe, failed };
}
