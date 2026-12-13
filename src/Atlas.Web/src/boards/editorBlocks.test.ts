import { beforeAll, describe, expect, it, vi } from "vitest";
import { createMarkdownEditorController, loadMarkdownDialect, type MarkdownCommand } from "@atlas/markdown/core";
import {
  asBlockNode, asStoredNode, blockDocument, blockMarkdown, boardBlockExclusions, boardBlockPlugins, contactsOnBoard, defaultBlockNode, firstBlock, inertBlockHost, isKnownNode,
  boardBlockSchema, boardContextBlockHost, boardTextDocument, boardTextPlugins, mergeGrid, toBlockModules, useEditorBlockModules,
} from "./editorBlocks";
import type { BoardItem } from "./boardModel";

const command = (id: string) => ({ type: "plugin-command", id }) as unknown as MarkdownCommand;

describe("toBlockModules", () => {
  it("maps slash entries to modules in their order: icon without the registry prefix, keywords as given", () => {
    expect(toBlockModules([
      { id: "contacts.insert", label: "Kontakty", icon: "svg:users", keywords: ["kontakt"], command: command("contacts.insert") },
      { id: "callout", label: "Informační box", description: "Zvýrazněná poznámka", icon: "svg:callout", command: { type: "insert-callout" } },
    ], {})).toEqual([
      { id: "contacts.insert", label: "Kontakty", icon: "users", keywords: ["kontakt"], command: command("contacts.insert") },
      { id: "callout", label: "Informační box", description: "Zvýrazněná poznámka", icon: "callout", keywords: [], command: { type: "insert-callout" } },
    ]);
  });

  it("leaves out excluded entries, entries without an id or a command, and a repeated id", () => {
    const modules = toBlockModules([
      { id: "secret", label: "Heslo", command: command("secret") },
      { label: "Bez id", command: command("x") },
      { id: "no-command", label: "Bez příkazu" },
      { id: "chart", label: "Graf", command: command("chart") },
      { id: "chart", label: "Graf znovu", command: command("chart") },
    ], { secret: "rezervováno" });
    expect(modules.map(module => [module.id, module.label])).toEqual([["chart", "Graf"]]);
  });

  it("gives a module without an icon the editor's generic box", () => {
    expect(toBlockModules([{ id: "x", label: "X", command: command("x") }], {})[0]!.icon).toBe("box");
  });
});

describe("firstBlock", () => {
  const empty = { type: "paragraph", attrs: { textAlign: null } };
  it("returns the first node that is not an empty paragraph", () => {
    const chart = { type: "chart", attrs: { data: { version: 1 } } };
    expect(firstBlock({ type: "doc", content: [empty, chart, empty] })).toEqual(chart);
  });
  it("keeps a paragraph with content (a YouTrack issue is an inline node in one)", () => {
    const issue = { type: "paragraph", content: [{ type: "youtrackIssue", attrs: { key: "ATL-1" } }] };
    expect(firstBlock({ type: "doc", content: [issue, empty] })).toEqual(issue);
  });
  it("is null for a document of empty paragraphs or without content", () => {
    expect(firstBlock({ type: "doc", content: [empty, { type: "paragraph", content: [] }] })).toBeNull();
    expect(firstBlock({ type: "doc" })).toBeNull();
  });
});

it("blockDocument wraps one node into the rich document the renderer and the server's validation take, with the plugin metadata", () => {
  const node = { type: "mathBlock", attrs: { data: { version: 1, expression: "x" } } };
  const value = blockDocument(node);
  expect(value).toMatchObject({ format: "atlas-rich", version: 1, document: { type: "doc", content: [node] } });
  expect(value.plugins).toEqual(expect.arrayContaining([{ id: "math", version: 1 }, { id: "contacts", version: expect.any(Number) }]));
  expect(value.plugins!.map(plugin => plugin.id)).not.toContain("secrets");
});

