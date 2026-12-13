import type { Editor } from "@tiptap/core";

/** The editable text of a writer's page title (DocumentTitle: the page editor's inline field) under `root`, or null before it mounted. */
export function titleField(root: ParentNode = document): (HTMLElement & { editor?: Editor }) | null {
  return root.querySelector<HTMLElement & { editor?: Editor }>(".document-title-text .ProseMirror");
}

/** The title as a writer sees it in the field (its text), or a reader in the heading. */
export function titleText(root: ParentNode = document): string {
  // The field once its editor is there, the drawn title before (DocumentTitle loads the editor), or a reader's heading.
  return (titleField(root) ?? root.querySelector(".document-title"))?.textContent ?? "";
}

/** Types `text` as the whole value of the inline Markdown field (InlineMarkdownField) whose editable element matches `selector`. */
export async function typeInto(selector: string, text: string, root: ParentNode = document) {
  const { vi } = await import("vitest");
  const field = await vi.waitFor(() => {
    const found = root.querySelector<HTMLElement & { editor?: Editor }>(selector);
    if (!found?.editor) throw new Error(`The field ${selector} has not mounted.`);
    return found as HTMLElement & { editor: Editor };
  });
  field.editor.chain().focus().selectAll().insertContent(text).run();
}

/** Types `text` as the whole title, as a person replacing it would: the field reports the change (DocumentTitle `update:modelValue`). */
export async function typeTitle(text: string, root: ParentNode = document) {
  const { vi } = await import("vitest");
  const editor = await vi.waitFor(() => {
    const found = titleField(root)?.editor;
    if (!found) throw new Error("The title field has not mounted.");
    return found;
  });
  editor.chain().focus().selectAll().insertContent(text).run();
}

/** The person leaves the title (a click elsewhere): its `blur`, which commits it. */
export function leaveTitle(root: ParentNode = document) {
  titleField(root)?.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
}
