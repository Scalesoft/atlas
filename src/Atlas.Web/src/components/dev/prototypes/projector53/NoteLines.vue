<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

/**
 * Prototype 5.3: a requirement's notes, the paragraphs under its heading, written in place as in the page. Enter starts the next note,
 * Backspace in an empty one removes it and goes back to the one before, Esc leaves; an empty note is dropped when left. The heading's
 * „+“ menu starts one at the end (`add`).
 */
const props = defineProps<{ notes: readonly string[]; editable: boolean }>();
const emit = defineEmits<{ change: [notes: string[]] }>();

const list = ref<HTMLElement>();
let seq = 0;
const keyed = (text: string) => ({ id: ++seq, text });
const rows = ref(props.notes.map(keyed));
// Rows are the source while writing; the parent's notes come back equal, so only a different list (Obnovit ukázku) reloads them.
const same = (notes: readonly string[]) => notes.length === rows.value.length && notes.every((note, index) => note === rows.value[index]!.text);
const sync = () => { if (!same(props.notes)) rows.value = props.notes.map(keyed); };

// The text lives in the paragraphs while writing (a reactive copy would redraw them under the caret); read back when it matters.
function read() { list.value?.querySelectorAll<HTMLElement>("[data-note]").forEach((element, index) => { if (rows.value[index]) rows.value[index]!.text = element.innerText.replace(/\n+$/, ""); }); }
function commit() {
  read();
  const notes = rows.value.map(row => row.text.trim()).filter(Boolean);
  if (notes.length !== props.notes.length || notes.some((note, index) => note !== props.notes[index])) emit("change", notes);
}
const paragraph = (index: number) => list.value?.querySelectorAll<HTMLElement>("[data-note]")[index];
function caretToEnd(element?: HTMLElement) {
  if (!element) return;
  element.focus();
  const range = document.createRange(); range.selectNodeContents(element); range.collapse(false);
  const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
}
async function insertAt(index: number) {
  read();
  rows.value.splice(index, 0, keyed(""));
  await nextTick();
  caretToEnd(paragraph(index));
}
function onKeydown(index: number, event: KeyboardEvent) {
  const element = event.target as HTMLElement;
  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void insertAt(index + 1); return; }
  if (event.key === "Backspace" && !element.innerText.trim() && rows.value.length) {
    event.preventDefault();
    read();
    rows.value.splice(index, 1);
    // Back into the note before; the first one hands the keys to the note after it, and with none left the notes are saved.
    void nextTick(() => { const target = paragraph(index - 1) ?? paragraph(index); if (target) caretToEnd(target); else commit(); });
    return;
  }
  if (event.key === "Escape") { event.preventDefault(); element.blur(); }
}
// Leaving the notes (not moving between them) drops empty ones and saves.
function onFocusout(event: FocusEvent) {
  if (list.value?.contains(event.relatedTarget as Node | null)) return;
  commit();
  rows.value = rows.value.flatMap(row => row.text.trim() ? [{ ...row, text: row.text.trim() }] : []);
}
watch(() => props.notes, sync);
defineExpose({ add: () => insertAt(rows.value.length) });
</script>

<template>
  <div ref="list" class="proto-note-list" @focusout="onFocusout">
    <TransitionGroup name="proto-note">
      <p v-for="(row, index) in rows" :key="row.id" class="proto-note" data-note :contenteditable="editable ? 'plaintext-only' : 'false'" spellcheck="false"
        :role="editable ? 'textbox' : undefined" :aria-multiline="editable || undefined" :aria-label="editable ? `Poznámka ${index + 1}` : undefined" :data-placeholder="editable ? 'Poznámka…' : undefined" @keydown="onKeydown(index, $event)">{{ row.text }}</p>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.proto-note-list { margin: 0; }
/* The editor's paragraph (16 px, 1.7): notes are the page's text under the heading. */
.proto-note { margin: 6px 0 0; padding: 0 4px; margin-left: -4px; border-radius: 4px; color: var(--text); font-size: 1rem; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
.proto-note:empty::before { content: attr(data-placeholder); color: var(--text-dimmer, var(--muted)); pointer-events: none; }
.proto-note:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* A new note rises and fades in, a removed one fades (motion tokens; reduced motion keeps the fade). */
.proto-note-enter-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), translate var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-note-leave-active { transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-note-enter-from { opacity: 0; translate: 0 var(--atlas-rise); }
.proto-note-leave-to { opacity: 0; }
</style>
