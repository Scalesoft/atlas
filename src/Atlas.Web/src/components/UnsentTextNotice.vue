<script setup lang="ts">
import InlineReveal from "./settings/InlineReveal.vue";
import { Button } from "./ui/button";
import { useToast } from "../composables/useToast";
import { releaseUnsentText, unsentTexts, type UnsentText } from "../editor/unsentText";
import { plainTitle } from "../objects/relationsApi";
import t from "../i18n/shell";

/** The one place that offers typing the server did not take (editor/unsentText), whatever kept it: it stays until it was copied and put away. */
const toaster = useToast();
async function copy(text: UnsentText) {
  try { await navigator.clipboard.writeText(text.markdown()); text.copied = true; toaster.success(t.toast.revokedTextCopied); }
  catch { toaster.error(t.toast.revokedTextCopyFailed); }
}
</script>

<template>
  <InlineReveal :open="unsentTexts.length > 0">
    <p v-for="(text, index) in unsentTexts" :key="index" class="notice error global-notice" role="alert" data-unsent-text>{{ t.nav.unsentText(plainTitle(text.title)) }}
      <Button variant="outline" size="sm" type="button" data-unsent-copy @click="copy(text)">{{ text.copied ? t.nav.copyAgain : t.nav.copyMyText }}</Button>
      <Button v-if="text.copied" variant="outline" size="sm" type="button" data-unsent-close @click="releaseUnsentText(text)">{{ t.common.close }}</Button></p>
  </InlineReveal>
</template>
