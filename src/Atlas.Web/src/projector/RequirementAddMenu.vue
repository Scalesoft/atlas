<script setup lang="ts">
import { ref } from "vue";
import ActionMenu, { type ActionMenuItem } from "../components/ActionMenu.vue";
import AtlasIcon from "../components/AtlasIcon.vue";
import t from "../i18n/projector";

/**
 * The requirement heading's one „+“ (5.3): what can go under the heading and is not there yet („Kdo“, „Závisí na“, „Blokuje“, „Poznámka“),
 * in the app's choice menu (ActionMenu: arrows, Enter, Esc back to the „+“). The editor draws a plain button in its place and mounts this
 * on the first press, open (requirementLineWidgets.ts), so a page of many requirements mounts none. A pick that put the keys into a line
 * keeps them there: the closing menu does not hand them back to the „+“.
 */
const props = defineProps<{ items: readonly ActionMenuItem[]; pick: (id: string) => void }>();
const open = ref(true);
let moved = false;
function select(id: string) { moved = true; props.pick(id); }
function closeAutoFocus(event: Event) { if (moved) event.preventDefault(); moved = false; }
</script>

<template>
  <ActionMenu v-model:open="open" :items="items" :label="t.lines.add" item-attr="data-rq-add" side="bottom" align="end" @select="select" @close-auto-focus="closeAutoFocus">
    <button type="button" class="md-chip md-chip--tag rq-chip rq-add" data-rq-chip="add" :aria-label="t.lines.add" :title="t.lines.addTitle">
      <AtlasIcon class="md-chip-media" name="plus" :size="12" />
    </button>
  </ActionMenu>
</template>
