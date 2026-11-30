<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from "vue";
import { historyStampText } from "@atlas/markdown/core";
import AtlasIcon from "../../../AtlasIcon.vue";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { directionIcons, stateIcons } from "../../../../projector/requirementLook";
import { requirementStateLabel } from "../../../../projector/requirementSummary";
import { requirementStates, type RequirementState } from "../../../../projector/requirementTypes";
import { toggleState } from "../../../../projector/requirementModel";
import RequirementStateMenu from "../../../../projector/RequirementStateMenu.vue";
import BlockerForm from "./BlockerForm.vue";
import BlockerLine from "./BlockerLine.vue";
import DependencyLine from "./DependencyLine.vue";
import NoteLines from "./NoteLines.vue";
import PartyLine from "./PartyLine.vue";
import InlineReveal from "../../../settings/InlineReveal.vue";
import {
  addObstacle, awaitedOf, block, byKey, dependentsOf, link, linkNew, obstaclesOf, unblock, unlink, type Blocker, type Direction, type ProtoRequirement,
} from "./data";

/**
 * Prototype 5.3: a requirement as the page shows it, a special heading (round checkbox, title, the editor's quiet chips, at the line's
 * end the state pill, „+“ and the fold chevron) with only what is written under it: lines with a drawn label, then the notes. The page's
 * Detail decides the density: M shows the lines, S folds every requirement to its heading and its chips open the same lines in a panel.
 * - dependencies: „Závisí na“ and „Blokuje“ written like tags (DependencyLine.vue).
 * - blocker „line“: „Blokováno: kdo — co · od“ (BlockerLine.vue); „obstacle“: the obstacle is a nested requirement.
 * - who „today“: the party chip and a note „Kdo: …“ that is only text; „proposal“: the line „Kdo“ (PartyLine.vue).
 * Notes are paragraphs written in place (NoteLines.vue); „+“ adds what is not there yet.
 */
const props = defineProps<{
  item: ProtoRequirement; items: readonly ProtoRequirement[]; editable: boolean; today: string;
  interaction: "dependencies" | "blocker" | "who"; variant: string; detail: "m" | "s"; flash?: boolean;
}>();
const emit = defineEmits<{ change: [items: ProtoRequirement[]]; jump: [key: string]; created: [key: string] }>();

const open = reactive({ add: false, deps: false, depsAdd: false, depsBlocks: false, state: false, blocker: false, party: false });
const stateStep = ref<"rows" | "blocker">("rows");
const keyed = computed(() => byKey(props.items));
const requires = computed(() => props.item.requires.flatMap(key => keyed.value.get(key) ?? []).filter(other => !other.obstacle));
const dependents = computed(() => dependentsOf(props.items, props.item.key));
const awaited = computed(() => awaitedOf(props.items, props.item).filter(other => !other.obstacle));
const blockedAwaited = computed(() => awaited.value.find(other => other.state === "blocked" || obstaclesOf(props.items, other).length));
const obstacles = computed(() => obstaclesOf(props.items, props.item));
const done = computed(() => props.item.state === "done");
const tinted = computed(() => ["blocked", "waiting_for_input", "in_progress"].includes(props.item.state) || obstacles.value.length > 0);
const shownState = computed<RequirementState>(() => obstacles.value.length ? "blocked" : props.item.state);
// The page's Detail (as the product's slider): S folds every requirement to its heading line, M opens it; the chevron folds one on its
// own and the slider resets those. Folded, the dependencies are the chip with its panel; open, the lines under the heading.
const folded = ref(props.detail === "s");
watch(() => props.detail, detail => { folded.value = detail === "s"; });
// Dependencies A: an empty line shows once asked for (the quiet chip), and goes again when left empty.
const showLine = reactive({ requires: false, blocks: false });
const focusLine = ref<"" | Direction>("");
function askLine(direction: Direction) { showLine[direction] = true; focusLine.value = direction; }
function leftLine(direction: Direction) { showLine[direction] = false; focusLine.value = ""; }
// Blocker A: the line takes the keys when „blokováno“ was just chosen or its chip clicked.
const blockerFocus = ref(false);
function focusBlocker() { document.getElementById(`proto-rq-${props.item.key}`)?.querySelector<HTMLInputElement>(".proto-blocker-line input")?.focus(); }

