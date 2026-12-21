import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount, type VueWrapper } from "@vue/test-utils";
import type { MarkdownCollaborationAdapter, MarkdownPlugin } from "@atlas/markdown/core";
import type { LiveSession } from "../../../editor/liveDocument";
import BoardTextEditor from "./BoardTextEditor.vue";
import type { TextBinding } from "./textBinding";

// F3: a note's text edited in its live document (`binding.live`), the shared editor faked as the live block's tests fake it.
let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });

const session = (generation: string): LiveSession => ({ lease: { documentId: `board-item:i:${generation}`, generation, currentVersion: 0 }, adapter: {} as MarkdownCollaborationAdapter });
const paragraph = (text: string) => ({ format: "atlas-rich", version: 1, plugins: [], document: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });

/** A shared editor's controller holding `markdown`, whose state the test moves. */
function sharedEditor(markdown: string) {
  const listeners = new Set<() => void>();
  const controller = {
    state: { lifecycle: "ready", binding: "collaborative", editable: true, connection: "online", peers: [], pendingChanges: 0, error: null } as Record<string, unknown>,
    query: () => ({ enabled: false }), dispatch: () => false, focus: () => {},
    getValue: () => paragraph(markdown),
    getProjection: () => ({ markdown }),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return { controller, move: (state: Record<string, unknown>) => { controller.state = { ...controller.state, ...state }; listeners.forEach(listener => listener()); } };
}

function edit(live: TextBinding["live"], text = "Ahoj") {
  const binding = { read: vi.fn(() => text), commit: vi.fn(), save: vi.fn(), live, record: vi.fn() } satisfies TextBinding;
  wrapper = shallowMount(BoardTextEditor, { props: { binding, active: true } });
  return binding;
}
const editor = () => wrapper!.getComponent({ name: "MarkdownEditor" });
const sharedEditorOf = () => wrapper!.findAllComponents({ name: "MarkdownEditor" }).find(found => found.props("collaboration"))!;

describe("BoardTextEditor in its live document", () => {
  it("stands in read-only while it joins, edits in the shared editor, and ends as one history step from the text it opened, sending no batch", async () => {
    let joined!: (value: LiveSession) => void;
    const live = vi.fn(() => new Promise<LiveSession>(resolve => { joined = resolve; }));
    const binding = edit(live);
    await flushPromises();
    expect(live).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(editor().props("readonly")).toBe(true);

    const joinedSession = session("g1");
    joined(joinedSession);
    await flushPromises();
    const shared = wrapper!.findAllComponents({ name: "MarkdownEditor" }).find(found => found.props("collaboration"))!;
    expect(shared.props("collaboration")).toBe(joinedSession.adapter);
    shared.vm.$emit("created", sharedEditor("Ahoj světe").controller);
    shared.vm.$emit("change", paragraph("Ahoj světe"), { origin: "local" });
    await flushPromises();
    await wrapper!.trigger("keydown", { key: "Escape" });

    // The server writes the text into the board from the document; a batch of this view could put back what a colleague typed meanwhile.
    expect(binding.record).toHaveBeenCalledWith("Ahoj", "Ahoj světe");
    expect(binding.commit).not.toHaveBeenCalled();
    expect(binding.save).not.toHaveBeenCalled();
    expect(wrapper!.emitted("commit")).toEqual([["Ahoj světe"]]);

    // At rest it shows what the editing ended with until the board's own text changes (the server's propagation).
    await wrapper!.setProps({ active: false });
    expect(JSON.stringify(editor().props("modelValue"))).toContain("Ahoj světe");
  });

  it("ends without a change when it closes before the shared editor holds the document (nothing could be typed in it)", async () => {
    const binding = edit(vi.fn(() => new Promise<LiveSession>(() => {})));
    await flushPromises();

    await wrapper!.trigger("keydown", { key: "Escape" });

    expect(wrapper!.emitted("cancel")).toHaveLength(1);
    expect(binding.record).not.toHaveBeenCalled();
    expect(binding.commit).not.toHaveBeenCalled();
  });

  it("goes on alone with what the shared document held when its session ends for good, and saves it as an edit of the board's text", async () => {
    const binding = edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    const { controller, move } = sharedEditor("Ahoj 3");
    editor().vm.$emit("created", controller);
    await flushPromises();

    move({ lifecycle: "failed", connection: "failed", error: { kind: "collaboration", message: "[DOCUMENT_FULL] Document size limit exceeded.", recoverable: false } });
    await flushPromises();

    const alone = editor();
    expect(alone.props("collaboration")).toBeUndefined();
    expect(alone.props("readonly")).toBe(false);
    expect(JSON.stringify(alone.props("modelValue"))).toContain("Ahoj 3");
    await wrapper!.trigger("keydown", { key: "Escape" });
    expect(binding.commit).toHaveBeenCalledWith("Ahoj 3");
    expect(binding.record).not.toHaveBeenCalled();
  });

  it("goes on from what its last editing ended with when entered again before the board's text followed", async () => {
    const binding = edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    sharedEditorOf().vm.$emit("created", sharedEditor("Ahoj světe").controller);
    sharedEditorOf().vm.$emit("change", paragraph("Ahoj světe"), { origin: "local" });
    await wrapper!.trigger("keydown", { key: "Escape" });
    await wrapper!.setProps({ active: false });

    await wrapper!.setProps({ active: true }); // the board still reads „Ahoj“
    await flushPromises();
    // The editor at rest stands in until the shared one holds the document: with the ended text, not the board's older one.
    const standIn = wrapper!.findAllComponents({ name: "MarkdownEditor" }).find(found => !found.props("collaboration"))!;
    expect(JSON.stringify(standIn.props("modelValue"))).toContain("Ahoj světe");
    sharedEditorOf().vm.$emit("created", sharedEditor("Ahoj světe 2").controller);
    sharedEditorOf().vm.$emit("change", paragraph("Ahoj světe 2"), { origin: "local" });
    await wrapper!.trigger("keydown", { key: "Escape" });

    expect(binding.record).toHaveBeenLastCalledWith("Ahoj světe", "Ahoj světe 2");
  });

  it("edits alone when the shared editor fails before it holds the document", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();

    sharedEditorOf().vm.$emit("failed", { kind: "collaboration", message: "[FORBIDDEN] Document replaced.", recoverable: false });
    await flushPromises();

    expect(editor().props("collaboration")).toBeUndefined();
    expect(editor().props("readonly")).toBe(false);
  });

  it("ends a live one-line label as one flattened line, and Esc on an emptied one brings its text back into the shared document", async () => {
    const binding = { read: vi.fn(() => "Fáze 1"), commit: vi.fn(), save: vi.fn(), live: vi.fn().mockResolvedValue(session("g1")), record: vi.fn() } satisfies TextBinding;
    wrapper = shallowMount(BoardTextEditor, { props: { binding, active: true, inline: true } });
    await flushPromises();
    const lines = sharedEditor("# Fáze 2\n\n- hotovo");
    sharedEditorOf().vm.$emit("created", lines.controller);
    sharedEditorOf().vm.$emit("change", paragraph("Fáze 2"), { origin: "local" });
    await wrapper!.trigger("keydown", { key: "Enter" });
    expect(binding.record).toHaveBeenCalledWith("Fáze 1", "Fáze 2 hotovo");

    await wrapper!.setProps({ active: false });
    await wrapper!.setProps({ active: true });
    await flushPromises();
    // The shared editor's ProseMirror editor, as the component's caret plugin receives it.
    const chain: Record<string, unknown> = {};
    Object.assign(chain, { command: () => chain, focus: () => chain, setTextSelection: () => chain, run: () => true });
    const shared = { commands: { setContent: vi.fn() }, chain: () => chain, isDestroyed: false, schema: { marks: {} },
      state: { doc: { content: { size: 1 } }, selection: { empty: true, $from: { marks: () => [] } } }, view: { hasFocus: () => true, posAtCoords: () => null } };
    const caret = (sharedEditorOf().props("plugins") as MarkdownPlugin[]).find(plugin => plugin.id === "atlas-board-text-caret")!;
    (caret.create as (context: unknown) => { onAttach(context: unknown): void })({}).onAttach({ editor: shared });
    sharedEditorOf().vm.$emit("created", sharedEditor("").controller);
    sharedEditorOf().vm.$emit("change", paragraph(""), { origin: "local" });
    await wrapper!.trigger("keydown", { key: "Escape" });

    expect(JSON.stringify(shared.commands.setContent.mock.calls[0]?.[0])).toContain("Fáze 2 hotovo");
    expect(binding.record).toHaveBeenCalledTimes(1);
    expect(binding.commit).not.toHaveBeenCalled();
  });

  it("keeps the shared editor after the editing ends until the server has the typing, which its going would drop", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    const { controller, move } = sharedEditor("Ahoj světe");
    sharedEditorOf().vm.$emit("created", controller);
    sharedEditorOf().vm.$emit("change", paragraph("Ahoj světe"), { origin: "local" });
    move({ pendingChanges: 2 });

    await wrapper!.trigger("keydown", { key: "Escape" });
    await wrapper!.setProps({ active: false }); // the board ends the editing (BoardText)
    await flushPromises();
    expect(sharedEditorOf()).toBeDefined();
    expect(sharedEditorOf().props("readonly")).toBe(true);

    move({ pendingChanges: 0 });
    await flushPromises();
    expect(wrapper!.findAllComponents({ name: "MarkdownEditor" }).some(found => found.props("collaboration"))).toBe(false);
    expect(JSON.stringify(editor().props("modelValue"))).toContain("Ahoj světe");
  });

  // BOARD-2, BOARD-18: the board says what the shared document says of the typing.
  it("says while its typing is on the way, waits offline, or cannot go on, and rests a moment after it arrived", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    vi.useFakeTimers();
    try {
      const { controller, move } = sharedEditor("Ahoj světe");
      sharedEditorOf().vm.$emit("created", controller);
      const said = async (state: Record<string, unknown>) => { move(state); await vi.advanceTimersByTimeAsync(0); return wrapper!.emitted("unsaved")?.at(-1)?.[0]; };
      expect(await said({ pendingChanges: 1 })).toBe("saving");
      expect(await said({ pendingChanges: 0 })).toBe("saving");
      await vi.advanceTimersByTimeAsync(1000);
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual([false]);
      expect(await said({ pendingChanges: 1, connection: "reconnecting", editable: false })).toBe("offline");
      expect(await said({ pendingChanges: 0, connection: "offline" })).toBe("paused");
      expect(await said({ connection: "online", editable: true })).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  // The ten seconds a closed editing waits are for a slow server; without a connection its typing would be dropped by them.
  it("keeps a closed editing's typing until the connection is back, however long that takes", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    const { controller, move } = sharedEditor("Ahoj světe");
    sharedEditorOf().vm.$emit("created", controller);
    sharedEditorOf().vm.$emit("change", paragraph("Ahoj světe"), { origin: "local" });
    move({ pendingChanges: 1, connection: "offline", editable: false });
    vi.useFakeTimers();
    try {
      await wrapper!.trigger("keydown", { key: "Escape" });
      await wrapper!.setProps({ active: false });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sharedEditorOf()).toBeDefined();
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual(["offline"]);
      move({ pendingChanges: 0, connection: "online" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(sharedEditorOf()).toBeUndefined();
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual([false]);
    } finally { vi.useRealTimers(); }
  });

  // BOARD-3: the server ends the document of a deleted item; the session joins again just as the board takes the editing away.
  it("hands over what its document held when it is taken away while its ended session joins again", async () => {
    const binding = edit(vi.fn().mockResolvedValueOnce(session("g1")).mockReturnValue(new Promise(() => {})));
    await flushPromises();
    const { controller, move } = sharedEditor("Ahoj světe");
    sharedEditorOf().vm.$emit("created", controller);
    sharedEditorOf().vm.$emit("change", paragraph("Ahoj světe"), { origin: "local" });
    move({ lifecycle: "failed", connection: "failed", error: { kind: "collaboration", message: "[FORBIDDEN] Document gone.", recoverable: false } });
    await flushPromises();
    await wrapper!.setProps({ active: false });
    expect(binding.record).toHaveBeenCalledExactlyOnceWith("Ahoj", "Ahoj světe");
  });

  // BOARD-5: the server cannot write a text over the limit into the board; the person must know without scrolling to the text's end.
  it("says that a live text is over the limit, also one opened again, and hands it over when it is taken away", async () => {
    const long = "x".repeat(4100);
    const over = vi.fn();
    const binding = { ...edit(vi.fn().mockResolvedValue(session("g1"))), over };
    await wrapper!.setProps({ binding });
    await flushPromises();
    vi.useFakeTimers();
    try {
      sharedEditorOf().vm.$emit("created", sharedEditor(long).controller);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper!.find("[data-board-text-limit]").text()).toContain("100 znaků");
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual(["over"]);
      sharedEditorOf().vm.$emit("change", paragraph(long), { origin: "local" });
      await vi.advanceTimersByTimeAsync(300);
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual(["over"]);
      await wrapper!.setProps({ active: false });
      expect(over).toHaveBeenCalledExactlyOnceWith(long);
      expect(binding.record).not.toHaveBeenCalled();
      expect(wrapper!.emitted("unsaved")!.at(-1)).toEqual([false]);
    } finally { vi.useRealTimers(); }
  });

  it("edits as before, never joining, when the binding offers no live document", async () => {
    const binding = edit(undefined);
    await flushPromises();
    expect(editor().props("collaboration")).toBeUndefined();
    expect(editor().props("readonly")).toBe(false);
    expect(binding.record).not.toHaveBeenCalled();
  });
});
