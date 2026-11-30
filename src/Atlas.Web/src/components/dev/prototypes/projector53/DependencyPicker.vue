<script setup lang="ts">
import { createSuggestionList } from "@atlas/markdown/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AtlasIcon from "../../../AtlasIcon.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import { stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import { byKey, dependentsOf, linkCycle, type Direction, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3: one picker for both directions of a dependency. „Závisí na“ writes the key into this requirement's line, „Blokuje“
 * into the other one's; both are read back on both sides. `panel` lists what is linked (with removal) above the search, for variant B
 * where the document shows only a chip. A link that would close a circle is refused with the circle named.
 */
const props = defineProps<{ item: ProtoRequirement; items: readonly ProtoRequirement[]; panel?: boolean; direction?: Direction }>();
const emit = defineEmits<{ link: [to: string, direction: Direction]; create: [title: string, direction: Direction]; unlink: [holder: string, target: string]; close: [] }>();

const direction = ref<Direction>(props.direction ?? "requires");
const query = ref("");
const refused = ref("");
const input = ref<HTMLInputElement>();
const host = ref<HTMLElement>();
const directions = [{ value: "requires", label: "Závisí na", icon: "arrow-down" }, { value: "blocks", label: "Blokuje", icon: "arrow-up" }];

const keyed = computed(() => byKey(props.items));
const requires = computed(() => props.item.requires.flatMap(key => keyed.value.get(key) ?? []));
const blocks = computed(() => dependentsOf(props.items, props.item.key));
const linked = computed(() => new Set(direction.value === "requires" ? props.item.requires : blocks.value.map(other => other.key)));
const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("cs");
const candidates = computed(() => {
  const words = fold(query.value).split(/\s+/).filter(Boolean);
  return props.items.filter(other => other.key !== props.item.key && !linked.value.has(other.key) && !other.obstacle)
    .filter(other => words.every(word => fold(`${other.title} ${other.key} ${other.section}`).includes(word)));
});

const list = createSuggestionList({ document, label: "Požadavky", emptyText: "Žádný požadavek neodpovídá", onSelect: key => pick(key) });
function show() {
  const typed = query.value.trim(), known = props.items.some(other => fold(other.title) === fold(typed));
  list.update([...candidates.value.map(other => ({ id: other.key, title: other.title, description: `${other.section} · ${requirementStateLabel(other.state)}`, icon: `svg:${stateIcons[other.state]}` })),
    ...(typed && !known ? [{ id: "\u0000new", title: `Nový požadavek „${typed}“`, description: "Založí se v této sekci jako neřešený", icon: "svg:plus" }] : [])]);
}
function pick(key: string) {
  if (key === "\u0000new") { emit("create", query.value.trim(), direction.value); query.value = ""; if (!props.panel) emit("close"); return; }
  const circle = linkCycle(props.items, props.item.key, key, direction.value);
  if (circle) { refused.value = `Nelze: vznikl by kruh ${circle.join(" → ")}.`; return; }
  refused.value = "";
  emit("link", key, direction.value);
  query.value = "";
  if (!props.panel) emit("close");
}
function onKeydown(event: KeyboardEvent) {
  if (["ArrowDown", "ArrowUp", "Enter"].includes(event.key) && list.onKeyDown(event)) event.preventDefault();
}
watch([candidates, direction], () => { refused.value = ""; show(); });
onMounted(() => { host.value?.append(list.element); show(); input.value?.focus(); });
onBeforeUnmount(() => list.destroy());
</script>

<template>
  <div class="proto-deps" data-proto-dependency-picker>
    <template v-if="panel">
      <section v-for="group in [{ id: 'requires', label: 'Závisí na', rows: requires }, { id: 'blocks', label: 'Blokuje', rows: blocks }]" :key="group.id" class="proto-deps-group">
        <h4>{{ group.label }} <span>{{ group.rows.length }}</span></h4>
        <p v-if="!group.rows.length" class="proto-deps-empty">{{ group.id === 'requires' ? 'Na ničem nezávisí.' : 'Nic neblokuje.' }}</p>
        <ul v-else>
          <li v-for="other in group.rows" :key="other.key">
            <AtlasIcon :name="stateIcons[other.state]" :size="14" :data-tone="other.state" />
            <span class="proto-deps-title" :title="other.title">{{ other.title }}</span>
            <button type="button" class="proto-icon-button" :aria-label="`Odebrat: ${other.title}`" title="Odebrat"
              @click="group.id === 'requires' ? emit('unlink', item.key, other.key) : emit('unlink', other.key, item.key)">
              <AtlasIcon name="x" :size="14" />
            </button>
          </li>
        </ul>
      </section>
      <hr />
    </template>
    <OptionPills v-model="direction" :options="directions" label="Směr závislosti" segmented />
    <p class="proto-deps-hint">{{ direction === 'requires' ? `„${item.title}“ nelze dokončit, dokud není hotový vybraný požadavek.` : `Vybraný požadavek nelze dokončit, dokud není hotové „${item.title}“.` }}</p>
    <input ref="input" v-model="query" class="md-input" placeholder="Hledat požadavek" aria-label="Hledat požadavek" @keydown="onKeydown" />
    <p v-if="refused" class="proto-deps-refused" role="alert">{{ refused }}</p>
    <div ref="host" class="proto-deps-list" />
  </div>
</template>

<style scoped>
.proto-deps { display: grid; gap: 10px; width: min(22rem, calc(100vw - 48px)); }
.proto-deps-group h4 { display: flex; gap: 6px; margin: 0 0 4px; font-size: 12px; font-weight: 600; color: var(--text-dim, var(--muted)); }
.proto-deps-group h4 span { font-weight: 400; }
.proto-deps-group ul { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.proto-deps-group li { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 2px 0 6px; border-radius: 6px; }
@media (hover: hover) and (pointer: fine) { .proto-deps-group li:hover { background: var(--bg-3, color-mix(in srgb, var(--text) 6%, transparent)); } }
.proto-deps-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.proto-deps-empty, .proto-deps-hint { margin: 0; font-size: 12px; color: var(--text-dim, var(--muted)); }
.proto-deps-refused { margin: 0; font-size: 12px; color: var(--error, #c53030); }
.proto-deps hr { margin: 2px 0; border: 0; border-top: 1px solid var(--line); }
.proto-deps-list :deep(.md-suggestion-list) { position: static; width: auto; max-width: none; max-height: 240px; box-shadow: none; }
[data-tone="done"] { color: var(--rq-tone-done); }
[data-tone="in_progress"] { color: var(--rq-tone-in_progress); }
[data-tone="waiting_for_input"] { color: var(--rq-tone-waiting_for_input); }
[data-tone="blocked"] { color: var(--rq-tone-blocked); }
.proto-icon-button { display: inline-grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: var(--text-dim, var(--muted)); cursor: pointer; }
@media (hover: hover) and (pointer: fine) { .proto-icon-button:hover { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); } }
.proto-icon-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-icon-button:active { scale: var(--atlas-press); }
</style>
