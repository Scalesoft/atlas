<script setup lang="ts">
import { computed, ref, useAttrs } from "vue";
import t from "../i18n/components-a";
import type { PageDecoration } from '../pageDecorations';
import PageIcon from './PageIcon.vue';
import InlineMarkdown from "./InlineMarkdown.vue";
import { lazyComponent } from "../lazyComponent";
// The editor loads with the field, not with the shell: until it is ready the title shows drawn in its place.
const InlineMarkdownField = lazyComponent(() => import("./InlineMarkdownField.vue"));

/**
 * The title of a page or a board: one line of inline Markdown (AGENTS.md „Every text of every object is Markdown“). A reader sees it
 * drawn (`InlineMarkdown` in the `h1`); a writer edits it in place with the page editor's inline variant (`InlineMarkdownField`): Ctrl+B,
 * `**`, the selection bubble; Enter or Down at its end hands the caret on to the text below (`continue`).
 */
// `class` and `style` style the root (the h1 when read-only, the row holding the icon when writing), so a caller styles one element in
// both modes. Listeners (`@blur`, `@focus`, `@keydown`) are the field's; other attributes (aria-*, data-*) land on its editable element.
defineOptions({ inheritAttrs: false });
const attrs = useAttrs();
const rootAttrs = computed(() => ({ class: attrs.class, style: attrs.style }));
const listeners = computed(() => Object.fromEntries(Object.entries(attrs).filter(([name]) => /^on[A-Z]/.test(name))));
const fieldAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([name]) => /^(aria-|data-)/.test(name))));
const disabled = computed(() => attrs.disabled === true || attrs.disabled === "" || attrs.disabled === "true");
const max = computed(() => (attrs.maxlength === undefined ? undefined : Number(attrs.maxlength)));

// `label`: the field's name where the title is not a page's (a board's, „Název tabule“).
const props = withDefaults(defineProps<{ modelValue: string; readonly?: boolean; decoration?: PageDecoration | null; label?: string;
  /** Where a navigation lands on a writer's view (true); a view with its own landing (a board's canvas) says false. */
  landing?: boolean }>(), { label: () => t.documentTitle.pageName, landing: true });
const emit = defineEmits<{ "update:modelValue": [value: string]; continue: [] }>();
const field = ref<InstanceType<typeof InlineMarkdownField>>();
const ready = ref(false);
/** The caret at the end of the title, focused (the text's start handing the caret back up). */
defineExpose({ focusEnd: () => field.value?.focusEnd() });
</script>
<template>
  <h1 v-if="readonly" class="document-title" v-bind="$attrs"><PageIcon :decoration="decoration" :size="26" /><InlineMarkdown :text="modelValue" /></h1>
  <!-- The field keeps the heading's geometry (3.6-A): the icon before the text and the same box, so locking or unlocking moves no text. -->
  <!-- The box is the page's level-1 heading for assistive technology. A navigation (keyboard/navigation.ts landFocus) lands on the field, the
       caret at its end, so typing goes on with the title and Enter into the text (F4: the box held focus and keys did nothing).
       A page with a title and text puts the caret into its text instead (App.vue openPage), so a slip never renames the page. -->
  <div v-else class="document-title document-title-input" role="heading" aria-level="1" v-bind="rootAttrs"><PageIcon :decoration="decoration" :size="26" /><InlineMarkdown v-if="!ready" class="document-title-pending" :text="modelValue" /><InlineMarkdownField
    ref="field"
    class="document-title-text"
    :class="{ 'is-pending': !ready }"
    @ready="ready = true"
    v-bind="listeners"
    :model-value="modelValue"
    :label="label"
    :disabled="disabled"
    :max="max"
    :field-attrs="{ ...fieldAttrs, role: 'textbox', 'aria-multiline': 'false', 'data-document-title-field': '', 'data-focus-landing': landing || undefined }"
    @update:model-value="emit('update:modelValue', $event)"
    @continue="emit('continue')"
  /></div>
</template>

<style scoped>
.document-title {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0.15em 0;
  font: inherit;
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.25;
  color: inherit;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.document-title-input { display: flex; align-items: baseline; }
.document-title-input > :deep(.page-decoration-icon) { align-self: center; }
.document-title-input > .is-pending { display: none; }
@media (max-width: 640px) {
  .document-title { font-size: 1.75rem; }
}
</style>
