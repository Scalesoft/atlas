<script setup lang="ts">
import { pageCommentHost } from "../../comments/pageCommentHost";
import t from "../../i18n/people";
import CommentThread from "../comments/CommentThread.vue";
import ObjectRelations from "../objects/ObjectRelations.vue";
import UsagePanel from "../objects/UsagePanel.vue";
import SettingsSection from "../settings/SettingsSection.vue";

/** Výskyty of a person (the person page and the profile): where the contact is used, its relations and the discussion about it. */
defineProps<{ contactId: string }>();
const emit = defineEmits<{ open: [id: string, typeId: string] }>();
</script>

<template>
  <SettingsSection :title="t.mentions.usage" icon="link"><UsagePanel :object-id="contactId" @open="(id, typeId) => emit('open', id, typeId)" /></SettingsSection>
  <SettingsSection :title="t.mentions.relations" icon="network"><ObjectRelations :object-id="contactId" @open="(id, typeId) => emit('open', id, typeId)" /></SettingsSection>
  <SettingsSection :title="t.mentions.discussion" icon="comment">
    <CommentThread :object-id="contactId" :view-key="`object:${contactId}`" :host="pageCommentHost(contactId, '')" :lazy="false" />
  </SettingsSection>
</template>
