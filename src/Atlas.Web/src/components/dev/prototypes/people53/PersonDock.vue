<script setup lang="ts">
import { computed, ref } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import ContactCard from "../../../contacts/ContactCard.vue";
import SkillBars from "../../../contacts/SkillBars.vue";
import SkillLevelDots from "../../../contacts/SkillLevelDots.vue";
import { Button } from "../../../ui/button";
import { useToast } from "../../../../composables/useToast";
import { LEVELS, LEVEL_HINTS, ago, candidates, confirmers, contactSkills, person, topic, workplaces } from "./data";
import { toneOf } from "./tones";

/** A person in the dock (WorkspaceSidePanel): who it is, why they match the question, how to reach them, then what else they know
 *  and where they work. The same panel from the palette, a page, a space, the people screen and the assistant (plan § 3.6). */
const props = defineProps<{ personId: string; topicId?: string }>();
const emit = defineEmits<{ page: [pageId: string]; space: [spaceId: string]; topic: [topicId: string] }>();
const toaster = useToast();
const p = computed(() => person(props.personId));
const match = computed(() => (props.topicId ? candidates(props.topicId).find(x => x.person.id === props.personId) : undefined));
const email = computed(() => p.value.contact.emails?.[0]);
const phone = computed(() => p.value.contact.phones?.[0]);
const endorsed = ref(false);
function copy() {
  void navigator.clipboard?.writeText(email.value ?? "").catch(() => undefined);
  toaster.success(`E-mail ${email.value} zkopírován`);
}
function endorse() {
  endorsed.value = !endorsed.value;
  if (endorsed.value) toaster.success(`Potvrdili jste: ${p.value.contact.name} umí ${topic(props.topicId!).name}`, { undo: () => { endorsed.value = false; } });
}
</script>

<template>
  <div class="p53-person">
    <section class="p53-person-card"><ContactCard :contact="p.contact" /></section>
    <section class="p53-person-reach" aria-label="Kontaktovat">
      <Button v-if="email" as="a" :href="`mailto:${email}`" data-autofocus><AtlasIcon name="mail" :size="15" />Napsat e-mail</Button>
      <Button v-if="phone" as="a" variant="outline" :href="`tel:${phone.replace(/\s+/g, '')}`"><AtlasIcon name="phone" :size="15" />Zavolat</Button>
      <Button v-if="email" variant="ghost" @click="copy"><AtlasIcon name="copy" :size="15" />Kopírovat e-mail</Button>
    </section>

    <section v-if="match" class="p53-person-why tags-ui" :aria-label="`Proč ${p.contact.name}`">
      <h3>Proč právě {{ p.contact.name.split(' ')[0] }}</h3>
      <div class="p53-why-head" :data-tone="toneOf(match.topic.category)">
        <span class="tag-chip" :data-tone="toneOf(match.topic.category)"><AtlasIcon name="hash" :size="12" />{{ match.topic.name }}</span>
        <template v-if="match.skill"><SkillLevelDots :level="match.skill.level" :size="8" /><strong>{{ match.skill.level }}/5 · {{ LEVELS[match.skill.level - 1] }}</strong><span class="p53-muted">{{ LEVEL_HINTS[match.skill.level - 1] }}</span></template>
        <span v-else class="p53-muted">bez hodnocení, pracoval/a na tom</span>
      </div>
      <ul class="p53-why-list">
        <li v-if="match.via"><AtlasIcon name="git-branch" :size="14" />umí to přes užší téma <strong>{{ match.via.name }}</strong></li>
        <li v-if="match.skill"><AtlasIcon name="users" :size="14" />{{ confirmers(match.skill) + (endorsed ? 1 : 0) ? `potvrdilo ${match.skill.peers >= 3 ? 'nejméně ' : ''}${confirmers(match.skill) + (endorsed ? 1 : 0)} kolegů` : 'zatím nikdo nepotvrdil' }}<template v-if="match.skill.signed"> · doporučuje {{ match.skill.signed }}</template><template v-if="endorsed"> · i vy</template></li>
        <li v-if="match.skill?.note"><AtlasIcon name="quote" :size="14" />„{{ match.skill.note }}“</li>
        <li v-if="match.skill"><AtlasIcon name="clock" :size="14" />hodnocení aktualizováno {{ ago(match.skill.months) }}</li>
        <li v-for="pg in match.pages" :key="pg.id"><AtlasIcon name="page" :size="14" /><span>{{ pg.authors.includes(personId) ? 'psal/a' : 'zmíněn/a ve' }} <button type="button" class="p53-link" @click="emit('page', pg.id)">{{ pg.title }}</button> <span class="p53-muted">· {{ pg.changed }}</span></span></li>
      </ul>
      <Button v-if="match.skill" variant="outline" size="sm" :aria-pressed="endorsed" @click="endorse"><AtlasIcon :name="endorsed ? 'check' : 'thumbs-up'" :size="14" />{{ endorsed ? 'Potvrzeno' : `Potvrdit, že umí ${match.topic.name}` }}</Button>
    </section>

    <section v-if="workplaces(personId).length" class="p53-person-where" aria-label="Kde působí">
      <h3>Kde působí</h3>
      <ul>
        <li v-for="w in workplaces(personId)" :key="w.space.id">
          <button type="button" class="p53-space" @click="emit('space', w.space.id)"><span class="space-icon" :data-color="w.space.color"><AtlasIcon :name="w.space.icon" :size="13" /></span>{{ w.space.name }}</button>
          <span class="p53-muted">{{ w.pages.length }} {{ w.pages.length === 1 ? 'stránka' : w.pages.length < 5 ? 'stránky' : 'stránek' }}</span>
        </li>
      </ul>
    </section>

    <section class="p53-person-skills" aria-label="Umí">
      <h3>Umí</h3>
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
.p53-person-where ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.p53-person-where li { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; }
.p53-space { display: inline-flex; align-items: center; gap: 8px; padding: 3px 6px; border: 0; border-radius: 7px; background: none; color: var(--text); font-weight: 600; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .p53-space:hover { background: var(--state-hover-bg); } }
.p53-space .space-icon { width: 22px; height: 22px; border-radius: 6px; }
.p53-muted { color: var(--muted); font-size: 12.5px; }
.p53-link { padding: 0; border: 0; background: none; color: var(--accent); text-align: left; }
@media (hover: hover) and (pointer: fine) { .p53-link:hover { text-decoration: underline; text-underline-offset: 3px; } }
</style>
