import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount, type VueWrapper } from "@vue/test-utils";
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

function edit(liveBlock: ReturnType<typeof vi.fn>) {
  wrapper = shallowMount(BoardBlock, { props: { block: code("const a = 1"), editing: true, itemId: "item-1", host: { ...inertBlockHost, liveBlock } } });
  return wrapper;
}

describe("BoardBlock in its live document", () => {
  it("stands in read-only while it joins, edits in the shared editor, and ends with the shared block as the board's one batch", async () => {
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

    expect(wrapper!.emitted("commit")).toEqual([[code("const a = 2")]]);
    expect(wrapper!.emitted("save")).toBeUndefined();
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
