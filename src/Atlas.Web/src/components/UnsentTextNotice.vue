<script setup lang="ts">
import { DisclosureGroup } from "./settings/disclosure";
import { Button } from "./ui/button";
import { useToast } from "../composables/useToast";
import { releaseUnsentText, unsentTexts, type UnsentText } from "../editor/unsentText";
import { plainTitle } from "../objects/relationsApi";
import t from "../i18n/shell";

/** The one place that offers typing the server did not take (editor/unsentText), whatever kept it: it stays until it was copied and put away. */
const toaster = useToast();
// One page may leave two texts, so a text is told apart by itself: a notice folds with its own words and the others stay.
const keys = new WeakMap<UnsentText, number>();
let last = 0;
function keyOf(text: UnsentText) {
  if (!keys.has(text)) keys.set(text, ++last);
  return keys.get(text);
}
async function copy(text: UnsentText) {
  try { await navigator.clipboard.writeText(text.markdown()); text.copied = true; toaster.success(t.toast.revokedTextCopied); }
  catch { toaster.error(t.toast.revokedTextCopyFailed); }
}
</script>

<template>
  <div class="flow-root"><DisclosureGroup>
    <p v-for="text in unsentTexts" :key="keyOf(text)" class="notice error global-notice" role="alert" data-unsent-text>{{ t.nav.unsentText(plainTitle(text.title)) }}
      <Button variant="outline" size="sm" type="button" data-unsent-copy @click="copy(text)">{{ text.copied ? t.nav.copyAgain : t.nav.copyMyText }}</Button>
      <Button v-if="text.copied" variant="outline" size="sm" type="button" data-unsent-close @click="releaseUnsentText(text)">{{ t.common.close }}</Button></p>
  </DisclosureGroup></div>
</template>
