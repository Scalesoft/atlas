import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount, type VueWrapper } from "@vue/test-utils";
import { toast } from "vue-sonner";
import type { MarkdownCollaborationAdapter } from "@atlas/markdown/core";
import type { BoardBlockNode } from "../../../boards/boardApi";
import { inertBlockHost } from "../../../boards/editorBlocks";
import BoardBlock from "./BoardBlock.vue";

// F2: a board block edited in its live document (`host.liveBlock`), the shared editor faked as the page's tests fake it.
let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });

const code = (text: string): BoardBlockNode => ({ type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text }] });
const session = (generation: string) => ({ lease: { documentId: `board-item:i:${generation}`, generation, currentVersion: 0 }, adapter: {} as MarkdownCollaborationAdapter });

/** A shared editor's controller holding `block`, whose state the test moves. */
function sharedEditor(block: BoardBlockNode) {
  const listeners = new Set<() => void>();
  const controller = {
    state: { lifecycle: "ready", binding: "collaborative", editable: true, connection: "online", peers: [], pendingChanges: 0, error: null } as Record<string, unknown>,
    query: () => ({ enabled: false }), dispatch: () => false, focus: () => {},
    getValue: () => ({ format: "atlas-rich", version: 1, plugins: [], document: { type: "doc", content: [block] } }),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return { controller, move: (state: Record<string, unknown>) => { controller.state = { ...controller.state, ...state }; listeners.forEach(listener => listener()); } };
}

function edit(liveBlock: (itemId: string, signal: AbortSignal) => Promise<ReturnType<typeof session>>) {
  wrapper = shallowMount(BoardBlock, { props: { block: code("const a = 1"), editing: true, itemId: "item-1", host: { ...inertBlockHost, liveBlock } } });
  return wrapper;
}

describe("BoardBlock in its live document", () => {
  it("stands in read-only while it joins, edits in the shared editor, and ends as one history step from the opened block, sending no batch", async () => {
    let joined!: (value: ReturnType<typeof session>) => void;
    const liveBlock = vi.fn(() => new Promise<ReturnType<typeof session>>(resolve => { joined = resolve; }));
    edit(liveBlock);
    await flushPromises();
    expect(liveBlock).toHaveBeenCalledWith("item-1", expect.any(AbortSignal));
    expect(wrapper!.getComponent({ name: "MarkdownEditor" }).props("readonly")).toBe(true);

    const joinedSession = session("g1");
    joined(joinedSession);
    await flushPromises();
    const shared = wrapper!.getComponent({ name: "MarkdownEditor" });
    expect(shared.props("collaboration")).toBe(joinedSession.adapter);
    shared.vm.$emit("created", sharedEditor(code("const a = 2")).controller);
    await flushPromises();
    await wrapper!.trigger("keydown", { key: "Escape" });

    // The server holds the block already (its document); a batch of this view could put back what a colleague typed meanwhile.
    expect(wrapper!.emitted("record")).toEqual([[code("const a = 1"), code("const a = 2")]]);
    expect(wrapper!.emitted("commit")).toBeUndefined();
    expect(wrapper!.emitted("save")).toBeUndefined();

    // At rest it shows what the editing ended with until the board's own block changes (the server's propagation).
    await wrapper!.setProps({ editing: false });
    const shown = () => JSON.stringify(wrapper!.getComponent({ name: "MarkdownEditor" }).props("modelValue"));
    expect(shown()).toContain("const a = 2");
    await wrapper!.setProps({ block: code("const a = 1") }); // the same block again (a redraw of the board)
    expect(shown()).toContain("const a = 2");
    await wrapper!.setProps({ block: code("const a = 2 // merged") });
    expect(shown()).toContain("const a = 2 // merged");
  });

  it("says which value of a chart its editing ended without writing", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", sharedEditor(code("const a = 2")).controller);
    await flushPromises();
    const cell = document.body.appendChild(document.createElement("div")); // in the chart's panel, outside the item
    cell.dataset.mdDraft = ""; cell.textContent = "12abc";
    const warned = vi.spyOn(toast, "warning");
    await wrapper!.trigger("keydown", { key: "Escape" });
    cell.remove();
    expect(warned).toHaveBeenCalledWith("Nezapsaná hodnota: 12abc");
  });

  it("keeps the shared editor after the editing ends until the server has the typing, which its going would drop", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    const { controller, move } = sharedEditor(code("const a = 2"));
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", controller);
    await flushPromises();
    move({ pendingChanges: 1 });

    await wrapper!.trigger("keydown", { key: "Escape" });
    await wrapper!.setProps({ editing: false });
    expect(wrapper!.getComponent({ name: "MarkdownEditor" }).props("collaboration")).toBeDefined();

    move({ pendingChanges: 0 });
    await flushPromises();
    // The block's own editor at rest takes its turn (blockMounting.ts: a frame).
    await vi.waitFor(() => expect(wrapper!.getComponent({ name: "MarkdownEditor" }).props("collaboration")).toBeUndefined());
  });

  it("ends without a change when it closes before the shared editor holds the document (nothing could be typed in it)", async () => {
    let joined!: (value: ReturnType<typeof session>) => void;
    edit(vi.fn(() => new Promise<ReturnType<typeof session>>(resolve => { joined = resolve; })));
    await flushPromises();
    // The stand-in's editor, built as the block was opened.
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", sharedEditor(code("const a = 1")).controller);
    joined(session("g1"));
    await flushPromises();
    expect(wrapper!.getComponent({ name: "MarkdownEditor" }).props("collaboration")).toBeDefined();
    // A colleague's typing reaches the board meanwhile (the server's propagation).
    await wrapper!.setProps({ block: code("const a = 5") });

    await wrapper!.trigger("keydown", { key: "Escape" });

    expect(wrapper!.emitted("cancel")).toHaveLength(1);
    expect(wrapper!.emitted("commit") ?? wrapper!.emitted("record")).toBeUndefined();
  });

  // BOARD-3: the board ends the editing of a component a colleague deleted; its document may already be gone too.
  it.each([["its document still open", false], ["its ended document joining again", true]])("hands over what was written when it is taken away with %s", async (_name, ended) => {
    edit(vi.fn().mockResolvedValueOnce(session("g1")).mockReturnValue(new Promise(() => {})));
    await flushPromises();
    const { controller, move } = sharedEditor(code("const a = 2"));
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", controller);
    await flushPromises();
    if (ended) move({ lifecycle: "failed", connection: "failed", error: { kind: "collaboration", message: "[FORBIDDEN] Document gone.", recoverable: false } });
    await flushPromises();
    await wrapper!.setProps({ editing: false });
    expect(wrapper!.emitted("record")).toEqual([[code("const a = 1"), code("const a = 2")]]);
  });

  it("goes on alone with what the shared document held when its session ends for good", async () => {
    edit(vi.fn().mockResolvedValue(session("g1")));
    await flushPromises();
    const { controller, move } = sharedEditor(code("const a = 3"));
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", controller);
    await flushPromises();

    move({ lifecycle: "failed", connection: "failed", error: { kind: "collaboration", message: "[DOCUMENT_FULL] Document size limit exceeded.", recoverable: false } });
    await flushPromises();

    const alone = wrapper!.getComponent({ name: "MarkdownEditor" });
    expect(alone.props("collaboration")).toBeUndefined();
    expect(alone.props("modelValue")).toEqual(controller.getValue());
  });

  it("joins again once when a colleague's write ended the document it had been online in, and edits alone when a join fails", async () => {
    const liveBlock = vi.fn().mockResolvedValueOnce(session("g1")).mockRejectedValueOnce(new Error("offline"));
    edit(liveBlock);
    await flushPromises();
    const { controller, move } = sharedEditor(code("const a = 1"));
    wrapper!.getComponent({ name: "MarkdownEditor" }).vm.$emit("created", controller);
    await flushPromises();

    move({ lifecycle: "failed", connection: "failed", error: { kind: "collaboration", message: "[SUPERSEDED] Document replaced.", recoverable: false } });
    await flushPromises();

    expect(liveBlock).toHaveBeenCalledTimes(2);
    const alone = wrapper!.getComponent({ name: "MarkdownEditor" });
    expect(alone.props("collaboration")).toBeUndefined();
    expect(alone.props("readonly")).toBe(false);
  });
});
