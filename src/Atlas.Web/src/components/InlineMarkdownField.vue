<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useAttrs, watch } from "vue";
import { MarkdownEditor } from "@atlas/markdown/vue";
import { INLINE_FIELD_FORMATTING, createInlineFieldPlugin, escapeInlineFieldMarkdown, inlineFieldValue, markdownOverlaysFor, type MarkdownEditorController,
  type MarkdownRichValue } from "@atlas/markdown/core";
import "@atlas/markdown/styles/base.css";
import "@atlas/markdown/themes/ocean.css";
import "@atlas/markdown/themes/forest.css";
import "@atlas/markdown/themes/midnight.css";
import { boardTextDocument, boardTextPlugins, inertBlockHost, type BoardBlockHost } from "../boards/editorBlocks";
import { boardTextInput, keepBoardLinks } from "./boards/text/boardMarkdownText";
import { editorChrome, editorOutline, useEditorTheme } from "../editor/editorSetup";

/**
 * A single-line text of an object written in place with the page editor's inline variant (AGENTS.md „Every text of every object is
 * Markdown“): a page's or a board's title, a caption. The page editor with only the marks one line keeps (bold, italic, strike, code,
 * link: `formatting`), its selection bubble, `**`/`_`/`` ` `` and Ctrl+B/I/E/K; no blocks: Enter and Down at the end hand the caret on
 * (`continue`), and block markup pasted in is dropped. The value is that line of Atlas Markdown; it is read as a page reads Markdown and
 * written as a page writes it. Where it is only read, `InlineMarkdown` draws it. The behaviour of the line is the editor's own
 * (`createInlineFieldPlugin`, core/inlineField.ts), which the editor's components use for their names (a diagram's caption, a chart's
 * title, `createInlineMarkdownField`): one mechanism, this field is its host with the selection bubble.
 *
 * Unlike `BoardTextEditor` (a board item's text: its binding, live document, limits and canvas), it is a field: `v-model`, emitted at
 * every change, the host saves. Attributes for the field (aria-*, `data-*`) land on the editable element; `focus`/`blur` are the
 * field's, the editor's own popups (the bubble, the link field) count as inside it.
 */
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  modelValue: string;
  /** The field's accessible name (a heading names a title field, a form field its label). */
  label: string;
  placeholder?: string;
  /** Not writable (offline, no right): the same field read-only. */
  disabled?: boolean;
  /** `[[` pages and the like of the host; none by default. */
  host?: BoardBlockHost;
  /** Attributes of the editable element (aria-invalid, aria-describedby, data-focus-landing). */
  fieldAttrs?: Record<string, unknown>;
  /** The longest value, as a field's maxlength: a change past it is not taken. */
  max?: number;
}>(), { disabled: false, host: () => inertBlockHost, fieldAttrs: () => ({}) });
const emit = defineEmits<{ "update:modelValue": [value: string]; continue: []; focus: [event: FocusEvent]; blur: [event: FocusEvent]; ready: [] }>();

const theme = useEditorTheme();
const formatting = INLINE_FIELD_FORMATTING;
const attrs = useAttrs();
/** The host's own `@keydown` (a board's title saves on Enter and gives the keys to the canvas): it sees Enter and Down first. */
function hostKeydown(event: KeyboardEvent) {
  const handler = attrs.onKeydown as ((event: KeyboardEvent) => void) | ((event: KeyboardEvent) => void)[] | undefined;
  for (const each of Array.isArray(handler) ? handler : handler ? [handler] : []) each(event);
}
const plugins = [...boardTextPlugins(props.host, { entities: false }), boardTextInput,
  createInlineFieldPlugin({ onKeydown: hostKeydown, onContinue: () => emit("continue") })];
const read = (markdown: string): MarkdownRichValue => keepBoardLinks(boardTextDocument(escapeInlineFieldMarkdown(markdown)));

