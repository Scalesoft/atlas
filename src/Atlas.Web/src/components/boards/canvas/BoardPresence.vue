<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, ref, shallowRef, watch, watchEffect, type PropType, type VNode } from "vue";
import type { Geometry } from "../../../boards/boardApi";
import { previewSides, sideMiddle } from "../../../boards/boardFlow";
import type { RemoteDrag } from "../../../boards/boardSession";
import type { Viewport } from "../../../boards/boardViewport";
import { motionMs } from "../../../motion/aiMotion";
import { createPointerGlide } from "../../../live/pointerGlide";
import { isAgentUser } from "../../../live/agentUser";
import { themedCollaboratorColor } from "../../../live/collaboratorColors";
import CollaborationPointer from "../../CollaborationPointer.vue";
import t from "../../../i18n/boards";

/**
 * Other people on the board (spec §3.5): their pointer with their name, and the boxes they drag, in screen space. Each person has
 * the server's colour, the one of their caret in a page (collaboratorColors.ts `userColor`); the name label is the editor's caret
 * label. Updates arrive at most 20 times a second; a pointer glides between them in board coordinates (pointerGlide.ts), so it
 * neither jumps nor lags behind the board when the viewport pans or zooms; a dragged box is carried over by a short transition.
 *
 * No TransitionGroup: it measures each of its children on every render, which lays out the whole board (≈ 120–200 ms per drag preview
 * and per start or stop on 300 cards, COL2-1). A mark fades in by its CSS animation, and out (at its last place) for
 * --atlas-motion-surface after its person stops; each mark follows its person on its own, the list changes only when one starts or stops.
 */
const props = defineProps<{ remote: readonly RemoteDrag[]; viewport: Viewport; boxOf?: (id: string) => Geometry | undefined }>();
/** `typing`: the card whose text the person writes in (its box, outlined, with their name), not a box they drag. */
interface Mark { key: string; userId: string; itemId?: string; typing?: boolean }
const root = ref<HTMLElement>();
const screen = (x: number, y: number) => ({ x: x * props.viewport.zoom + props.viewport.x, y: y * props.viewport.zoom + props.viewport.y });
const live = computed<readonly Mark[]>(previous => {
  const next = props.remote.flatMap(user => [
    ...user.dragging.map(drag => ({ key: `${user.userId}:${drag.itemId}`, userId: user.userId, itemId: drag.itemId })),
    ...(user.cursor ? [{ key: `${user.userId}:cursor`, userId: user.userId }] : []),
    ...(user.typing ? [{ key: `${user.userId}:typing:${user.typing}`, userId: user.userId, itemId: user.typing, typing: true }] : []),
  ]);
  return previous && previous.length === next.length && next.every((mark, index) => mark.key === previous[index]!.key) ? previous : next;
});
/** Marks whose person stopped, fading out. */
const leaving = shallowRef<ReadonlyMap<string, Mark>>(new Map());
const timers = new Set<ReturnType<typeof setTimeout>>();
watch(live, (next, previous = []) => {
  const keys = new Set(next.map(mark => mark.key));
  const gone = previous.filter(mark => !keys.has(mark.key));
  const kept = [...leaving.value].filter(([key]) => !keys.has(key));
  if (!gone.length && kept.length === leaving.value.size) return;
  leaving.value = new Map([...kept, ...gone.map(mark => [mark.key, mark] as const)]);
  if (!gone.length) return;
  const timer = setTimeout(() => {
    timers.delete(timer);
    leaving.value = new Map([...leaving.value].filter(([key]) => !gone.some(mark => mark.key === key)));
  }, motionMs(root.value ?? document.body, "--atlas-motion-surface"));
  timers.add(timer);
});
const glide = createPointerGlide(() => root.value ?? document.body, (element, x, y) => {
  const at = screen(x, y);
  element.style.transform = `translate(${at.x}px, ${at.y}px)`;
});
watch(() => [props.viewport.x, props.viewport.y, props.viewport.zoom], () => glide.redraw());
onBeforeUnmount(() => { timers.forEach(clearTimeout); glide.stop(); });
const shown = computed(() => [...live.value.map(mark => ({ mark, out: false })), ...[...leaving.value.values()].map(mark => ({ mark, out: true }))]);

/** The connectors others are drawing (A8): a dashed line in their colour from the side of the fixed end to the side it would land at,
 * or to their pointer; one whose start is not on this board is not drawn. */
