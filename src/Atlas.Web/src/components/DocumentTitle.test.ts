import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { Editor } from "@tiptap/core";
// The chained commands of the editor's starter kit (bold) in the types.
import type {} from "@tiptap/starter-kit";
import DocumentTitle from "./DocumentTitle.vue";

// The reader of Markdown and the field load lazily; cold, their first import outlasts a waitFor.
beforeAll(() => Promise.all([import("../boards/editorBlocks"), import("./boards/text/boardMarkdownText"), import("./InlineMarkdownField.vue")]), 60_000);

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.replaceChildren(); });

async function title(modelValue = "Příručka pro české uživatele", attrs: Record<string, unknown> = {}) {
  wrapper = mount(DocumentTitle, {
    props: { modelValue, "onUpdate:modelValue": (value: string) => wrapper!.setProps({ modelValue: value }) },
    attrs,
    attachTo: document.body,
  });
  await vi.waitFor(() => expect(document.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror")?.editor).toBeDefined());
  await flushPromises();
  const field = document.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror")!;
  return { view: wrapper, field, editor: field.editor! };
}
const keyCodes: Record<string, number> = { Enter: 13, ArrowDown: 40 };
const press = (field: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, keyCode: keyCodes[key], bubbles: true, cancelable: true, ...init });
  field.dispatchEvent(event);
  return event;
};
const emitted = () => wrapper!.emitted<[string]>("update:modelValue")?.map(([value]) => value) ?? [];

describe("document title", () => {
  it("is one line: its field has no block grip and no block menu", async () => {
    await title();
    expect(document.querySelector("[data-testid=block-drag-btn]")).toBeNull();
  });

  it("renders the optional icon without changing the heading text", () => {
    wrapper = mount(DocumentTitle, { props: { modelValue: "Dokumentace", readonly: true, decoration: { revisionId: "r1", icon: "book-open", color: "blue" } } });
    expect(wrapper.get("h1").text()).toBe("Dokumentace");
    expect(wrapper.get("h1 .page-decoration-icon").attributes("data-color")).toBe("blue");
  });

  it("shows a reader the title's inline Markdown drawn, never its markup", async () => {
    wrapper = mount(DocumentTitle, { props: { modelValue: "Audit – **komponenty** a `kód` \\*hvězda\\*", readonly: true } });
    // Its plain text at once, the marks once the reader of Markdown has loaded.
    expect(wrapper.get("h1").text()).toBe("Audit – komponenty a kód *hvězda*");
    await vi.waitFor(() => expect(wrapper!.find("h1 strong").exists()).toBe(true));
    const heading = wrapper.get("h1");
    expect(heading.get("strong").text()).toBe("komponenty");
    expect(heading.get("code").text()).toBe("kód");
    expect(heading.text()).toBe("Audit – komponenty a kód *hvězda*");
  });

  it("edits the title in place with the page editor: its text formatted, Ctrl+B and ** make it bold, the value is the Markdown", async () => {
    const { field, editor } = await title("Audit – **komponenty**");
    expect(field.getAttribute("aria-label")).toBe("Název stránky");
    expect(field.querySelector("strong")?.textContent).toBe("komponenty");
    expect(field.hasAttribute("data-focus-landing")).toBe(true);
    editor.chain().setTextSelection({ from: 1, to: 6 }).toggleBold().run();
    expect(emitted().at(-1)).toBe("**Audit** – **komponenty**");
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent(" a `kód`").run();
    expect(emitted().at(-1)).toBe("**Audit** – **komponenty** a `kód`");
  });

  it("keeps one line: Enter and Down at the end hand the caret on, blocks pasted in become text of the line", async () => {
    const { view, field, editor } = await title("Návod");
    expect(press(field, "Enter").defaultPrevented).toBe(true);
    expect(view.emitted("continue")).toHaveLength(1);
    expect(editor.getJSON().content).toHaveLength(1);
    editor.commands.setTextSelection(2);
    press(field, "ArrowDown");
    expect(view.emitted("continue")).toHaveLength(1);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    press(field, "ArrowDown");
    expect(view.emitted("continue")).toHaveLength(2);
    press(field, "Enter", { isComposing: true });
    expect(view.emitted("continue")).toHaveLength(2);
    editor.commands.insertContent([{ type: "paragraph", content: [{ type: "text", text: " první" }] }, { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "druhý" }] }]);
    expect(emitted().at(-1)).not.toMatch(/\n|^#|\s#/);
    expect(emitted().at(-1)).toContain("druhý");
  });

  it("takes no line break: Shift+Enter or Ctrl+Enter put nothing into the title", async () => {
    const { field, editor } = await title("Návod");
    expect(press(field, "Enter", { shiftKey: true }).defaultPrevented).toBe(true);
    press(field, "Enter", { ctrlKey: true });
    expect(editor.getJSON().content).toHaveLength(1);
    expect(JSON.stringify(editor.getJSON())).not.toContain("hardBreak");
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent("y").run();
    expect(emitted().at(-1)).toBe("Návody");
  });

  it("keeps its maxlength: a change past it is not taken, as a field's maxlength refuses the character", async () => {
    const { field, editor } = await title("Plán", { maxlength: "6" });
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent("ek").run();
    expect(emitted().at(-1)).toBe("Plánek");
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent(" dlouhý").run();
    await flushPromises();
    expect(emitted().at(-1)).toBe("Plánek");
    expect(field.textContent).toBe("Plánek");
  });

  it("shows a title changed from outside (a rename elsewhere, Esc) and says nothing back", async () => {
    const { view, field } = await title("Původní");
    await view.setProps({ modelValue: "Jiný **název**" });
    await flushPromises();
    expect(field.textContent).toBe("Jiný název");
    expect(field.querySelector("strong")?.textContent).toBe("název");
    expect(emitted()).toEqual([]);
  });

  it("puts class and style on the root in both modes, aria and data attributes on the editable text, and its listeners on the field", async () => {
    const blur = vi.fn(), keydown = vi.fn();
    const { view, field } = await title("Plán", { class: "custom", style: "margin: 0", "aria-describedby": "chyba", "aria-invalid": true, onBlur: blur, onKeydown: keydown });
    expect(view.get(".document-title-input").classes()).toContain("custom");
    expect(view.get(".document-title-input").attributes("style")).toContain("margin");
    expect(field.getAttribute("aria-describedby")).toBe("chyba");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(keydown).toHaveBeenCalledOnce();
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
    expect(blur).toHaveBeenCalledOnce();
    await view.setProps({ readonly: true });
    expect(view.get("h1").classes()).toContain("custom");
  });
});

describe("document title heading", () => {
  it("is a level-1 heading for assistive technology while a writer edits it", () => {
    wrapper = mount(DocumentTitle, { props: { modelValue: "Dokumentace" }, attachTo: document.body });
    expect(wrapper.get("[role=heading]").attributes("aria-level")).toBe("1");
  });
});
