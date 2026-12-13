<script setup lang="ts">
import t from "../../../i18n/boards";
import AtlasIcon from "../../AtlasIcon.vue";
import { Button } from "../../ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import type { BoardTool } from "./boardCanvasContext";
import BoardToolGlyph from "./BoardToolGlyph.vue";
import type { BoardToolIcon } from "./boardToolIcons";

/**
 * The vertical tool rail on the left (spec §3.1): the tools with their keys, the page picker and the editor's components (K: the
 * canvas opens them as a search beside the rail, the command panel's list; I and C go straight to a YouTrack issue and a contact),
 * then undo and redo. Read-only keeps Výběr and Ruka.
 */
// `orientation`: a column on the left, or a row along the bottom of a narrow board (the canvas decides, U2-10).
// `multiSelect`: on a touch screen, whether a tap adds to the selection („Vybírat více“, the Shift a finger lacks); absent elsewhere.
withDefaults(defineProps<{ tool: BoardTool; canEdit: boolean; canUndo: boolean; canRedo: boolean; canPickPage: boolean; orientation?: "vertical" | "horizontal"; multiSelect?: boolean }>(), { orientation: "vertical", multiSelect: undefined });
const emit = defineEmits<{ tool: [tool: BoardTool]; pickPage: []; components: []; undo: []; redo: []; multiSelect: [] }>();

const tools: { id: BoardTool; label: string; key: string; glyph?: BoardToolIcon; icon?: string; edit: boolean }[] = [
  { id: "select", label: t.rail.select, key: "V", glyph: "select", edit: false },
  { id: "hand", label: t.rail.hand, key: "H", glyph: "hand", edit: false },
  { id: "note", label: t.rail.note, key: "N", glyph: "note", edit: true },
  { id: "text", label: t.rail.text, key: "T", icon: "type", edit: true },
  { id: "shape", label: t.rail.shape, key: "S", glyph: "shape", edit: true },
  { id: "frame", label: t.rail.frame, key: "F", glyph: "frame", edit: true },
  { id: "connector", label: t.rail.connector, key: "L", glyph: "connector", edit: true },
];
</script>

<template>
  <div class="board-rail" role="toolbar" :aria-label="t.rail.label" :aria-orientation="orientation" data-board-rail>
    <template v-for="item in tools" :key="item.id">
      <Tooltip v-if="canEdit || !item.edit"><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="item.label"
        :aria-pressed="tool === item.id" :data-board-tool="item.id" @click="emit('tool', item.id)">
        <BoardToolGlyph v-if="item.glyph" :name="item.glyph" :size="18" /><AtlasIcon v-else :name="item.icon!" :size="18" />
      </Button></TooltipTrigger><TooltipContent>{{ `${item.label} (${item.key})` }}</TooltipContent></Tooltip>
    </template>
    <Tooltip v-if="multiSelect !== undefined"><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="t.rail.multi"
      :aria-pressed="multiSelect" data-board-multi-select @click="emit('multiSelect')"><AtlasIcon name="list-checks" :size="18" /></Button></TooltipTrigger><TooltipContent>{{ t.rail.multiTitle }}</TooltipContent></Tooltip>
    <template v-if="canEdit">
      <Tooltip v-if="canPickPage"><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="t.rail.page" data-board-tool="page" @click="emit('pickPage')"><AtlasIcon name="page" :size="18" /></Button></TooltipTrigger><TooltipContent>{{ t.rail.pageTitle }}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="t.rail.component" aria-haspopup="listbox" data-board-tool="component"
        @click="emit('components')"><BoardToolGlyph name="blocks" :size="18" /></Button></TooltipTrigger><TooltipContent>{{ t.rail.componentTitle }}</TooltipContent></Tooltip>
      <span class="board-rail-gap" />
      <Tooltip><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="t.rail.undo" :disabled="!canUndo" data-board-undo @click="emit('undo')"><AtlasIcon name="undo-2" :size="16" /></Button></TooltipTrigger><TooltipContent>{{ t.rail.undoTitle }}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger as-child><Button variant="ghost" size="icon-sm" type="button" :aria-label="t.rail.redo" :disabled="!canRedo" data-board-redo @click="emit('redo')"><AtlasIcon name="redo-2" :size="16" /></Button></TooltipTrigger><TooltipContent>{{ t.rail.redoTitle }}</TooltipContent></Tooltip>
    </template>
  </div>
</template>

<style scoped>
.board-rail { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px; border: 1px solid var(--line); border-radius: var(--atlas-radius-md); background: var(--surface); box-shadow: var(--refresh-card-shadow); }
.board-rail :deep(button[aria-pressed="true"]) { color: var(--accent); background: var(--accent-soft); }
.board-rail :deep(button:active:not(:disabled)) { scale: var(--atlas-press); }
.board-rail-gap { flex: none; width: 20px; height: 1px; margin: 4px 0; background: var(--line); }
/* Along the bottom of a narrow board the row wraps (a phone's twelve buttons do not fit one row of 44 px), never scrolls sideways. */
.board-rail[aria-orientation="horizontal"] { flex-direction: row; flex-wrap: wrap; justify-content: center; width: max-content; }
/* A finger's target is 44 px (WCAG 2.5.5). */
@media (pointer: coarse) { .board-rail :deep(button) { width: 44px; height: 44px; } }
.board-rail[aria-orientation="horizontal"] > * { flex: none; }
.board-rail[aria-orientation="horizontal"] .board-rail-gap { width: 1px; height: 20px; margin: 0 4px; }
</style>
