<script setup lang="ts">
import AtlasIcon from "../AtlasIcon.vue";
import t from "../../i18n/contacts-ui";

/** „Vše →“ at the end of a block heading in the person dock's Přehled (Znalosti, Aktivita, Účet): that block's section of the person page. `label` names it for a screen reader. */
defineProps<{ href: string; label: string }>();
</script>

<template>
  <a class="person-more" :href="href" :aria-label="label" :title="label" data-person-more>{{ t.more.label }}<AtlasIcon name="arrow-right" :size="13" /></a>
</template>

<style scoped>
.person-more { display: inline-flex; flex: none; align-items: center; gap: 3px; border-radius: 4px; color: var(--accent); font-size: 12.5px; font-weight: 500; text-decoration: none; text-transform: none; letter-spacing: 0; }
.person-more > svg { transition: translate var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) {
  .person-more:hover { text-decoration: underline; text-underline-offset: 3px; }
  .person-more:hover > svg { translate: calc(var(--atlas-lift) * 1.5) 0; }
}
.person-more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