const lines = computed(() => props.remote.flatMap(user => {
  const line = user.connecting, from = line && props.boxOf?.(line.from);
  if (!line || !from) return [];
  const to = line.to ? props.boxOf?.(line.to) : undefined;
  const [start, end] = previewSides(from, line.side, line, to && { box: to });
  const a = sideMiddle(from, start), b = to ? sideMiddle(to, end) : line;
  const p = screen(a.x, a.y), q = screen(b.x, b.y);
  return [{ key: user.userId, x1: p.x, y1: p.y, x2: q.x, y2: q.y, style: { "--collaboration-color": themedCollaboratorColor(user.color) } }];
}));
interface Look { name?: string; agent?: boolean; style: Record<string, string>; at?: { x: number; y: number } }
/** What a mark draws now, read by the mark itself (props are reactive): a ghost box, or a pointer with the name; null once gone. */
function lookOf(mark: Mark): Look | null {
  const user = props.remote.find(person => person.userId === mark.userId);
  if (mark.itemId === undefined) {
    if (!user?.cursor) return null;
    return { name: user.displayName, agent: isAgentUser(user.userId), style: { "--collaboration-color": themedCollaboratorColor(user.color) }, at: { x: user.cursor.x, y: user.cursor.y } };
  }
  if (mark.typing) {
    const box = user?.typing === mark.itemId ? props.boxOf?.(mark.itemId) : undefined;
    if (!user || !box) return null;
    const at = screen(box.x, box.y), zoom = props.viewport.zoom;
    return { name: user.displayName, style: { "--collaboration-color": themedCollaboratorColor(user.color), width: `${box.width * zoom}px`, height: `${box.height * zoom}px`, transform: `translate(${at.x}px, ${at.y}px)` } };
  }
  const drag = user?.dragging.find(entry => entry.itemId === mark.itemId);
  if (!user || !drag) return null;
  const at = screen(drag.x, drag.y), zoom = props.viewport.zoom;
  return { style: { "--collaboration-color": themedCollaboratorColor(user.color), width: `${drag.width * zoom}px`, height: `${drag.height * zoom}px`, transform: `translate(${at.x}px, ${at.y}px)` } };
}
// A mark whose person stopped keeps its last look while it fades out.
const PresenceMark = defineComponent({
  props: { mark: { type: Object as PropType<Mark>, required: true }, out: Boolean },
  setup: mark => {
    let last: Look | null = null;
    // The pointer's element (CollaborationPointer's root), which the glide moves.
    const pointer = ref<{ $el: HTMLElement }>();
    watchEffect(() => {
      const at = lookOf(mark.mark)?.at;
      if (at && pointer.value) glide.to(pointer.value.$el, at.x, at.y);
    }, { flush: "post" });
    onBeforeUnmount(() => { if (pointer.value) glide.forget(pointer.value.$el); });
    return (): VNode | null => {
      const look = (last = lookOf(mark.mark) ?? last);
      if (!look) return null;
      const leavingClass = mark.out ? " is-leaving" : "";
      return mark.mark.itemId === undefined
        // An AI at work, as in the promo film: its arrow in the AI gradient, its stars writing in its name pill while it is on the board.
        ? h(CollaborationPointer, { ref: pointer, name: look.name ?? "", agent: look.agent, class: leavingClass.trim() || undefined, "data-board-cursor": "", style: look.style })
        : mark.mark.typing
          ? h("div", { class: `board-typing${leavingClass}`, "data-board-typing": "", style: look.style }, [h("span", { class: "board-typing-name" }, t.canvas.typing(look.name ?? ""))])
          : h("div", { class: `board-ghost${leavingClass}`, "data-board-ghost": "", style: look.style });
    };
  },
});
</script>

<template>
  <div ref="root" class="board-presence" aria-hidden="true">
    <svg v-if="lines.length" class="board-presence-lines">
      <line v-for="line in lines" :key="line.key" :x1="line.x1" :y1="line.y1" :x2="line.x2" :y2="line.y2" :style="line.style" class="board-presence-line" data-board-remote-connector />
    </svg>
    <PresenceMark v-for="entry in shown" :key="entry.mark.key" :mark="entry.mark" :out="entry.out" />
  </div>
</template>

<style scoped>
.board-presence { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
/* The pointer is the one over a page (collaborationPointer.css); a dragged box moves and fades the same way. */
.board-presence :deep(.board-ghost) { position: absolute; top: 0; left: 0; animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out);
  transition: transform var(--atlas-motion-fast) var(--atlas-ease-out), opacity var(--atlas-motion-surface) var(--atlas-ease-out); }
.board-presence :deep(.is-leaving) { opacity: 0; }
/* A card a colleague writes in: its outline in their colour and their name over its corner, as a caret's label in a page. */
.board-presence :deep(.board-typing) { position: absolute; top: 0; left: 0; border: 2px solid var(--collaboration-color); border-radius: var(--atlas-radius-md);
  animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); transition: opacity var(--atlas-motion-surface) var(--atlas-ease-out); }
.board-presence :deep(.board-typing-name) { position: absolute; bottom: 100%; left: -2px; margin-bottom: 2px; padding: 1px 6px; border-radius: 6px 6px 6px 0;
  background: var(--collaboration-color); color: #fff; font-size: 11px; font-weight: 600; line-height: 1.5; white-space: nowrap; }
.board-presence-lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.board-presence-line { stroke: var(--collaboration-color); stroke-width: 2; stroke-dasharray: 6 5; stroke-linecap: round; animation: st-fade-in var(--atlas-motion-fast) var(--atlas-ease-out); }
.board-presence :deep(.board-ghost) { transition: border-color var(--atlas-motion-base) var(--atlas-ease-out), background-color var(--atlas-motion-base) var(--atlas-ease-out); border: 2px dashed var(--collaboration-color); border-radius: var(--atlas-radius-md); background: color-mix(in oklab, var(--collaboration-color) 10%, transparent); }
</style>