const kindWord = { internal: "kdo", inbound: "od", outbound: "pro" } as const;
const fieldWord = { internal: "Kdo", inbound: "Od koho", outbound: "Komu" } as const;
const date = (iso: string) => historyStampText({ date: iso });
const shortDate = (iso: string) => date(iso).replace(/ \d{4}$/, "");

const change = (next: ProtoRequirement[]) => emit("change", next);
const onLink = (to: string, direction: Direction) => change(link(props.items, props.item.key, to, direction));
function onCreate(title: string, direction: Direction) {
  const next = linkNew(props.items, props.item.key, title, direction), made = next.find(other => !props.items.some(old => old.key === other.key));
  change(next);
  if (made) emit("created", made.key);
}
const onUnlink = (holder: string, target: string) => change(unlink(props.items, holder, target));
// The checkbox as the product's (requirementHeadingView.ts): the round check toggles hotovo ↔ the state it had (toggleState, the same
// rule), with unfinished prerequisites it asks first in the state menu („Ještě chybí N prerekvizit — označit přesto?“), and it plays
// the product's tick (motion.css atlas-check-*) once on the redrawn box.
const previous = ref<{ state: RequirementState; date: string }>();
const toggled = ref<"" | "done" | "undone">("");
let toggledTimer: ReturnType<typeof setTimeout> | undefined;
const missing = computed(() => awaitedOf(props.items, props.item).length);
const askDone = ref(false);
function setState(state: RequirementState) {
  const before = props.item.state;
  change(props.items.map(other => other.key !== props.item.key ? other : state === "blocked" ? { ...other, state } : (({ blocker: _b, ...rest }) => ({ ...rest, state }))(other)));
  if ((state === "done") !== (before === "done")) {
    toggled.value = state === "done" ? "done" : "undone";
    clearTimeout(toggledTimer);
    toggledTimer = setTimeout(() => { toggled.value = ""; }, 600);
  }
}
function toggleDone() {
  if (!props.editable) return;
  if (!done.value && missing.value) { askDone.value = true; stateStep.value = "rows"; open.state = true; return; }
  const { next, previous: before } = toggleState({ state: props.item.state, date: "" }, "done", props.today, previous.value);
  previous.value = before;
  // The blocker stays with a requirement checked off from „blokováno“, so unchecking brings the line back.
  change(props.items.map(other => other.key === props.item.key ? { ...other, state: next.state } : other));
  toggled.value = next.state === "done" ? "done" : "undone";
  clearTimeout(toggledTimer);
  toggledTimer = setTimeout(() => { toggled.value = ""; }, 600);
}
function pickState(state: RequirementState) {
  if (state === "done" && !done.value) previous.value = { state: props.item.state, date: "" };
  // „blokováno“ starts the blocker's line and puts the keys into its „kdo“: under the heading in M, in the chip's panel in S.
  if (state === "blocked" && props.interaction === "blocker" && props.variant === "line") {
    change(block(props.items, props.item.key, props.item.blocker ?? { who: "", whoContactId: "", reason: "", since: props.today }));
    open.state = false;
    if (folded.value) setTimeout(() => { open.blocker = true; }, 0); else blockerFocus.value = true;
    return;
  }
  setState(state);
  open.state = false;
}
// RequirementStateMenu closes itself after a pick; a pick that went on to the blocker's fields keeps the popover open.
function closeStateMenu() { if (stateStep.value === "rows") open.state = false; }
const onBlock = (blocker: Blocker) => change(block(props.items, props.item.key, blocker));
const onUnblock = () => change(unblock(props.items, props.item.key));
const onObstacle = (title: string, who: string, whoContactId: string) => change(addObstacle(props.items, props.item.key, title, who, whoContactId));
function openState(value: boolean) { open.state = value; if (value) stateStep.value = "rows"; else askDone.value = false; }

