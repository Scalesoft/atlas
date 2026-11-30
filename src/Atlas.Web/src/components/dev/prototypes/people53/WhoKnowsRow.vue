<script setup lang="ts">
import AtlasIcon from "../../../AtlasIcon.vue";
import SubjectAvatar from "../../../settings/SubjectAvatar.vue";
import SkillLevelDots from "../../../contacts/SkillLevelDots.vue";
import { Button } from "../../../ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../ui/tooltip";
import { levelLabel, similarityText, why, type Candidate } from "./data";
import { toneOf } from "./tones";

/** One person found by a topic: name, function · organisation, topic chip and level dots, one metadata line, e-mail.
 *  The same row in the search palette (`dense`) and in Knihovna → Lidé. */
/** `dense`: two lines, as compact as the other rows of the search palette. */
const props = withDefaults(defineProps<{ candidate: Candidate; compact?: boolean; dense?: boolean; active?: boolean; showTopic?: boolean }>(), { compact: false, dense: false, active: false, showTopic: true });
const emit = defineEmits<{ open: [personId: string]; page: [pageId: string] }>();
const email = () => props.candidate.person.contact.emails?.[0];
/** Under a heading that already names the topic, the asked topic is not repeated: the dots sit beside the name, one line less. */
const inline = () => !props.showTopic && !props.dense && !props.candidate.related && !props.candidate.via;
/** The product the knowledge is in; when another product was asked, how close the two are (overlapping products, plan § 2.4). */
const contextNote = () => { const c = props.candidate.context; return !c || c.similarity >= 1 ? "" : c.similarity >= 0.8 ? `Příbuzný produkt · ${similarityText(c.similarity)}` : "Jiný produkt"; };
</script>

<template>
  <li class="p53-row" :class="{ 'is-compact': compact || dense, 'is-dense': dense, 'is-active': active }" :data-person="candidate.person.id">
    <SubjectAvatar kind="user" :name="candidate.person.contact.name" :user-id="candidate.person.id" :size="compact ? 'sm' : 'md'" />
    <div class="p53-row-main">
      <span class="p53-row-head"><button type="button" class="p53-row-name" :title="candidate.person.contact.name" @click="emit('open', candidate.person.id)">{{ candidate.person.contact.name }}</button>
        <span v-if="inline() && candidate.skill.level" class="p53-dots" role="img" :aria-label="levelLabel(candidate.skill.level)" :title="levelLabel(candidate.skill.level)"><SkillLevelDots :level="candidate.skill.level" :size="7" /></span><template v-if="inline()"><template v-if="candidate.context"><span class="tag-chip p53-row-context" :data-tone="toneOf(candidate.context.topic.category)" :title="`Znalost v produktu: ${candidate.context.topic.name}`">{{ candidate.context.topic.name }}</span><span v-if="contextNote()" class="p53-related">{{ contextNote() }}</span></template></template></span>
      <span v-if="!dense" class="p53-row-meta" :title="`${candidate.person.contact.title} · ${candidate.person.contact.organization}${candidate.person.account ? '' : ' · Externí kontakt'}`">{{ candidate.person.contact.title }} · {{ candidate.person.contact.organization }}<template v-if="!candidate.person.account"> · Externí kontakt</template></span>
      <!-- A related topic shows the person's own topic and how close it is; it is never shown as the topic that was asked. -->
      <span v-if="!inline()" class="p53-row-skill" :data-tone="toneOf((candidate.related?.topic ?? candidate.topic).category)">
        <span class="tag-chip" :data-tone="toneOf((candidate.related?.topic ?? candidate.topic).category)"><AtlasIcon name="hash" :size="12" />{{ (candidate.related?.topic ?? candidate.topic).name }}</span>
        <span v-if="candidate.related" class="p53-related" :title="candidate.related.broader ? `Širší téma: ${candidate.related.topic.name}` : `Příbuzné téma: ${candidate.related.topic.name}, podobnost ${similarityText(candidate.related.similarity)}`">{{ candidate.related.broader ? "Širší téma" : `Příbuzné téma · ${similarityText(candidate.related.similarity)}` }}</span>
        <span v-if="candidate.skill.level" class="p53-dots" role="img" :aria-label="levelLabel(candidate.skill.level)" :title="levelLabel(candidate.skill.level)"><SkillLevelDots :level="candidate.skill.level" :size="7" /></span>
        <template v-if="candidate.context"><span class="tag-chip p53-row-context" :data-tone="toneOf(candidate.context.topic.category)" :title="`Znalost v produktu: ${candidate.context.topic.name}`">{{ candidate.context.topic.name }}</span><span v-if="contextNote()" class="p53-related">{{ contextNote() }}</span></template>
        <span v-if="candidate.via" class="p53-muted">Užší téma: {{ candidate.via.name }}</span>
      </span>
      <span class="p53-row-why" :title="dense ? `${candidate.person.contact.title} · ${candidate.person.contact.organization} · ${why(candidate)}` : undefined">{{ dense ? `${candidate.person.contact.title} · ${candidate.person.contact.organization} · ${why(candidate)}` : why(candidate) }}</span>
    </div>
    <Tooltip v-if="email()">
      <TooltipTrigger as-child>
        <Button as="a" variant="ghost" size="icon-sm" class="p53-row-mail" :href="`mailto:${email()}`" :aria-label="`E-mail: ${candidate.person.contact.name}`"><AtlasIcon name="mail" :size="16" /></Button>
      </TooltipTrigger>
      <TooltipContent>{{ email() }}</TooltipContent>
    </Tooltip>
  </li>
</template>

<style scoped>
.p53-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: start; padding: 10px 12px; border-radius: var(--atlas-radius-md); transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.p53-row.is-active { background: var(--state-active-row-bg); box-shadow: var(--state-active-row-mark); }
@media (hover: hover) and (pointer: fine) { .p53-row:not(.is-active):hover { background: var(--state-hover-bg, color-mix(in srgb, var(--accent) 6%, transparent)); } }
.p53-row-main { display: grid; gap: 2px; min-width: 0; }
.p53-row-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
.p53-row-context { font-size: 12px; }
.p53-row-name { justify-self: start; max-width: 100%; padding: 0; border: 0; background: none; font-weight: 650; font-size: 15px; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.is-compact .p53-row-name { font-size: 14px; }
@media (hover: hover) and (pointer: fine) { .p53-row-name:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; } }
.is-dense { padding: 7px 12px; gap: 2px 10px; }
.is-dense .p53-row-main { grid-template-columns: minmax(0, max-content) auto minmax(0, 1fr); align-items: center; column-gap: 10px; }
.is-dense .p53-row-skill { margin: 0; }
.is-dense .p53-row-why { grid-column: 1 / -1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p53-dots { display: inline-flex; }
.p53-row-meta, .p53-row-why, .p53-muted { color: var(--muted); font-size: 12.5px; }
.p53-row-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.p53-row-skill { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 2px; font-size: 13px; }
.p53-related { padding: 0 7px; border: 1px dashed var(--line); border-radius: 999px; color: var(--muted); font-size: 11.5px; font-weight: 600; }
.p53-row-mail { color: var(--muted); }
</style>
