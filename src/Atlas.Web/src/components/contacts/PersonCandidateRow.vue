<script setup lang="ts">
import { computed } from "vue";
import t from "../../i18n/knowledge";
import { contextNote, levelLabel, metaLine, similarityText, toneOf } from "../../contacts/knowledge";
import type { PersonMatch } from "../../contacts/skillApi";
import { showTopicDock } from "../../contacts/topicDock";
import AtlasIcon from "../AtlasIcon.vue";
import SubjectAvatar from "../settings/SubjectAvatar.vue";
import { Button } from "../ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import SkillLevelDots from "./SkillLevelDots.vue";

/**
 * One person found by knowledge (plan §4.1–4.2): avatar, name, the level dots, function · organisation, the topic when it is not the asked
 * one (a narrower, broader or related topic, with the similarity) or the product the knowledge is in, one line of facts and the e-mail.
 * The same row in Knihovna → Lidé, the topic dock and (`dense`, two lines) the search palette's group „Znalosti · téma“. Why not
 * ContactCard: that is the person's whole card for editing; this is a result among results that leads to it (the person dock).
 * `interactive` false: the name is text, the row's owner takes the click (the palette's option); otherwise the whole row opens the person
 * (the name is its button for the keyboard), except its e-mail link and the chip of another topic, which opens that topic's dock.
 */
const props = withDefaults(defineProps<{ match: PersonMatch; dense?: boolean; active?: boolean; interactive?: boolean; tag?: string }>(),
  { dense: false, active: false, interactive: true, tag: "li" });
const emit = defineEmits<{ open: [match: PersonMatch] }>();
const contact = computed(() => props.match.contact);
const skill = computed(() => props.match.skill);
const email = computed(() => contact.value.emails?.[0]);
const about = computed(() => [contact.value.title, contact.value.organization, props.match.account ? "" : t.external].filter(Boolean).join(" · "));
/** The asked topic is not repeated: only a topic other than the asked one, or the product, is named. */
const otherTopic = computed(() => props.match.relation !== "exact" && props.match.relation !== "name");
const relationText = computed(() => {
  const m = props.match, name = skill.value?.name ?? "";
  if (m.relation === "related" && m.similarity != null) return { text: t.relatedTopic(similarityText(m.similarity)), title: t.relatedTopicTitle(name, similarityText(m.similarity)) };
  if (m.relation === "broader") return { text: t.broaderTopic, title: t.broaderTopicTitle(name) };
  if (m.relation === "narrower") return { text: t.narrowerTopic(name), title: t.narrowerTopic(name) };
  return null;
});
const level = computed(() => skill.value?.level ?? null);
const meta = computed(() => metaLine(skill.value));
const note = computed(() => contextNote(props.match));
function open(event: MouseEvent) {
  if (props.interactive && !(event.target as Element).closest("a")) emit("open", props.match);
}
</script>

<template>
  <component :is="tag" class="person-row tags-ui" :class="{ 'is-dense': dense, 'is-active': active, 'is-interactive': interactive }" :data-person="match.contactId" @click="open">
    <SubjectAvatar kind="user" :name="contact.name ?? ''" :photo="contact.photo" :user-id="contact.directoryId ?? match.contactId" :size="dense ? 'sm' : 'md'" />
    <span class="person-row-main">
      <span class="person-row-head">
        <button v-if="interactive" type="button" class="person-row-name" :title="contact.name">{{ contact.name }}</button>
        <strong v-else class="person-row-name" :title="contact.name">{{ contact.name }}</strong>
        <span v-if="level" class="person-row-dots" role="img" :aria-label="levelLabel(level)" :title="levelLabel(level)"><SkillLevelDots :level="level" :size="7" /></span>
        <template v-if="skill && (otherTopic || skill.contextName)">
          <button v-if="otherTopic && interactive" type="button" class="tag-chip person-row-topic" :data-tone="toneOf(skill.categoryId)" :aria-label="t.openTopic(skill.name)"
            @click.stop="showTopicDock(skill.tagId)"><AtlasIcon name="hash" :size="12" />{{ skill.name }}</button>
          <span v-else-if="otherTopic" class="tag-chip person-row-topic" :data-tone="toneOf(skill.categoryId)"><AtlasIcon name="hash" :size="12" />{{ skill.name }}</span>
          <span v-if="relationText && match.relation !== 'narrower'" class="person-row-relation" :title="relationText.title">{{ relationText.text }}</span>
          <span v-if="skill.contextName" class="tag-chip person-row-topic" :title="t.inProduct(skill.contextName)">{{ skill.contextName }}</span>
          <span v-if="note" class="person-row-relation">{{ note }}</span>
        </template>
      </span>
      <span v-if="dense" class="person-row-meta" :title="[about, meta].filter(Boolean).join(' · ')">{{ [about, meta].filter(Boolean).join(" · ") }}</span>
      <template v-else>
        <span v-if="about" class="person-row-meta" :title="about">{{ about }}</span>
        <span v-if="meta" class="person-row-meta">{{ meta }}</span>
      </template>
    </span>
    <Tooltip v-if="email && !dense">
      <TooltipTrigger as-child>
        <Button as="a" variant="ghost" size="icon-sm" class="person-row-mail" :href="`mailto:${email}`" :aria-label="t.emailTo(contact.name ?? '')"><AtlasIcon name="mail" :size="16" /></Button>
      </TooltipTrigger>
      <TooltipContent>{{ email }}</TooltipContent>
    </Tooltip>
  </component>
</template>

<style scoped>
.person-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: start; min-width: 0; padding: 10px 12px; border-radius: var(--atlas-radius-md);
  transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.person-row.is-active { background: var(--state-active-row-bg); box-shadow: var(--state-active-row-mark); }
.person-row.is-interactive { cursor: pointer; }
@media (hover: hover) and (pointer: fine) { .person-row.is-interactive:not(.is-active):hover { background: var(--hover); } }
.person-row-main { display: grid; gap: 2px; min-width: 0; }
.person-row-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
.person-row-name { max-width: 100%; padding: 0; border: 0; background: none; color: var(--text); font: inherit; font-weight: 650; font-size: 15px; text-align: left;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color var(--atlas-motion-fast) var(--atlas-ease-out); }
button.person-row-name { cursor: pointer; }
@media (hover: hover) and (pointer: fine) { button.person-row-name:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; } }
.person-row-name:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.person-row-dots { display: inline-flex; }
.person-row-topic { font-size: 12px; }
button.person-row-topic { cursor: pointer; }
.person-row-relation { padding: 0 7px; border: 1px dashed var(--line); border-radius: 999px; color: var(--muted); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.person-row-meta { min-width: 0; overflow: hidden; color: var(--muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
.person-row-mail { color: var(--muted); }
.is-dense { gap: 2px 10px; padding: 6px 10px; align-items: center; }
.is-dense .person-row-name { font-size: 14px; }
</style>
<style>
/* The palette's group „Znalosti · téma“ comes after the search: it rises in. Here, so the first screen does not carry it; App.vue loads
   this row with the group's texts, before the group shows. */
.search-group[data-kind="skills"] { animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out); }
</style>
