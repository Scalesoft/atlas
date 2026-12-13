<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import t from "../../i18n/knowledge";
import { ago, contextNote, levelLabel, similarityText, skillName, toneOf, useTopicCategories } from "../../contacts/knowledge";
import { shownLevel, skillApi as defaultApi, type ContactSkills, type PersonMatch, type SkillApi } from "../../contacts/skillApi";
import type { ContactData } from "../../contacts/contactData";
import { pageLink } from "../../pageLinks";
import { showTopicDock } from "../../contacts/topicDock";
import { useToast } from "../../composables/useToast";
import AtlasIcon from "../AtlasIcon.vue";
import InlineMarkdown from "../InlineMarkdown.vue";
import { Button } from "../ui/button";
import SkillBars from "./SkillBars.vue";
import PersonMoreLink from "./PersonMoreLink.vue";
import ui from "../../i18n/contacts-ui";
import SkillLevelDots from "./SkillLevelDots.vue";
import SkillListEditor from "./SkillListEditor.vue";
import ConfirmDialog from "../settings/ConfirmDialog.vue";
import ErrorState from "../settings/ErrorState.vue";
import LoadingSkeleton from "../LoadingSkeleton.vue";
import { errorMessage } from "../../api";

/**
 * The person part of the one person dock (plan §4.3; ContentDetail under the contact's card): E-mail · Telefon · Kopírovat e-mail, „Shoda
 * s dotazem“ when a search opened it (the topic, the level dots and the product, a related topic or product and its similarity, the note,
 * when it was updated, the pages of the topic the person wrote or is mentioned on), then „Znalosti“: bars by category, inside by score, the
 * topics without a level on one line beneath. „Upravit znalosti“ puts the editor (SkillListEditor) in their place; for another person their
 * visible summary stays above it. No prompt to fill anything in: an empty profile shows the button only (plan §2.2). `more`: „Vše →“ in the
 * heading of Znalosti, to the person page's section (the dock gives it, the page does not). `api` is the gallery's.
 */
const props = withDefaults(defineProps<{ contactId: string; contact: ContactData; match?: PersonMatch | null; edit?: boolean; more?: string;
  api?: Pick<SkillApi, "contact" | "save" | "topics" | "categories" | "rate"> }>(), { match: null, edit: false, more: undefined, api: undefined });
const toaster = useToast();
useTopicCategories(props.api ?? defaultApi);
const skills = ref<ContactSkills | null>(null), failed = ref(false);
const editing = ref(props.edit);
const editor = ref<InstanceType<typeof SkillListEditor>>();
async function load() {
  failed.value = false;
  try { skills.value = await (props.api ?? defaultApi).contact(props.contactId); failed.value = false; }
  catch { failed.value = true; }
}
onMounted(load);
watch(() => props.contactId, () => { skills.value = null; editing.value = props.edit; void load(); });
watch(() => props.edit, value => { if (value) editing.value = true; });
watch(editing, async value => { if (value) { await nextTick(); editor.value?.focus(); } });
const email = computed(() => props.contact.emails?.[0]);
const phone = computed(() => props.contact.phones?.[0]);
const rated = computed(() => (skills.value?.skills ?? []).filter(skill => shownLevel(skill) != null));
const unrated = computed(() => (skills.value?.skills ?? []).filter(skill => shownLevel(skill) == null).map(skillName));
const match = computed(() => props.match?.skill ? props.match : null);
/** The person or a wiki admin (`moderate`) removes a topic others put on the profile, for everyone: a label nobody answers for goes. */
const others = computed(() => (skills.value?.moderate ? [...new Set(skills.value.skills.filter(skill => !skill.mineRecorded).map(skill => skill.name))] : []));
const removing = ref(""), removeBusy = ref(false), removeError = ref("");
async function removeForEveryone() {
  removeBusy.value = true; removeError.value = "";
  try {
    skills.value = await (props.api ?? defaultApi).rate(props.contactId, { topic: removing.value, level: null, everyone: true });
    toaster.success(t.removedEveryone(removing.value)); removing.value = "";
  }
  catch (failure) { removeError.value = errorMessage(failure); }
  finally { removeBusy.value = false; }
}
async function copy() {
  // Success only once the clipboard took it: an insecure origin or a denied permission says so instead.
  try { await navigator.clipboard.writeText(email.value ?? ""); toaster.success(t.emailCopied); }
  catch { toaster.error(t.emailCopyFailed); }
}
</script>