describe("the board's block modules (the page editor's slash registry)", () => {
  const ids = () => useEditorBlockModules().map(module => module.id);

  it("offers the content plugins and the editor's own blocks a board can hold", () => {
    expect(ids()).toEqual(expect.arrayContaining([
      "contacts.insert", "charts.insert", "diagrams.insert", "math.insert", "youtrack.search", "concealed.toggle",
      "callout", "code-block", "table",
    ]));
  });

  it("leaves out text formats, inline parts and what needs a page, each with its reason", () => {
    for (const id of ["attachments.insert", "openapi.insert", "toc.insert", "contact-inline.insert", "math-inline.insert", "emoji.picker",
      "heading-1", "bullet-list", "task-list", "blockquote", "horizontal-rule", "paste-markdown"]) {
      expect(ids(), id).not.toContain(id);
      expect(boardBlockExclusions[id], id).toMatch(/\S/);
    }
  });

  it("never registers password references on a board (reserved: their protection is bound to a page)", () => {
    expect(boardBlockPlugins(inertBlockHost).map(plugin => plugin.id)).not.toContain("secrets");
    expect(boardBlockPlugins(inertBlockHost)).toBe(boardBlockPlugins(inertBlockHost));
  });

  it("knows the node the slash menu inserts with the plugin's defaults, and none for a picker", () => {
    const modules = useEditorBlockModules();
    const chart = defaultBlockNode(modules.find(module => module.id === "charts.insert")!);
    expect(chart).toMatchObject({ type: "chart", attrs: { data: { version: 1, title: "Nový graf" } } });
    expect(defaultBlockNode(modules.find(module => module.id === "callout")!)).toMatchObject({ type: "callout" });
    expect(defaultBlockNode(modules.find(module => module.id === "youtrack.search")!)).toBeNull();
    expect(document.body.children.length).toBe(0);
  });
});

describe("boardTextDocument", () => {
  // The reader's own plugin metadata, not a second editor's: the same as a block's document carries (the board editor's).
  it("reads a text's Markdown with the board editor's plugin metadata", () => {
    const value = boardTextDocument("**Plán** na pátek");
    expect(value.plugins).toEqual(blockDocument({ type: "paragraph" }).plugins);
    expect(value.plugins?.length).toBeGreaterThan(0);
    expect(JSON.stringify(value.document)).toContain("\"bold\"");
  });
});

describe("mergeGrid", () => {
  const rows = (...values: string[][]) => values.map(row => ({ type: "chartRow", content: row.map(value => ({ type: "chartCell", attrs: { value } })) }));
  it("writes the cells this person changed over a colleague's, and gives up when the rows or columns differ", () => {
    const base = rows(["a", "b"], ["x", "1"], ["y", "2"]);
    expect(mergeGrid(base, rows(["a", "b"], ["x", "10"], ["y", "2"]), rows(["a", "b"], ["x", "1"], ["y", "20"]))).toEqual(rows(["a", "b"], ["x", "10"], ["y", "20"]));
    expect(mergeGrid(base, rows(["a", "b"], ["x", "10"]), rows(["a", "b"], ["x", "1"], ["y", "20"]))).toBeNull();
  });
});

describe("asBlockNode", () => {
  it("wraps an inline node of the editor (a YouTrack issue, a mention) into a paragraph", () => {
    const issue = { type: "youtrackIssue", attrs: { id: "2-1", key: "ATL-1", title: "Oprava", url: "https://yt.example/issue/ATL-1", state: null } };
    expect(asBlockNode(issue)).toEqual({ type: "paragraph", content: [issue] });
  });
  it("keeps a block as it is, also one of a plugin it does not know", () => {
    const contact = { type: "contactCard", attrs: { data: { version: 1, contacts: [{ name: "Jana" }] } } };
    expect(asBlockNode(contact)).toBe(contact);
    const unknown = { type: "kanban", attrs: { columns: 3 } };
    expect(asBlockNode(unknown)).toBe(unknown);
  });
});

it("isKnownNode tells a node of the board's editor from one of a plugin it does not have", () => {
  expect(isKnownNode({ type: "contactCard" })).toBe(true);
  expect(isKnownNode({ type: "youtrackIssue" })).toBe(true);
  expect(isKnownNode({ type: "secretReference" })).toBe(false);
  expect(isKnownNode({ type: "kanban" })).toBe(false);
});

describe("asStoredNode", () => {
  it("stores a paragraph that only carries one inline component as that component, as the pickers store it", () => {
    const issue = { type: "youtrackIssue", attrs: { key: "ATL-1" } };
    expect(asStoredNode({ type: "paragraph", attrs: { textAlign: null }, content: [issue] })).toBe(issue);
  });
  it("keeps a paragraph of text, of several parts, and any block", () => {
    const text = { type: "paragraph", content: [{ type: "text", text: "Ahoj" }] };
    expect(asStoredNode(text)).toBe(text);
    const two = { type: "paragraph", content: [{ type: "youtrackIssue", attrs: {} }, { type: "text", text: " a" }] };
    expect(asStoredNode(two)).toBe(two);
    const callout = { type: "callout", content: [{ type: "paragraph" }] };
    expect(asStoredNode(callout)).toBe(callout);
  });
});

