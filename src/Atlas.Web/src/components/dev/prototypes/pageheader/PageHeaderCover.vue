<script setup lang="ts">
import { computed } from "vue";
import type { Space } from "../../../../api";
import SpaceCoverImage from "../../../library/SpaceCoverImage.vue";

/**
 * PROTOTYPE (5.3, not in the product): the header image of a page. A layer behind the top of the article that the
 * page's title sits on; it dissolves into the page background with a mask, so it works over any background, theme
 * and accent without a colour of its own. Its height is reserved by the host (--page-hero-height), never by the
 * image, so a slow image changes nothing in the layout. Decorative (aria-hidden), and left out of print.
 *
 * Reuses SpaceCoverImage as it is: duotone in the space's (or page's) two colours, an untinted upload as it is.
 * `instant`: an image the browser has is there from the first frame; only one that arrives late cross-fades in.
 */
const props = defineProps<{
  space: Pick<Space, "id" | "icon" | "color">;
  src: string;
  /** An upload shown as it is (false) or blended into the colours (true). Drawings are always tinted. */
  tinted: boolean;
  /** frame: as wide as the page's frame; workspace: edge to edge of the workspace. */
  width: "frame" | "workspace";
}>();
const coverSpace = computed(() => ({ ...props.space, cover: { source: "Upload" as const, catalogKey: null, version: null, tinted: props.tinted } }));
</script>

<template>
  <div class="page-hero" :data-width="width" aria-hidden="true">
    <SpaceCoverImage class="page-hero-image" :space="coverSpace" :src="src" eager instant :mark-size="0" />
  </div>
</template>

<style scoped>
.page-hero {
  position: absolute;
  inset: 0 0 auto;
  z-index: 0;
  height: var(--page-hero-height);
  pointer-events: none;
  /* Opaque at the top, dissolving under the title: there the image is at most ~35 % visible, so the title keeps
     the page's own text colour and contrast in both themes. */
  --page-hero-fade: linear-gradient(to bottom, #000 0%, rgb(0 0 0 / .9) 30%, rgb(0 0 0 / .35) 62%, transparent 100%);
  mask-image: var(--page-hero-fade);
}
/* Capped by the page frame: the sides dissolve as well, so the image has no hard edge beside the text. */
.page-hero[data-width="frame"] {
  width: min(var(--page-hero-frame, 960px), 100%);
  margin-inline: auto;
  mask-image: var(--page-hero-fade), linear-gradient(to right, transparent, #000 8%, #000 92%, transparent);
  mask-composite: intersect;
}
/* The workspace, but never wider than a page frame (--atlas-page-max): on 2560 and 3440 px a 32 : 11 drawing would
   otherwise be enlarged into a blurred strip. Where the cap bites, the sides dissolve as in the frame variant. */
.page-hero[data-width="workspace"] { width: min(var(--atlas-page-max, 1600px), 100%); margin-inline: auto; }
@container workspace-content (min-width: 1601px) {
  .page-hero[data-width="workspace"] {
    mask-image: var(--page-hero-fade), linear-gradient(to right, transparent, #000 10%, #000 90%, transparent);
    mask-composite: intersect;
  }
}
.page-hero-image { position: absolute; inset: 0; }
.page-hero-image :deep(.space-cover-image) { object-position: center 35%; }
/* An untinted photo is dimmed a little in the dark theme, so it does not glare above dark text areas. */
:global(:is(:root, .atlas)[data-mode="dark"] .page-hero .space-cover[data-cover="photo"] .space-cover-image) { filter: brightness(.78) saturate(.9); }
@media print { .page-hero { display: none; } }
</style>
