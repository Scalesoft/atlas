<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { Space } from "../api";
import { animateAtlas, motionMs, prefersReducedMotion } from "../motion/aiMotion";
import type { PageHeaderImage } from "../pageHeaderImage";
import SpaceCoverImage from "./library/SpaceCoverImage.vue";

/**
 * The header image of a page (5.3, docs/page-header-cover.md): a layer behind the top of `.document-header` that the title stands on. It
 * dissolves into the page with a mask, so it needs no colour of its own and works on any background, accent and theme. Its host reserves
 * its room from the width of the workspace alone (`data-header-image` on the header, styles below), never from the image, so a slow image
 * moves nothing and cross-fades in late (SpaceCoverImage `instant`). Decorative, and left out of print.
 *
 * Mount it as the first child of the page's header, always: it renders the image only when there is one. When the image comes or goes on
 * the same page (the Vzhled panel), the header's room changes at once and its title and the text after it glide from where they were
 * (FLIP on `translate`; animating padding-top would lay the whole article out every frame). Opening a page animates nothing: the host
 * keys this layer by the page, so another page mounts it anew.
 */
const props = defineProps<{ space: Pick<Space, "id" | "icon" | "color">; image: PageHeaderImage | null }>();
const root = ref<HTMLElement>();
const coverSpace = computed(() => ({ ...props.space, cover: { source: "Upload" as const, catalogKey: null, version: null, tinted: props.image?.tinted ?? true } }));

/** What moves: the header's own content and everything after the header in the workspace. */
function moving() {
  const header = root.value?.parentElement;
  if (!header) return [];
  const after: Element[] = [];
  for (let next = header.nextElementSibling; next; next = next.nextElementSibling) after.push(next);
  return [...[...header.children].filter(child => child !== root.value), ...after];
}
let before: number | undefined;
watch(() => !!props.image, () => {
  const first = moving()[0];
  before = first?.getBoundingClientRect().top;
}, { flush: "pre" });
watch(() => !!props.image, () => {
  const parts = moving();
  if (before === undefined || !parts[0]) return;
  const delta = before - parts[0].getBoundingClientRect().top;
  before = undefined;
  if (!delta) return;
  const reduced = prefersReducedMotion(parts[0]);
  const frames: Keyframe[] = [{ translate: `0 ${delta}px`, ...(reduced ? { opacity: 0.4 } : {}) }, { translate: "0 0", ...(reduced ? { opacity: 1 } : {}) }];
  const options = { duration: motionMs(parts[0], "--atlas-motion-slow"), easing: getComputedStyle(parts[0]).getPropertyValue("--atlas-ease-inout") || undefined };
  for (const part of parts) animateAtlas(part, frames, options);
}, { flush: "post" });
</script>

<template>
  <div ref="root" class="page-header-cover" aria-hidden="true">
    <Transition name="page-header-cover">
      <SpaceCoverImage v-if="image" :key="image.src + image.tinted + space.color" class="page-header-cover-image" :space="coverSpace" :src="image.src" eager priority instant :mark-size="0" />
    </Transition>
  </div>
</template>

<style>
/* The room is reserved from the workspace's width alone (Fast first): the header learns it from data-header-image, set by its host
   together with this layer's image. A phone-sized room (not a desktop with the sidebar and the dock open) gets the lower band. */
.atlas .document-header { --page-header-cover-height: clamp(150px, 19cqi, 280px); }
@container workspace-content (max-width: 480px) { .atlas .document-header { --page-header-cover-height: 132px; } }
.atlas .document-header:has(> .page-header-cover) { position: relative; isolation: isolate; }
/* The title stands on the lower, dissolving part of the image. Screen only: in print the image is gone and the header keeps its own room. */
@media screen {
  /* Above the open document's own padding (`.atlas[data-document-open] .workspace-content > .document-header`, shell.css). */
  .atlas .workspace-content > .document-header[data-header-image]:not(.md-editor):not(.md-editor *) { padding-top: calc(var(--page-header-cover-height) * .6); }
  /* A halo in the page's own colour: the lines of a drawing or a busy photo never cut through the letters. */
  .atlas .document-header[data-header-image] :is(.document-title-text, h1) { text-shadow: 0 0 18px var(--surface), 0 0 4px var(--surface); }
}
.atlas .page-header-cover {
  position: absolute;
  z-index: -1;
  top: 0;
  /* The workspace's width, never wider than a page frame: on 2560 and 3440 px a 32 : 11 drawing would be enlarged into a blurred strip. */
  --page-header-cover-width: min(100cqi, var(--atlas-page-max, 1600px));
  left: 50%;
  width: var(--page-header-cover-width);
  margin-left: calc(var(--page-header-cover-width) / -2);
  height: var(--page-header-cover-height);
  pointer-events: none;
  /* Opaque at the top, dissolving under the title: there the image is at most 35 % visible, so the title keeps the page's text colour. */
  --page-header-cover-fade: linear-gradient(to bottom, #000 0%, rgb(0 0 0 / .9) 30%, rgb(0 0 0 / .35) 62%, transparent 100%);
  mask-image: var(--page-header-cover-fade);
}
/* Where the cap bites (wider than --atlas-page-max, 1600 px; a container query takes no custom property), the sides dissolve too. */
@container workspace-content (min-width: 1601px) {
  .atlas .page-header-cover {
    mask-image: var(--page-header-cover-fade), linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
    mask-composite: intersect;
  }
}
.atlas .page-header-cover-image { position: absolute; inset: 0; }
.atlas .page-header-cover-image .space-cover-image { object-position: center 35%; }
/* An image that fails to load leaves nothing, not the pattern of a space without an image. */
.atlas .page-header-cover-image[data-cover="pattern"] { display: none; }
/* An untinted photo is dimmed in the dark theme, so it does not glare above dark text. */
:is(:root, .atlas)[data-mode="dark"] .page-header-cover .space-cover[data-cover="photo"] .space-cover-image { filter: brightness(.78) saturate(.9); }
.page-header-cover-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.page-header-cover-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-in); }
.page-header-cover-enter-from, .page-header-cover-leave-to { opacity: 0; }
@media print { .atlas .page-header-cover { display: none; } }
</style>
