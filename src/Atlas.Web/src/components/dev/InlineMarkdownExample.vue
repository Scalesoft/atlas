<script setup lang="ts">
import { ref } from "vue";
import DocumentTitle from "../DocumentTitle.vue";
import InlineMarkdown from "../InlineMarkdown.vue";
import InlineMarkdownField from "../InlineMarkdownField.vue";
import { plainTitle } from "../../lib/plainTitle";

// A page's title and a form's line: the same inline Markdown, written in place, drawn where it is read, plain where only text fits.
const title = ref("Audit – **komponenty** a `kód`");
const name = ref("Jana _Nováková_");
const continued = ref(0);
</script>

<template>
  <div class="inline-markdown-example">
    <DocumentTitle v-model="title" :landing="false" @continue="continued++" />
    <p>Čtenář (nadpis, drobečková navigace, řádek seznamu): <strong><InlineMarkdown :text="title" /></strong></p>
    <p>Prostá projekce (title, aria, toast, řazení, název souboru): <code>{{ plainTitle(title) }}</code> · Enter předal kurzor dál {{ continued }}×</p>
    <InlineMarkdownField v-model="name" class="inline-markdown-example-line" label="Jméno" />
    <p>Uloženo: <code>{{ name }}</code></p>
  </div>
</template>

<style scoped>
.inline-markdown-example { display: grid; gap: 8px; max-width: 640px; }
.inline-markdown-example p { margin: 0; color: var(--muted); font-size: 13px; }
.inline-markdown-example-line { padding: 6px 12px; border: 1px solid var(--input); border-radius: var(--radius-md); }
</style>