// „Kdo“ of the proposal: the line saves the party; an empty line shows once asked for (the quiet chip) and goes again when left empty.
const saveParty = (party: string, partyContactId: string) => change(props.items.map(other => other.key === props.item.key ? { ...other, party, partyContactId } : other));
const showParty = ref(false), partyFocus = ref(false);
function askParty() { showParty.value = true; partyFocus.value = true; }
function leftParty() { showParty.value = false; partyFocus.value = false; }
// Notes, written under the heading. Today's „Kdo:“ of the who page is drawn as it is now (a bold word in plain text) instead.
const ownNotes = computed(() => !props.item.obstacle && !(props.interaction === "who" && props.variant === "today"));
const noteLines = ref<InstanceType<typeof NoteLines>>();
// The „+“ menu: what is not under the heading yet, in the order of the lines.
const addRows = computed(() => [
  ...(props.interaction === "who" && props.variant === "proposal" && !props.item.party && !showParty.value
    ? [{ key: "party", label: fieldWord[props.item.direction], icon: directionIcons[props.item.direction], run: askParty }] : []),
  ...(props.interaction === "dependencies" && !requires.value.length && !showLine.requires ? [{ key: "requires", label: "Závisí na", icon: "link", run: () => askLine("requires") }] : []),
  ...(props.interaction === "dependencies" && !dependents.value.length && !showLine.blocks ? [{ key: "blocks", label: "Blokuje", icon: "link", run: () => askLine("blocks") }] : []),
  ...(ownNotes.value ? [{ key: "note", label: "Poznámka", icon: "type", run: () => { void nextTick(() => noteLines.value?.add()); } }] : []),
]);
// ↑/↓ walk the menu's rows (Tab and Enter as buttons do).
function menuKeys(event: KeyboardEvent) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const rows = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=menuitem]")], at = rows.indexOf(document.activeElement as HTMLElement);
  rows[(at + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
}
const saveNotes = (notes: string[]) => change(props.items.map(other => other.key === props.item.key ? { ...other, notes } : other));
// As the product's (headingFoldPlugin.ts): the chevron only on a heading with something under it to fold.
const hasBody = computed(() => !!props.item.notes?.length || requires.value.length > 0 || showLine.requires || showLine.blocks
  || (props.interaction === "dependencies" && dependents.value.length > 0) || (props.interaction === "who" && (!!props.item.party || showParty.value))
  || (props.interaction === "blocker" && props.variant === "line" && props.item.state === "blocked"));
const stateRows = computed(() => requirementStates.map(state => ({ state, label: requirementStateLabel(state) + (state === "blocked" && props.interaction === "blocker" ? "…" : "") })));
</script>

<template>
  <section :id="`proto-rq-${item.key}`" class="proto-rq" :data-state="shownState" :class="{ 'is-tinted': tinted, 'is-obstacle': item.obstacle, 'is-flash': flash, 'is-done': done }">
    <div class="proto-rq-head">
      <button type="button" class="proto-check" :class="{ 'is-on': done }" :data-toggled="toggled || undefined" role="checkbox" :aria-checked="done" :aria-disabled="!editable" :aria-label="`Hotovo: ${item.title}`" @click="toggleDone">
        <AtlasIcon v-if="done" name="check" :size="12" />
      </button>
      <span class="proto-rq-title">{{ item.obstacle ? `Překážka: ${item.title}` : item.title }}</span>
      <span class="rq-chips">
        <!-- The kind with its party. Proposal: folded (S) a chip that names its field and opens the line in a panel; open (M) the line under
             the heading says it, its „+“ menu adds it while there is none. Today: the chip with an icon and the name. -->
        <template v-if="interaction === 'who' && variant === 'proposal'">
          <Transition name="proto-pop">
          <Popover v-if="folded" :open="open.party" @update:open="open.party = $event">
            <PopoverTrigger as-child>
              <button type="button" class="md-chip md-chip--tag rq-chip" data-rq-chip="kind" :aria-label="`${fieldWord[item.direction]}: ${item.party || 'neuvedeno'}`" :disabled="!editable">
                <AtlasIcon class="md-chip-media" :name="directionIcons[item.direction]" :size="12" />
                <span class="md-chip-label">{{ kindWord[item.direction] }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.party || 'neuvedeno' }}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" class="w-auto p-3 proto-popover">
              <div class="proto-party-panel"><PartyLine :item="item" :editable="editable" autofocus @save="saveParty" @leave="open.party = false" /></div>
            </PopoverContent>
          </Popover>
          </Transition>
        </template>
        <span v-else-if="item.party" class="md-chip md-chip--tag rq-chip" data-rq-chip="kind">
          <AtlasIcon class="md-chip-media" :name="item.direction === 'internal' ? 'users' : directionIcons[item.direction]" :size="12" />
          <span v-if="item.direction !== 'internal'" class="md-chip-label">{{ kindWord[item.direction] }}&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.party }}</span>
        </span>

        <span v-if="blockedAwaited" class="md-chip md-chip--tag rq-chip" data-tone="waiting_for_input"><AtlasIcon class="md-chip-media" name="hourglass" :size="12" />
          <span class="md-chip-label">čeká na blokované:&nbsp;</span><span class="md-chip-label rq-chip-value">{{ blockedAwaited.title }}</span></span>
        <span v-else-if="awaited.length" class="md-chip md-chip--tag rq-chip" data-tone="waiting_for_input"><AtlasIcon class="md-chip-media" name="hourglass" :size="12" />
          <span class="md-chip-label">čeká na&nbsp;</span><span class="md-chip-label rq-chip-value">{{ awaited.length }} {{ awaited.length === 1 ? 'prerekvizitu' : awaited.length < 5 ? 'prerekvizity' : 'prerekvizit' }}</span></span>

        <!-- Blocker: who blocks. Open (M) a click puts the keys into the line under the heading; folded (S) it opens the same line in a panel. -->
        <Transition name="proto-pop" mode="out-in">
        <Popover v-if="interaction === 'blocker' && variant === 'line' && item.state === 'blocked' && folded" :open="open.blocker" @update:open="open.blocker = $event">
          <PopoverTrigger as-child>
            <button type="button" class="md-chip md-chip--tag rq-chip" data-rq-chip="blocker" data-tone="blocked" :disabled="!editable" :title="item.blocker?.reason">
              <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
              <template v-if="item.blocker?.who"><span class="md-chip-label">blokuje&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.blocker.who }}</span></template>
              <span v-else class="md-chip-label">kdo blokuje?</span>
              <span v-if="item.blocker?.since" class="md-chip-label">&nbsp;· od {{ shortDate(item.blocker.since) }}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-auto p-3 proto-popover">
            <div class="proto-blocker-panel">
              <BlockerLine :item="item" :today="today" :editable="editable" autofocus @save="onBlock" @unblock="onUnblock(); open.blocker = false" @leave="open.blocker = false" />
            </div>
          </PopoverContent>
        </Popover>
        <button v-else-if="interaction === 'blocker' && variant === 'line' && item.state === 'blocked'" type="button" class="md-chip md-chip--tag rq-chip" data-rq-chip="blocker" data-tone="blocked"
          :disabled="!editable" :title="item.blocker?.reason" @click="focusBlocker">
          <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
          <template v-if="item.blocker?.who"><span class="md-chip-label">blokuje&nbsp;</span><span class="md-chip-label rq-chip-value">{{ item.blocker.who }}</span></template>
          <span v-else class="md-chip-label">kdo blokuje?</span>
        </button>
        </Transition>
        <!-- Blocker C: the obstacle and who resolves it, from the nested requirement. -->
        <button v-for="obstacle in obstacles" :key="obstacle.key" type="button" class="md-chip md-chip--tag rq-chip" data-tone="blocked" @click="emit('jump', obstacle.key)">
          <AtlasIcon class="md-chip-media" name="octagon-x" :size="12" />
          <span class="md-chip-label">překážka:&nbsp;</span><span class="md-chip-label rq-chip-value">{{ obstacle.party || obstacle.title }}</span>
        </button>

        <!-- Dependencies B: one chip with both directions; the panel adds and removes. Shown on the section's hover when empty, its room kept. -->
        <Transition name="proto-pop">
        <Popover v-if="interaction === 'dependencies' && folded && !item.obstacle" :open="open.deps" @update:open="open.deps = $event">
          <PopoverTrigger as-child>
            <button type="button" class="md-chip md-chip--tag rq-chip proto-deps-chip" :class="{ 'is-quiet': !requires.length && !dependents.length }" :disabled="!editable && !requires.length && !dependents.length"
              :aria-label="`Závislosti: závisí na ${requires.length}, blokuje ${dependents.length}`">
              <AtlasIcon class="md-chip-media" name="link" :size="12" />
              <template v-if="requires.length || dependents.length">
                <template v-if="requires.length"><span class="md-chip-label">závisí na&nbsp;</span><span class="md-chip-label rq-chip-value">{{ requires.length }}</span></template>
                <span v-if="requires.length && dependents.length" class="md-chip-label">&nbsp;·&nbsp;</span>
                <template v-if="dependents.length"><span class="md-chip-label">blokuje&nbsp;</span><span class="md-chip-label rq-chip-value">{{ dependents.length }}</span></template>
              </template>
              <span v-else class="md-chip-label">závislost</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-auto p-3 proto-popover">
            <div class="proto-deps-panel" aria-label="Závislosti">
              <DependencyLine :item="item" :items="items" direction="requires" :editable="editable" autofocus
                @link="onLink($event, 'requires')" @create="onCreate($event, 'requires')" @unlink="onUnlink(item.key, $event)" @jump="open.deps = false; emit('jump', $event)" @leave="open.deps = false" />
              <DependencyLine :item="item" :items="items" direction="blocks" :editable="editable"
                @link="onLink($event, 'blocks')" @create="onCreate($event, 'blocks')" @unlink="onUnlink($event, item.key)" @jump="open.deps = false; emit('jump', $event)" @leave="open.deps = false" />
            </div>
          </PopoverContent>
        </Popover>
        </Transition>
        <!-- One quiet „+“ while the requirement is open, its room kept (shown on hover, focus, touch): what can be added under the heading
             that is not there yet. The lines hold only what is written; nothing reserves an empty row. -->
        <Popover v-if="addRows.length && !folded && editable && !item.obstacle" :open="open.add" @update:open="open.add = $event">
          <PopoverTrigger as-child>
            <button type="button" class="md-chip md-chip--tag rq-chip proto-deps-chip proto-add-chip is-quiet" aria-label="Přidat do požadavku" title="Přidat…">
              <AtlasIcon class="md-chip-media" name="plus" :size="12" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" class="w-auto p-1 proto-popover">
            <div class="proto-menu" role="menu" aria-label="Přidat do požadavku" @keydown="menuKeys">
              <button v-for="row in addRows" :key="row.key" type="button" role="menuitem" class="proto-menu-row" @click="open.add = false; row.run()">
                <AtlasIcon :name="row.icon" :size="14" /><span>{{ row.label }}</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>

        <!-- The state pill. In the blocker prototype „blokováno…“ asks for the blocker at once; variant B offers the obstacle instead. -->
        <Popover :open="open.state" @update:open="openState">
          <PopoverTrigger as-child>
            <button type="button" class="md-chip md-chip--tag rq-chip" data-rq-chip="state" :data-tone="shownState" :disabled="!editable" :aria-label="`Stav: ${requirementStateLabel(shownState)}`">
              <AtlasIcon class="md-chip-media" :name="stateIcons[shownState]" :size="12" /><span class="md-chip-label">{{ requirementStateLabel(shownState) }}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" class="w-auto p-3 proto-popover">
            <div v-if="stateStep === 'rows' && variant !== 'obstacle'" class="md-context-menu proto-state-menu" role="menu" aria-label="Stav požadavku">
              <RequirementStateMenu :key="String(askDone)" :state="item.state" :party="item.party" :missing="missing" :ask-done="askDone" :focus="item.state"
                :pick="pickState" :close="closeStateMenu" />
            </div>
            <div v-else-if="stateStep === 'rows'" class="proto-menu" role="menu" aria-label="Stav požadavku">
              <button v-for="row in stateRows.filter(row => variant !== 'obstacle' || row.state !== 'blocked')" :key="row.state" type="button" role="menuitem" class="proto-menu-row" :aria-current="row.state === item.state" @click="pickState(row.state)">
                <AtlasIcon :name="stateIcons[row.state]" :size="14" /><span>{{ row.label }}</span>
              </button>
              <button v-if="variant === 'obstacle'" type="button" role="menuitem" class="proto-menu-row" @click="stateStep = 'blocker'">
                <AtlasIcon name="octagon-x" :size="14" /><span>Přidat překážku…</span>
              </button>
            </div>
            <BlockerForm v-else :item="item" :today="today" @obstacle="onObstacle" @close="open.state = false" />
          </PopoverContent>
        </Popover>
      </span>
      <button v-if="hasBody || folded" type="button" class="proto-fold" :aria-expanded="!folded" :aria-label="folded ? `Rozbalit: ${item.title}` : `Sbalit: ${item.title}`" :title="folded ? 'Rozbalit' : 'Sbalit'" @click="folded = !folded">
        <AtlasIcon name="chevron-down" :size="16" />
      </button>
    </div>

    <InlineReveal :open="!folded">
    <!-- „Kdo“ of the proposal: the line with a drawn label; the note „Kdo: …“ is gone, the line says the same. -->
    <InlineReveal v-if="interaction === 'who' && variant === 'proposal'" :open="!!item.party || showParty">
      <PartyLine :item="item" :editable="editable" :autofocus="partyFocus" @save="saveParty" @leave="leftParty" />
    </InlineReveal>
    <InlineReveal v-if="interaction === 'blocker' && variant === 'line'" :open="item.state === 'blocked'">
      <BlockerLine :item="item" :today="today" :editable="editable" :autofocus="blockerFocus" @save="onBlock" @unblock="onUnblock" @leave="blockerFocus = false" />
    </InlineReveal>

    <!-- Dependencies A: both directions written like tags in the document; an empty line shows once asked for. -->
    <template v-if="interaction === 'dependencies' && !item.obstacle">
      <InlineReveal :open="requires.length > 0 || showLine.requires">
      <DependencyLine :key="'requires'" :item="item" :items="items" direction="requires" :editable="editable" :autofocus="focusLine === 'requires'"
        @link="onLink($event, 'requires')" @create="onCreate($event, 'requires')" @unlink="onUnlink(item.key, $event)" @jump="emit('jump', $event)" @leave="leftLine('requires')" />
      </InlineReveal>
      <InlineReveal :open="dependents.length > 0 || showLine.blocks">
      <DependencyLine :key="'blocks'" :item="item" :items="items" direction="blocks" :editable="editable" :autofocus="focusLine === 'blocks'"
        @link="onLink($event, 'blocks')" @create="onCreate($event, 'blocks')" @unlink="onUnlink($event, item.key)" @jump="emit('jump', $event)" @leave="leftLine('blocks')" />
      </InlineReveal>
    </template>
    <!-- Dependencies B: today's line, read-only text links; the chip above edits. -->
    <p v-if="interaction !== 'dependencies'" v-show="requires.length" class="proto-rq-facts proto-rq-today-deps">
      <span class="proto-rq-label">Závislosti:</span>
      <template v-for="(other, index) in requires" :key="other.key"><button type="button" class="proto-link" @click="emit('jump', other.key)">{{ other.title }}</button><template v-if="index < requires.length - 1">, </template></template>
    </p>

    <NoteLines v-if="ownNotes" ref="noteLines" :notes="item.notes ?? []" :editable="editable" @change="saveNotes" />
    <!-- „Kdo: …“ of today: a paragraph of the notes, only text. Delete it: nothing brings it back but Ctrl+Z. -->
    <template v-if="interaction === 'who' && variant === 'today'">
      <p v-for="(note, index) in item.notes ?? []" :key="index" class="proto-rq-note" :contenteditable="editable ? 'true' : 'false'" spellcheck="false"><strong>{{ note.split(':')[0] }}:</strong>{{ note.slice(note.indexOf(':') + 1) }}</p>
    </template>
    </InlineReveal>
  </section>
