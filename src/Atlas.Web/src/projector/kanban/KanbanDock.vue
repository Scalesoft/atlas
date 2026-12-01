<script setup lang="ts">
import { computed } from "vue";
import AtlasIcon from "../../components/AtlasIcon.vue";
import { Button } from "../../components/ui/button";
import tk from "../../i18n/projector-kanban";
import RequirementPreview from "./RequirementPreview.vue";

/**
 * A Kanban card opened in the page's dock (useWorkspacePanel): the requirement's preview as it is now (`read` follows the page), with
 * „Ukázat ve stránce (M)“, which takes the reader to its heading on the page. No dialog of its own: everything beside the page is the dock.
 */
const props = defineProps<{ read: () => InstanceType<typeof RequirementPreview>["$props"] | undefined; show: () => void }>();
const preview = computed(() => props.read());
</script>

<template>
  <div class="kb-dock">
    <template v-if="preview">
      <!-- Another card opened in the dock: its preview arrives anew. -->
      <RequirementPreview :key="preview.item.id" v-bind="preview" class="atlas-view-enter" />
      <p class="kb-dock-note">{{ tk.dockNote }}</p>
      <Button variant="outline" size="sm" class="kb-dock-action" data-kb-show @click="show()"><AtlasIcon name="eye" :size="14" />{{ tk.showInPage }}</Button>
    </template>
    <p v-else class="kb-dock-note">{{ tk.gone }}</p>
  </div>
</template>

<style scoped>
.kb-dock { display: grid; gap: 12px; padding: 4px 16px 16px; }
.kb-dock-note { margin: 0; color: var(--muted, var(--text-dim)); font-size: 12.5px; }
.kb-dock-action { justify-self: start; }
</style>