// The value this field last emitted or took: a model value that differs from it came from outside (a rename elsewhere, Esc) and is shown.
let last = props.modelValue;
const draft = shallowRef<MarkdownRichValue>(read(props.modelValue));
const controller = shallowRef<MarkdownEditorController<"rich"> | null>(null);
const root = ref<HTMLElement>();
function follow(value: string) {
  if (value === last) return;
  last = value;
  draft.value = read(value);
}
watch(() => props.modelValue, follow);

const editable = () => root.value?.querySelector<HTMLElement>(".ProseMirror") ?? null;
/** The editable element carries the field's attributes: it is what a screen reader, a label and the landing find. */
function attributes() {
  const element = editable();
  if (!element) return;
  for (const [name, value] of Object.entries(props.fieldAttrs)) {
    if (value === undefined || value === false || value === null) element.removeAttribute(name);
    else element.setAttribute(name, value === true && name.startsWith("data-") ? "" : String(value));
  }
}
watch(() => props.fieldAttrs, attributes, { deep: true });

function created(instance: MarkdownEditorController<"rich">) {
  controller.value = instance;
  queueMicrotask(() => { attributes(); emit("ready"); });
}
function changed(_value: MarkdownRichValue, { origin }: { origin: "local" | "remote" }) {
  if (origin !== "local" || !controller.value) return;
  const markdown = inlineFieldValue(controller.value.getProjection().markdown);
  if (markdown === last) return;
  if (props.max !== undefined && markdown.length > props.max) {
    // Refused, as maxlength refuses the character: the field goes back to what it held.
    draft.value = read(last);
    return;
  }
  last = markdown;
  emit("update:modelValue", markdown);
  // A host that takes the value back at once (an emptied title restored, Esc) leaves the prop as it was: no watch sees it.
  void nextTick(() => follow(props.modelValue));
}

// The field's own focus: moving into its popups (the selection bubble, the link field) is still the field.
const inside = (target: EventTarget | null) => target instanceof Node && (!!root.value?.contains(target)
  || markdownOverlaysFor(editable()).some(overlay => overlay.contains(target)));
function focusin(event: FocusEvent) { if (!inside(event.relatedTarget)) emit("focus", event); }
function focusout(event: FocusEvent) { if (!inside(event.relatedTarget)) emit("blur", event); }

/** Places the caret at the end of the text and focuses it: a title continued after a navigation or from the text below. */
function focusEnd() {
  controller.value?.focus?.();
  const element = editable() as (HTMLElement & { editor?: { commands: { focus: (position: "end") => boolean } } }) | null;
  element?.editor?.commands.focus("end");
}
defineExpose({ focusEnd });
onBeforeUnmount(() => { controller.value = null; });
const classes = computed(() => [theme.value, "atlas-document-editor", "board-text", "is-inline", "inline-markdown-field"]);
</script>

<template>
  <div ref="root" class="inline-markdown-field-root" v-bind="$attrs" @focusin="focusin" @focusout="focusout">
    <!-- @vue-generic {'rich'} --><MarkdownEditor v-model="draft" profile="rich" :ariaLabel="label" :plugins="plugins" :placeholder="placeholder"
      :readonly="disabled" :outline="editorOutline" v-bind="editorChrome" :fullscreenable="false" bubble-on-body hide-block-handle :formatting="formatting"
      :class="classes" @created="created" @change="changed" />
  </div>
</template>

<style scoped>
.inline-markdown-field-root { display: block; flex: 1; min-width: 0; }
/* The field takes the type of where it stands (a page's h1), not the page body's. */
.inline-markdown-field-root :deep(.md-editor),
.inline-markdown-field-root :deep(.ProseMirror),
.inline-markdown-field-root :deep(.ProseMirror p) {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  letter-spacing: inherit;
  line-height: inherit;
  color: inherit;
  min-height: 0;
}
.inline-markdown-field-root :deep(.ProseMirror) { overflow-wrap: anywhere; white-space: pre-wrap; border-radius: var(--radius-sm); }
.inline-markdown-field-root :deep(.ProseMirror:focus-visible) { outline: var(--focus-ring); outline-offset: var(--focus-offset); }
.inline-markdown-field-root :deep(.ProseMirror code) { font-size: 0.86em; }
</style>
