import { ref, shallowRef } from "vue";
import type { Editor } from "@tiptap/core";
import type { MarkdownCollaborationAdapter, MarkdownEditorController, MarkdownEditorState, MarkdownRichValue } from "@atlas/markdown/core";
import { errorMessage } from "../api";
import { collaborationSessionCheck, type CollaborationLease } from "../collaboration";
import { createUnsentEdits } from "./unsentEdits";

export type LiveSession = { lease: CollaborationLease; adapter: MarkdownCollaborationAdapter };
/** How long a closed editing waits, while connected, for the server to acknowledge its typing before its session goes anyway. */
const DRAIN_MS = 10_000;
/** The typing counts as saved this long after the last of it was acknowledged: the state does not blink with every key. */
const SETTLE_MS = 500;
/**
 * What an editor holds that is not saved yet: `saving`, its typing on the way to the live document; `offline`, the same without a
 * connection; `paused`, nothing, but its live document takes no typing until the connection is back; `over`, a text too long to be stored;
 * true, typed text its own save waits for.
 */
export type HeldText = boolean | "saving" | "offline" | "paused" | "over";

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
  /** A closed editing whose typing the server has not acknowledged yet: its session stays until it has (`close`). */
  const draining = ref(false);
  let drain: { instance: MarkdownEditorController<"rich">; release: () => void } | undefined;
  let controller: MarkdownEditorController<"rich"> | undefined;
  let unsubscribe: (() => void) | undefined;
  let rejoins = false;
  /** Whether the typing in the document is with the server, for the host's save state. */
  const held = ref<HeldText>(false);
  let settling: ReturnType<typeof setTimeout> | undefined;
  function hold(next: HeldText) {
    if (!next && settling) return;
    clearTimeout(settling);
    settling = undefined;
    if (!next && held.value === "saving") settling = setTimeout(() => { settling = undefined; held.value = false; }, SETTLE_MS);
    else held.value = next;
  }

  function detach() {
    unsubscribe?.();
    unsubscribe = undefined;
    controller = undefined;
    session.value = undefined;
    ready.value = false;
    hold(false);
    options.peers?.([]);
  }

  async function open() {
    // Entered again while the last editing's typing still reaches the server: the editing goes on in that same session.
    if (drain && controller === drain.instance && session.value) { endDrain(); return; }
    endDrain();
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

  /**
   * The editing ended. The provider sends one update at a time and drops what it still holds when its editor goes, so typing the server
   * has not acknowledged (a slow network, keys right before Esc) keeps the session, and the shared editor with it, until it has: at most
   * `DRAIN_MS` (without a connection as long as it takes), or until the session fails.
   */
  function close() {
    request?.abort();
    request = undefined;
    joining.value = false;
    rejoins = false;
    // An editing ended: what its document held goes with it (a later editing whose join fails starts from the host's value, not this).
    last.value = undefined;
    endDrain();
    const instance = controller;
    if (!instance || instance.state.pendingChanges === 0 || instance.state.lifecycle === "failed") { detach(); return; }
    const settled = () => {
      if (drain?.instance !== instance) return;
      endDrain();
      if (controller === instance) detach();
    };
    const stop = instance.subscribe(() => { if (instance.state.pendingChanges === 0 || instance.state.lifecycle === "failed") settled(); });
    const wait = () => setTimeout(() => { if (instance.state.connection === "online") settled(); else timer = wait(); }, DRAIN_MS);
    let timer = wait();
    drain = { instance, release: () => { stop(); clearTimeout(timer); } };
    draining.value = true;
  }
  function endDrain() {
    drain?.release();
    drain = undefined;
    draining.value = false;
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
      const away = ready.value && (state.connection === "offline" || state.connection === "reconnecting");
      hold(away ? (state.pendingChanges ? "offline" : "paused") : state.pendingChanges > 0 && "saving");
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

  return { session, failure, joining, ready, last, draining, held, open, close, observe, failed };
}
