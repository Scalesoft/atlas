<script setup lang="ts">
import { computed, ref } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import ContactCard from "../../../contacts/ContactCard.vue";
import SkillBars from "../../../contacts/SkillBars.vue";
import SkillLevelDots from "../../../contacts/SkillLevelDots.vue";
import { Button } from "../../../ui/button";
import { useToast } from "../../../../composables/useToast";
import { ago, candidates, confirmers, contactSkills, levelLabel, person, similarityText, topic } from "./data";
import { toneOf } from "./tones";

/** A person in the dock (WorkspaceSidePanel): contact, how they match the searched topic, then their knowledge by category. */
const props = defineProps<{ personId: string; topicId?: string; contextId?: string }>();
const emit = defineEmits<{ page: [pageId: string] }>();
const toaster = useToast();
const p = computed(() => person(props.personId));
const match = computed(() => (props.topicId ? candidates(props.topicId, { context: props.contextId }).find(x => x.person.id === props.personId) : undefined));
const email = computed(() => p.value.contact.emails?.[0]);
const phone = computed(() => p.value.contact.phones?.[0]);
const endorsed = ref(false);
async function copy() {
  // Success only once the clipboard took it: an insecure origin or a denied permission says so instead.
  try { await navigator.clipboard.writeText(email.value ?? ""); toaster.success("E-mail zkopírován"); }
  catch { toaster.error("E-mail se nepodařilo zkopírovat"); }
}
function endorse() {
  endorsed.value = !endorsed.value;
  // Both directions are reversible, so both get „Zpět“ (ux-concepts: Notification).
  if (endorsed.value) toaster.success(`Znalost potvrzena: ${p.value.contact.name} – ${topic(props.topicId!).name}${match.value?.context ? ` v produktu ${match.value.context.topic.name}` : ""}`, { undo: () => { endorsed.value = false; } });
  else toaster.success("Potvrzení znalosti odebráno", { undo: () => { endorsed.value = true; } });
}
</script>

<template>
  <div class="p53-person atlas-view-enter">
    <section class="p53-person-card"><ContactCard :contact="p.contact" /></section>
    <section class="p53-person-reach" aria-label="Kontakt">
      <Button v-if="email" as="a" :href="`mailto:${email}`" data-autofocus><AtlasIcon name="mail" :size="15" />E-mail</Button>
      <Button v-if="phone" as="a" variant="outline" :href="`tel:${phone.replace(/\s+/g, '')}`"><AtlasIcon name="phone" :size="15" />Telefon</Button>
      <Button v-if="email" variant="ghost" @click="copy"><AtlasIcon name="copy" :size="15" />Kopírovat e-mail</Button>
    </section>

    <section v-if="match" class="p53-person-why tags-ui" aria-label="Shoda s dotazem">
      <h3>Shoda s dotazem</h3>
      <div class="p53-why-head" :data-tone="toneOf(match.topic.category)">
        <span class="tag-chip" :data-tone="toneOf(match.topic.category)"><AtlasIcon name="hash" :size="12" />{{ match.topic.name }}</span>
        <span role="img" :aria-label="levelLabel(match.skill.level)" :title="levelLabel(match.skill.level)"><SkillLevelDots :level="match.skill.level" :size="8" /></span>
        <span v-if="match.context" class="tag-chip" :data-tone="toneOf(match.context.topic.category)" :title="`Znalost v produktu: ${match.context.topic.name}`">{{ match.context.topic.name }}</span>
        <span v-if="match.related" class="p53-muted">{{ match.related.broader ? `Širší téma: ${match.related.topic.name}` : `Příbuzné téma: ${match.related.topic.name} (${similarityText(match.related.similarity)})` }}</span>
      </div>
      <ul class="p53-why-list">
        <li v-if="match.context && match.context.similarity < 1"><AtlasIcon name="git-branch" :size="14" />{{ match.context.similarity >= 0.8 ? `Příbuzný produkt: ${match.context.topic.name} (${similarityText(match.context.similarity)})` : `Jiný produkt: ${match.context.topic.name}` }}</li>
        <li v-if="match.via"><AtlasIcon name="git-branch" :size="14" />Užší téma: {{ match.via.name }}</li>
        <li><AtlasIcon name="users" :size="14" />{{ confirmers(match.skill) + (endorsed ? 1 : 0) ? `Potvrzení: ${confirmers(match.skill) + (endorsed ? 1 : 0)}${match.skill.peers >= 3 ? '+' : ''}` : 'Bez potvrzení' }}<template v-if="match.skill.signed"> · Doporučení: {{ match.skill.signed }}</template></li>
        <li v-if="match.skill?.note"><AtlasIcon name="quote" :size="14" />Poznámka: {{ match.skill.note }}</li>
        <li><AtlasIcon name="clock" :size="14" />Aktualizováno {{ ago(match.skill.months) }}</li>
        <li v-for="pg in match.pages" :key="pg.id"><AtlasIcon name="page" :size="14" /><span>{{ pg.authors.includes(personId) ? 'Autor:' : 'Zmínka:' }} <button type="button" class="p53-link" @click="emit('page', pg.id)">{{ pg.title }}</button> <span class="p53-muted">· {{ pg.changed }}</span></span></li>
      </ul>
      <Button variant="outline" size="sm" :aria-pressed="endorsed" @click="endorse"><AtlasIcon :name="endorsed ? 'check' : 'thumbs-up'" :size="14" />{{ endorsed ? 'Znalost potvrzena' : 'Potvrdit znalost' }}</Button>
    </section>

    <section class="p53-person-skills" aria-label="Znalosti">
      <h3>Znalosti</h3>
      <SkillBars :skills="contactSkills(p)" :name="p.contact.name" />
    </section>
  </div>
</template>

<style scoped>
.p53-person { display: grid; gap: 18px; padding: 14px 16px 24px; }
.p53-person h3 { margin: 0 0 8px; font-size: 12px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.p53-person-reach { display: flex; flex-wrap: wrap; gap: 8px; }
.p53-person-reach a { text-decoration: none; }
.p53-person-why { display: grid; gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.p53-person-why h3 { margin: 0; }
.p53-person-why > .p53-why-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.p53-why-list { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
.p53-why-list li { display: flex; align-items: flex-start; gap: 8px; }
.p53-why-list li > :first-child { margin-top: 3px; flex: none; color: var(--muted); }
.p53-person-why > [data-slot="button"] { justify-self: start; }
.p53-muted { color: var(--muted); font-size: 12.5px; }
.p53-link { padding: 0; border: 0; background: none; color: var(--accent); text-align: left; }
@media (hover: hover) and (pointer: fine) { .p53-link:hover { text-decoration: underline; text-underline-offset: 3px; } }
</style>