describe("boardContextBlockHost", () => {
  it("asks the YouTrack endpoints of the board itself, which map its space to projects as a page of the space does", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }));
    try {
      await boardContextBlockHost("board 1").youTrack.search("oprava", { signal: new AbortController().signal });
      expect(String(fetch.mock.calls[0]![0])).toContain("/api/boards/board%201/youtrack/search?q=oprava");
    } finally { fetch.mockRestore(); }
  });

  it("answers null for an issue the board cannot see, and lets any other failure through", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } }));
    try {
      expect(await boardContextBlockHost("b1").youTrack.resolve!("ATL-1", { signal: new AbortController().signal })).toBeNull();
      expect(String(fetch.mock.calls[0]![0])).toContain("/api/boards/b1/youtrack/resolve?reference=ATL-1");
    } finally { fetch.mockRestore(); }
  });
});

describe("the board as the place of its contacts (4C, D12)", () => {
  beforeAll(() => loadMarkdownDialect(), 60_000);
  const id = "0b5f3c1e-2d4a-4e8b-9f7a-1c2d3e4f5a6b", other = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
  const card = (itemId: string, objectId: string, extra: Partial<BoardItem> = {}): BoardItem =>
    ({ id: itemId, kind: "object", x: 0, y: 0, width: 340, height: 80, z: 1, targetResourceId: objectId, props: { typeId: "atlas.contact", objectId }, ...extra });
  const note = (itemId: string, text: string): BoardItem => ({ id: itemId, kind: "note", x: 0, y: 0, width: 200, height: 200, z: 1, text });
  const contactBlock = (objectId: string) => ({ type: "contactCard", attrs: { data: { version: 1, contacts: [{ name: "Jana Nováková", objectId }] } } });

  it("counts the contact cards, the contacts in blocks and the mentions in the texts' Markdown, never a deleted item or another contact", () => {
    const items: BoardItem[] = [
      card("c", id), card("gone", id, { deleted: true }), card("o", other),
      { id: "b", kind: "block", x: 0, y: 0, width: 300, height: 120, z: 1, props: { block: contactBlock(id.toUpperCase()) } },
      note("n", `Ptejte se [Jana](a-contact:?name=Jana&objectId=${id}) nebo [Jana](a-contact:?name=Jana&objectId=${id}).`),
      note("x", "Nikdo tu není."),
    ];
    expect(contactsOnBoard(items, id)).toBe(4);
    // Only a mention in a text: a card leaving the board does not make the contact unused.
    expect(contactsOnBoard([note("n", `[Jana](a-contact:?name=Jana&objectId=${id})`)], id)).toBe(1);
    expect(contactsOnBoard(items, "5d1c8a3e-0000-4000-8000-000000000000")).toBe(0);
  });

  it("counts an item whose editor is open from that editor, as a page counts its live document", () => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="vue-flow__node" data-id="n"><div class="ProseMirror"></div></div>';
    const live = { descendants: (visit: (node: { type: { name: string }; attrs: Record<string, unknown> }) => void) => visit({ type: { name: "contactInline" }, attrs: { data: { contacts: [{ objectId: id }] } } }) };
    Object.assign(root.querySelector(".ProseMirror")!, { editor: { state: { doc: live } } });
    // Stored without the mention, typed in the open editor.
    expect(contactsOnBoard([note("n", "Ptejte se")], id, root)).toBe(1);
  });

  it("writes a contact block as the Markdown a page reads back as the same contact block (D12)", () => {
    const markdown = blockMarkdown(contactBlock(id));
    expect(markdown).toMatch(/^```a-contact/);
    expect(firstBlock(boardTextDocument(markdown).document as never)).toMatchObject({ type: "contactCard", attrs: { data: { contacts: [{ name: "Jana Nováková", objectId: id }] } } });
  });
});

describe("boardBlockSchema", () => {
  it("is the schema a block's editor joins its live document with, so the server seeds it with the same one (F2)", () => {
    const controller = createMarkdownEditorController({ profile: "rich", source: { kind: "local", value: blockDocument({ type: "paragraph" }) },
      plugins: boardTextPlugins(boardContextBlockHost("board-1")) });
    try {
      expect(boardBlockSchema()).toEqual(controller.schema);
      expect(boardBlockSchema().plugins.map(plugin => plugin.id)).not.toContain("secrets");
    } finally { controller.destroy(); }
  });
});
