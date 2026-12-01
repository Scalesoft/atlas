<script setup lang="ts">
import { computed, ref } from "vue";
import { themedUserColor } from "../../../live/collaboratorColors";
import t from "../../../i18n/components-release";
import { typeText, useDemoLoop } from "./demoClock";

// Znalosti (5.3): a topic typed into the search finds people, in the group „Znalosti · téma“. They rise one after another with their
// level (1–5 dots), the best one lights up and the person dock slides in at the side with what else they know and their e-mail.
const d = t.demos.people;
const colors = computed(() => ["00000004", "00000007", "0000000a"].map((id) => themedUserColor(id)));
const root = ref<HTMLElement>();
const query = ref(""), shown = ref(0), lit = ref(false), open = ref(false);

useDemoLoop(root, (at) => {
  at(0, () => { query.value = ""; shown.value = 0; lit.value = false; open.value = false; });
  const typed = typeText(at, 300, d.question, (value) => { query.value = value; }, 55);
  d.people.forEach((_, index) => at(typed + 250 + index * 140, () => { shown.value = index + 1; }));
  at(typed + 1300, () => { lit.value = true; });
  at(typed + 1800, () => { open.value = true; });
  at(typed + 5200, () => { open.value = false; lit.value = false; });
  return typed + 6000;
}, () => { query.value = d.question; shown.value = d.people.length; lit.value = true; open.value = true; });
</script>

<template>
  <div ref="root" class="release-demo demo-people" aria-hidden="true">
    <p class="demo-people-ask"><span>⌕</span>{{ query }}<i class="demo-people-caret" /></p>
    <small class="demo-people-group" :class="{ 'is-shown': shown > 0 }">{{ d.group }}</small>
    <ol class="demo-people-rows">
      <li v-for="(person, index) in d.people" :key="person.name" class="demo-people-row" :class="{ 'is-shown': index < shown, 'is-lit': lit && index === 0 }">
        <span class="demo-people-avatar" :style="{ background: colors[index] }">{{ person.name.slice(0, 1) }}</span>
        <span class="demo-people-name">{{ person.name }}<small>{{ person.role }}</small></span>
        <span class="demo-people-level" :title="d.levels[person.level - 1]"><i v-for="dot in 5" :key="dot" :class="{ 'is-on': index < shown && dot <= person.level }" :style="{ '--dot': dot }" /></span>
      </li>
    </ol>
    <aside class="demo-people-dock" :class="{ 'is-open': open }">
      <span class="demo-people-avatar is-large" :style="{ background: colors[0] }">{{ d.people[0]!.name.slice(0, 1) }}</span>
      <b>{{ d.people[0]!.name }}</b>
      <small>{{ d.topics }}</small>
      <span class="demo-people-write">{{ d.write }}</span>
    </aside>
  </div>
</template>

<style scoped>
.demo-people { position: relative; display: grid; grid-template-rows: auto auto 1fr; gap: 6px; height: 100%; padding: 10px 12px; overflow: hidden; font-size: 12px; }
.demo-people-ask {
  display: flex; align-items: center; gap: 6px; width: min(100%, 230px); min-height: 24px; margin: 0; padding: 2px 10px; border: 1px solid var(--line);
  border-radius: 999px; background: var(--surface); font-weight: 600; white-space: nowrap;
}
.demo-people-ask > span { color: var(--muted); }
.demo-people-caret { width: 1.5px; height: 13px; margin-left: -4px; background: var(--accent); }
.demo-people-group {
  padding-inline: 8px; color: var(--muted); font-size: 10.5px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase;
  opacity: 0; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-people-group.is-shown { opacity: 1; }
.demo-people-rows { display: grid; align-content: start; gap: 4px; margin: 0; padding: 0; list-style: none; }
.demo-people-row {
  display: grid; grid-template-columns: auto auto auto; justify-content: start; align-items: center; gap: 8px; width: fit-content; max-width: 100%; padding: 3px 8px; border-radius: 8px;
  opacity: 0; translate: 0 var(--atlas-rise, 8px);
  transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out), background-color var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-people-row.is-shown { opacity: 1; translate: none; }
.demo-people-row.is-lit { background: color-mix(in srgb, var(--accent) 10%, transparent); }
.demo-people-avatar { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; color: #fff; font-size: 11px; font-weight: 700; }
.demo-people-avatar.is-large { width: 34px; height: 34px; font-size: 15px; }
.demo-people-name { display: flex; align-items: baseline; gap: 6px; min-width: 0; overflow: hidden; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; }
.demo-people-name small { color: var(--muted); font-weight: 400; }
.demo-people-level { display: flex; gap: 2px; }
.demo-people-level i {
  width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, var(--text) 10%, transparent);
  transition: background-color var(--atlas-motion-slow) var(--atlas-ease-out) calc(var(--dot) * var(--atlas-motion-fast));
}
.demo-people-level i.is-on { background: var(--accent); }
/* The profile docks at the right edge, as the person's panel beside the results. */
.demo-people-dock {
  position: absolute; top: 8px; right: 8px; bottom: 8px; display: grid; align-content: start; justify-items: start; gap: 4px; width: 128px; padding: 10px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--surface); box-shadow: var(--refresh-card-shadow-hover, 0 6px 18px rgb(0 0 0 / .08));
  opacity: 0; translate: 24px 0; transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out);
}
.demo-people-dock.is-open { opacity: 1; translate: none; }
.demo-people-dock b { max-width: 100%; overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.demo-people-dock small { color: var(--muted); font-size: 10.5px; line-height: 1.3; }
.demo-people-write { margin-top: 2px; padding: 2px 9px; border-radius: 7px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 600; }
</style>
