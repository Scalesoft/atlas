<script setup lang="ts">
import { h, shallowRef, watch, type VNode } from "vue";
import type { JSONContent } from "@tiptap/core";
import { plainTitle } from "../lib/plainTitle";

/**
 * One line of inline Markdown (a page's or board's title, a caption) where it is read: inside a heading, a breadcrumb, a dialog's
 * header, a list row. Read as the page editor reads Markdown (`boardTextDocument`, the editor's dialect), drawn as inline elements only
 * (`strong`, `em`, `s`, `code`, `mark`), so it can sit inside an `h1` or a link: a link is its text, an inline component (a page
 * reference, a mention) its name. A start that would open a block stays text (`escapeInlineMarkdown`). Text with no markup character is
 * drawn as it is (most titles); the reader of Markdown loads only for one that has markup, which meanwhile shows its plain text, so the
 * shell, a print and a public page carry no editor (AGENTS.md „Fast first“). For `<title>`, aria, sorting and search use the plain
 * projection (`plainTitle`). The editing counterpart is `InlineMarkdownField`.
 */
const props = defineProps<{ text: string }>();

// What can draw differently from its characters: an escape, a mark, a link, an entity, raw HTML, the dialect (==, :emoji:, $math$).
// A colon, an ampersand or a hash alone („Projekt: X“, „Q&A“, „#12“) are text: such a title loads no editor.
const markup = /[\\*_`~[<$]|==|:[\w+-]+:|&(?:#\d+|#x[\da-f]+|[a-z]+);/i;

const MARKS: Record<string, string> = { bold: "strong", italic: "em", strike: "s", code: "code", highlight: "mark", underline: "u" };

function inline(node: JSONContent): VNode | string {
  if (node.type === "text") {
    return (node.marks ?? []).reduceRight<VNode | string>((inner, mark) => (MARKS[mark.type] ? h(MARKS[mark.type]!, inner) : inner), node.text ?? "");
  }
  if (node.type === "hardBreak") return " ";
  const attrs = (node.attrs ?? {}) as Record<string, unknown>;
  return ([attrs.title, attrs.name, attrs.label, attrs.text, attrs.emoji].find(value => typeof value === "string") as string | undefined) ?? "";
}

const drawn = shallowRef<(VNode | string)[] | null>(null);
let asked = 0;
watch(() => props.text, async text => {
  const ask = ++asked;
  drawn.value = null;
  if (!markup.test(text)) return;
  const [{ boardTextDocument }, { escapeInlineMarkdown, keepBoardLinks }] = await Promise.all([import("../boards/editorBlocks"), import("./boards/text/boardMarkdownText")]);
  if (ask !== asked) return;
  const document = keepBoardLinks(boardTextDocument(escapeInlineMarkdown(text))).document as JSONContent;
  const lines = (document.content ?? []).map(block => (block.content ?? []).map(inline));
  drawn.value = lines.flatMap((line, index) => (index ? [" ", ...line] : line));
}, { immediate: true });

const Parts = () => drawn.value ?? (markup.test(props.text) ? plainTitle(props.text) : props.text);
</script>

<template><span class="inline-markdown"><Parts /></span></template>

<style scoped>
.inline-markdown code {
  padding: 0.05em 0.3em;
  border-radius: var(--radius-sm);
  background: var(--surface-muted, rgb(127 127 127 / 0.12));
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.86em;
}
.inline-markdown mark { background: var(--highlight, rgb(255 214 0 / 0.35)); color: inherit; }
</style>