<template>
  <div class="person-knowledge tags-ui" data-person-knowledge>
    <section v-if="email || phone" class="person-knowledge-reach" :aria-label="t.contact">
      <Button v-if="email" as="a" :href="`mailto:${email}`" data-autofocus><AtlasIcon name="mail" :size="15" />{{ t.email }}</Button>
      <Button v-if="phone" as="a" variant="outline" :href="`tel:${phone.replace(/\s+/g, '')}`"><AtlasIcon name="phone" :size="15" />{{ t.phone }}</Button>
      <Button v-if="email" variant="ghost" type="button" @click="copy"><AtlasIcon name="copy" :size="15" />{{ t.copyEmail }}</Button>
    </section>

    <section v-if="match" class="person-knowledge-match" :aria-label="t.match" data-person-match>
      <h3>{{ t.match }}</h3>
      <div class="person-knowledge-match-head">
        <button type="button" class="tag-chip" :data-tone="toneOf(match.skill!.categoryId)" :aria-label="t.openTopic(match.skill!.name)" @click="showTopicDock(match.skill!.tagId)">
          <AtlasIcon name="hash" :size="12" />{{ match.skill!.name }}</button>
        <span v-if="match.skill!.level" role="img" :aria-label="levelLabel(match.skill!.level)" :title="levelLabel(match.skill!.level)"><SkillLevelDots :level="match.skill!.level" :size="8" /></span>
        <span v-if="match.skill!.contextName" class="tag-chip" :title="t.inProduct(match.skill!.contextName)">{{ match.skill!.contextName }}</span>
      </div>
      <ul class="person-knowledge-facts">
        <li v-if="match.relation === 'related' && match.similarity != null"><AtlasIcon name="git-branch" :size="14" />{{ t.relatedTopicTitle(match.skill!.name, similarityText(match.similarity)) }}</li>
        <li v-else-if="match.relation === 'broader'"><AtlasIcon name="git-branch" :size="14" />{{ t.broaderTopicTitle(match.skill!.name) }}</li>
        <li v-else-if="match.relation === 'narrower'"><AtlasIcon name="git-branch" :size="14" />{{ t.narrowerTopic(match.skill!.name) }}</li>
        <li v-if="contextNote(match)"><AtlasIcon name="git-branch" :size="14" />{{ match.contextSimilarity! >= 0.8
          ? t.relatedProductTitle(match.skill!.contextName ?? '', similarityText(match.contextSimilarity!)) : t.otherProductTitle(match.skill!.contextName ?? '') }}</li>
        <li v-if="match.skill!.level == null"><AtlasIcon name="info" :size="14" />{{ t.levelNone }}</li>
        <li v-if="match.skill!.selfNote || match.skill!.myNote"><AtlasIcon name="quote" :size="14" />{{ t.note(match.skill!.selfNote ?? match.skill!.myNote ?? '') }}</li>
        <li v-if="match.skill!.updatedAt"><AtlasIcon name="clock" :size="14" />{{ t.updated(ago(match.skill!.updatedAt)) }}</li>
        <li v-for="page in match.pages" :key="page.pageId"><AtlasIcon name="page" :size="14" />
          <span><a :href="pageLink(page.pageId)"><InlineMarkdown :text="page.title" /></a> <span class="person-knowledge-muted">· {{ page.spaceName }}</span></span></li>
      </ul>
    </section>

    <section class="person-knowledge-skills" :aria-label="t.knowledge" data-person-skills>
      <div class="person-knowledge-heading"><h3>{{ t.knowledge }}</h3><PersonMoreLink v-if="more" :href="more" :label="ui.more.knowledge" /></div>
      <ErrorState v-if="failed" :title="t.loadFailed" @retry="load" />
      <LoadingSkeleton v-else-if="!skills" :rows="2" :label="t.loading" />
      <template v-else>
        <div v-if="!editing || !skills.self" class="atlas-view-enter">
          <SkillBars v-if="rated.length" :skills="rated" :name="skills.name" />
          <p v-if="unrated.length" class="person-knowledge-muted person-knowledge-unrated">{{ t.unrated(unrated.join(" · ")) }}</p>
        </div>
        <SkillListEditor v-if="editing" ref="editor" class="atlas-view-enter" :skills="skills" :api="api" @saved="skills = $event; editing = false" @close="editing = false" />
        <div v-if="editing && others.length" class="person-knowledge-others" data-skill-others>
          <span class="person-knowledge-muted">{{ t.othersTitle }}</span>
          <button v-for="topic in others" :key="topic" type="button" class="tag-chip" :aria-label="t.removeEveryone(topic)" :title="t.removeEveryone(topic)" @click="removing = topic">
            {{ topic }}<AtlasIcon name="close" :size="12" />
          </button>
        </div>
        <Button v-else-if="!editing" variant="outline" size="sm" type="button" class="person-knowledge-edit" data-skill-edit @click="editing = true"><AtlasIcon name="pencil" :size="14" />{{ t.edit }}</Button>
      </template>
    </section>
    <ConfirmDialog :open="!!removing" :title="t.removeEveryoneTitle" :confirm-label="t.removeEveryoneTitle" confirm-icon="trash" :busy="removeBusy" :error="removeError"
      @confirm="removeForEveryone" @cancel="removing = ''">
      <p>{{ t.removeEveryoneConfirm(removing) }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.person-knowledge { display: grid; gap: 18px; min-width: 0; }
.person-knowledge h3 { margin: 0 0 8px; color: var(--muted); font-size: 12px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; }
.person-knowledge-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.person-knowledge-heading h3 { margin: 0; }
.person-knowledge-reach { display: flex; flex-wrap: wrap; gap: 8px; }
.person-knowledge-reach a { text-decoration: none; }
.person-knowledge-match { display: grid; gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface);
  box-shadow: var(--refresh-card-shadow); animation: st-rise-in var(--atlas-motion-slow) var(--atlas-ease-out); }
.person-knowledge-match h3 { margin: 0; }
.person-knowledge-match-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.person-knowledge-match-head button.tag-chip { cursor: pointer; }
.person-knowledge-facts { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
.person-knowledge-facts li { display: flex; align-items: flex-start; gap: 8px; min-width: 0; overflow-wrap: anywhere; }
.person-knowledge-facts li > :first-child { flex: none; margin-top: 3px; color: var(--muted); }
.person-knowledge-muted { margin: 0; color: var(--muted); font-size: 12.5px; }
.person-knowledge-unrated { margin-top: 8px; }
.person-knowledge-edit { justify-self: start; margin-top: 8px; }
.person-knowledge-others { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 12px; }
.person-knowledge-others .tag-chip { cursor: pointer; }
</style>