</template>

<style scoped>
.proto-rq { position: relative; padding: 8px 10px 8px 10px; margin: 0 -10px; border-radius: 8px; transition: background-color var(--atlas-motion-base) var(--atlas-ease-out), box-shadow var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-rq.is-tinted { background: linear-gradient(to right, color-mix(in srgb, var(--proto-tone) 9%, transparent), transparent 88%); }
.proto-rq[data-state="blocked"] { --proto-tone: var(--rq-tone-blocked); }
.proto-rq[data-state="blocked"].is-tinted { box-shadow: inset 1px 0 0 color-mix(in srgb, var(--rq-tone-blocked) 45%, transparent); }
.proto-rq[data-state="waiting_for_input"] { --proto-tone: var(--rq-tone-waiting_for_input); }
.proto-rq[data-state="in_progress"] { --proto-tone: var(--rq-tone-in_progress); }
.proto-rq.is-obstacle { margin-left: 18px; }
.proto-rq.is-flash { box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 55%, transparent); }
.proto-rq-head { --rq-line: 1lh; position: relative; padding-right: calc(7.5rem + 90px); font-size: 1rem; line-height: 1.5; font-weight: 600; color: var(--text); }
.proto-rq.is-done .proto-rq-title { color: var(--text-dim, var(--muted)); }
/* The line's end: the state pill, then „+“ and the fold chevron, the requirement's own controls (the „+“ shown on hover, focus, touch). */
.proto-rq-head .rq-chips > .rq-chip[data-rq-chip="state"] { right: 56px; }
.proto-rq-head .rq-chips > .proto-add-chip { position: absolute; top: calc((var(--rq-line) - 22px) / 2); right: 28px; height: 22px; margin: 0; }
.proto-fold { position: absolute; top: calc((var(--rq-line) - 24px) / 2); right: 0; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: var(--text-dim, var(--muted)); cursor: pointer; transition: background-color var(--atlas-motion-fast) var(--atlas-ease-out), color var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-fold :deep(svg) { transition: rotate var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-fold[aria-expanded="false"] :deep(svg) { rotate: -90deg; }
/* Shown on the requirement the pointer is on and from the keyboard; a folded one always shows it; a touch screen always does (headingFold.css). */
@media (hover: hover) and (pointer: fine) {
  .proto-fold { opacity: 0; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out), color var(--atlas-motion-fast) var(--atlas-ease-out); }
  .proto-rq-head:hover .proto-fold, .proto-fold[aria-expanded="false"], .proto-fold:focus-visible { opacity: 1; }
}
@media (hover: hover) and (pointer: fine) { .proto-fold:hover { background: color-mix(in srgb, var(--text) 8%, transparent); color: var(--text); } }
.proto-fold:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-fold:active { scale: var(--atlas-press); }
@media (pointer: coarse) { .proto-fold::after { content: ""; position: absolute; inset: -10px; } }
/* The chip of S appears with a small pop and goes the same way (motion tokens: reduced motion keeps only the fade). */
.proto-pop-enter-active, .proto-pop-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-out), scale var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-pop-leave-active { transition-duration: var(--atlas-motion-surface); }
.proto-pop-enter-from, .proto-pop-leave-to { opacity: 0; scale: .9; }
.proto-blocker-panel { width: min(38rem, calc(100vw - 48px)); }
.proto-blocker-panel :deep(.proto-blocker-reason) { flex: 1 1 8rem; min-width: 8rem; }
.proto-blocker-panel :deep(.proto-blocker-who) { min-width: 8rem; max-width: 10rem; }
.proto-blocker-panel :deep(.proto-blocker-line) { margin-left: 0; }
.proto-blocker-panel :deep(.party-input-list) { position: static; width: 100%; }
.proto-party-panel { width: min(26rem, calc(100vw - 48px)); }
.proto-party-panel :deep(.proto-party-line) { margin-left: 0; }
.proto-party-panel :deep(.party-input-list) { position: static; width: 100%; }
.proto-deps-panel { display: grid; gap: 6px; width: min(28rem, calc(100vw - 48px)); }
.proto-deps-panel :deep(.proto-line) { margin-left: 0; align-items: flex-start; }
/* In the panel the field takes its own row under the chips, its suggestions in the flow under it (the popover would clip them). */
.proto-deps-panel :deep(.proto-line-field) { flex-basis: 100%; }
.proto-deps-panel :deep(.proto-line-list) { position: static; width: 100%; margin-top: 4px; }
.proto-check { display: inline-grid; place-items: center; width: 18px; height: 18px; margin: -3px 8px -3px 0; padding: 0; vertical-align: middle; translate: 0 -.08em;
  border: 1.5px solid color-mix(in srgb, var(--text) 55%, transparent); border-radius: 50%; background: transparent; color: var(--on-accent, #fff); cursor: pointer; }
.proto-check.is-on { background: var(--success, #2f855a); border-color: var(--success, #2f855a); }
/* The product's tick (requirementHeading.css, motion.css): the green fills the ring with a halo, the tick is drawn; unticked, it drains. */
.proto-check { --atlas-check-tone: var(--success, #2f855a); transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-check[data-toggled="done"] { animation: atlas-check-fill var(--atlas-motion-pop) var(--atlas-ease-out) backwards; }
.proto-check[data-toggled="done"] :deep(svg) { animation: atlas-check-draw var(--atlas-motion-base) var(--atlas-ease-out) var(--atlas-motion-fast) backwards; }
.proto-check[data-toggled="undone"] { animation: atlas-check-drain var(--atlas-motion-fast) var(--atlas-ease-out); }
@media (hover: hover) and (pointer: fine) { .proto-check:not([aria-disabled="true"]):hover { border-color: var(--success, #2f855a); } }
@media (prefers-reduced-motion: reduce) { .proto-check[data-toggled], .proto-check[data-toggled] :deep(svg) { animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); } }
.proto-rq-title { transition: color var(--atlas-motion-base) var(--atlas-ease-out); }
.proto-state-menu { min-width: 13rem; }
/* The product's menu rows (RequirementStateMenu) get their look from the editor's popover; here the prototype's rows. */
.proto-state-menu :deep(.md-context-menu-item) { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.proto-state-menu :deep(.md-context-menu-item[aria-checked="true"]) { font-weight: 600; background: color-mix(in srgb, var(--accent) 10%, transparent); }
@media (hover: hover) and (pointer: fine) { .proto-state-menu :deep(.md-context-menu-item:hover) { background: color-mix(in srgb, var(--text) 7%, transparent); } }
.proto-state-menu :deep(.md-context-menu-item:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
.proto-state-menu :deep(.md-context-menu-item:active) { scale: var(--atlas-press); }
@media (pointer: coarse) { .proto-state-menu :deep(.md-context-menu-item) { min-height: 44px; } }
[data-atlas-reduced-motion] .proto-check[data-toggled], [data-atlas-reduced-motion] .proto-check[data-toggled] :deep(svg) { animation: atlas-reveal var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-check[aria-disabled="true"] { cursor: default; }
.proto-check:focus-visible, .proto-link:focus-visible, .proto-menu-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-add-chip { --md-chip-padding: 0 4px; --md-chip-bg: transparent; }
.proto-deps-chip.is-quiet { opacity: 0; transition: opacity var(--atlas-motion-fast) var(--atlas-ease-out); }
.proto-rq:is(:hover, :focus-within) .proto-deps-chip.is-quiet, .proto-deps-chip.is-quiet[data-state="open"] { opacity: 1; }
@media (hover: none) { .proto-deps-chip.is-quiet { opacity: 1; } }
.proto-rq-facts, .proto-rq-note { margin: 4px 0 0 26px; font-size: .875rem; color: var(--text-dim, var(--muted)); }
.proto-rq-reason { display: flex; gap: 6px; align-items: baseline; color: color-mix(in srgb, var(--rq-tone-blocked) 80%, var(--text)); }
.proto-rq-reason :deep(svg) { flex: none; translate: 0 2px; }
.proto-rq-note { color: var(--text); font-size: .9375rem; border-radius: 4px; }
.proto-rq-note:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-rq-label { margin-right: 6px; font-size: .8125rem; color: var(--text-dim, var(--muted)); }
.proto-link { padding: 0; border: 0; background: none; color: var(--accent-ink, var(--accent)); font: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); text-underline-offset: 2px; }
.proto-menu { display: grid; min-width: 12rem; }
.proto-menu-row { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.proto-menu-row[aria-current="true"] { font-weight: 600; }
@media (hover: hover) and (pointer: fine) { .proto-menu-row:hover { background: color-mix(in srgb, var(--text) 7%, transparent); } }
.proto-actions { display: flex; justify-content: flex-end; gap: 8px; }
@media (pointer: coarse) { .proto-menu-row { min-height: 44px; } }
@container proto-page (max-width: 560px) {
  .proto-rq-head { padding-right: 100px; }
  .proto-rq-head .rq-chips > .rq-chip[data-rq-chip="state"] .md-chip-label { display: none; }
  .proto-rq-facts, .proto-rq-note { margin-left: 0; }
}
</style>
