<script setup lang="ts">
import { onMounted, ref } from "vue";
import t from "../../i18n/contacts-ui";
import knowledge from "../../i18n/knowledge";
import { rateSkills, topicUrl } from "../../contacts/contactLinking";
import { levelLabel, skillName } from "../../contacts/knowledge";
import { shownLevel, skillApi as defaultApi, type ContactSkill, type SkillApi } from "../../contacts/skillApi";
import AtlasIcon from "../AtlasIcon.vue";
import SkillLevelDots from "./SkillLevelDots.vue";

/**
 * „Znalosti“ of one person where Atlas shows the person in Vue outside the dock (the page's contact editor): the reader card's row (contacts
 * plugin, readerSkills) for the places the plugin does not draw. Loaded after the contact, kept hidden until it answers, so nothing jumps; a
 * topic leads to who else knows it, „Upravit znalosti“ opens the person dock with the editor (SkillListEditor). Why not PersonKnowledge:
 * that is the dock's whole part with bars, the match and the editor; this is the one line a card has. `api` is the gallery's.
 */
const props = withDefaults(defineProps<{ contactId: string; limit?: number; api?: Pick<SkillApi, "contact"> }>(), { limit: 6, api: undefined });
const emit = defineEmits<{ edit: [contactId: string] }>();
const skills = ref<ContactSkill[] | null>(null), loading = ref(true);
onMounted(async () => {
  try { skills.value = (await (props.api ?? defaultApi).contact(props.contactId)).skills; }
  catch { skills.value = null; /* The card stays without the line. */ }
  finally { loading.value = false; }
});
const dots = (skill: ContactSkill) => Math.round(shownLevel(skill) ?? 0);
/** The person dock with the editor; the gallery listens to `edit` instead. */
function edit() {
  emit("edit", props.contactId);
  if (!props.api) rateSkills(props.contactId);
}
</script>

<template>
  <div v-if="loading" class="contact-skill-pending" role="status"><span class="visually-hidden">{{ t.skills.loading }}</span></div>
  <div v-else-if="skills" class="contact-skill-line" data-contact-skills>
    <span class="contact-skill-line-title"><AtlasIcon name="lightbulb" :size="14" />{{ knowledge.knowledge }}</span>
    <a v-for="skill in skills.slice(0, limit)" :key="`${skill.tagId}:${skill.contextId ?? ''}`" class="contact-skill-line-chip" :href="topicUrl(skill.name)" :title="skill.selfNote ?? undefined">
      {{ skillName(skill) }}<span v-if="dots(skill)" role="img" :aria-label="levelLabel(dots(skill))" :title="levelLabel(dots(skill))"><SkillLevelDots :level="dots(skill)" /></span>
    </a>
    <span v-if="skills.length > limit" class="contact-skill-line-more">+{{ skills.length - limit }}</span>
    <button type="button" class="contact-skill-line-rate" data-skill-edit @click="edit">{{ knowledge.edit }}</button>
  </div>
</template>

<style scoped>
/* The line's height at once (show fast), drawn only after the skeleton's delay so a quick answer never flashes it. */
.contact-skill-pending { height: 24px; width: min(60%, 280px); border-radius: 7px; background: var(--hover);
  animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out) var(--atlas-motion-defer) both; }
.contact-skill-line { --tag-ink: var(--accent); display: flex; flex-wrap: wrap; align-items: center; gap: 5px; min-width: 0; font-size: 12px; animation: st-fade-in var(--atlas-motion-base) var(--atlas-ease-out); }
.contact-skill-line-title { display: inline-flex; align-items: center; gap: 5px; margin-right: 2px; color: var(--muted); }
.contact-skill-line-chip, .contact-skill-line-more { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; padding: 2px 8px; border: 1px solid color-mix(in srgb, var(--tag-ink) 22%, transparent);
  border-radius: 7px; background: color-mix(in srgb, var(--tag-ink) 8%, var(--surface)); color: var(--tag-ink); font-weight: 600; line-height: 1.5; text-decoration: none;
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.contact-skill-line-more { border-style: dashed; background: transparent; color: var(--muted); font-weight: 500; }
.contact-skill-line-rate { margin-left: auto; padding: 0 4px; border: 0; border-radius: 5px; background: transparent; color: var(--accent); font: inherit; cursor: pointer; }
@media (hover: hover) and (pointer: fine) {
  .contact-skill-line-chip:hover { border-color: color-mix(in srgb, var(--tag-ink) 55%, transparent); background: color-mix(in srgb, var(--tag-ink) 15%, var(--surface)); }
  .contact-skill-line-rate:hover { text-decoration: underline; }
}
.contact-skill-line-chip:focus-visible, .contact-skill-line-rate:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
