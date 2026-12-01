<script setup lang="ts">
import { computed } from "vue";
import AtlasIcon from "../../components/AtlasIcon.vue";
import EmptyState from "../../components/settings/EmptyState.vue";
import { Button } from "../../components/ui/button";
import t from "../../i18n/projector";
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
      <RequirementPreview v-bind="preview" />
      <p class="kb-dock-note">{{ t.kanban.dockNote }}</p>
      <Button variant="outline" size="sm" class="kb-dock-action" data-kb-show @click="show()"><AtlasIcon name="eye" :size="14" />{{ t.kanban.showInPage }}</Button>
    </template>
    <EmptyState v-else compact icon="list-checks" :title="t.model.untitled" />
  </div>
</template>

<style scoped>
.kb-dock { display: grid; gap: 12px; padding: 4px 16px 16px; }
.kb-dock-note { margin: 0; color: var(--muted, var(--text-dim)); font-size: 12.5px; }
.kb-dock-action { justify-self: start; }
</style>
