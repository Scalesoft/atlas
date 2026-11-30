<script setup lang="ts">
import { ref, watch } from "vue";
import type { Space } from "../../../../api";
import { animateAtlas, motionMs, prefersReducedMotion } from "../../../../motion/aiMotion";
import AtlasIcon from "../../../AtlasIcon.vue";
import PageHeaderCover from "./PageHeaderCover.vue";

/** PROTOTYPE: a page as the workspace shows it (bar, header, text), with or without the header image. Local data only. */
export interface HeroImage { src: string; tinted: boolean; space: Pick<Space, "id" | "icon" | "color"> }
const props = defineProps<{ title: string; spaceName: string; icon: string | null; color: string | null; hero: HeroImage | null; width: "frame" | "workspace" }>();

// The header's room changes at once and the header and text glide from where they were (FLIP on `translate`):
// animating padding-top would lay out the whole article every frame.
const header = ref<HTMLElement>(), body = ref<HTMLElement>();
let before = 0;
watch(() => !!props.hero, () => { before = header.value?.getBoundingClientRect().top ?? 0; }, { flush: "pre" });
watch(() => !!props.hero, () => {
  const el = header.value;
  if (!el) return;
  const delta = before - el.getBoundingClientRect().top;
  if (!delta) return;
  const reduced = prefersReducedMotion(el);
  const frames: Keyframe[] = [{ translate: `0 ${delta}px`, ...(reduced ? { opacity: 0.4 } : {}) }, { translate: "0 0", ...(reduced ? { opacity: 1 } : {}) }];
  for (const part of [el, body.value]) animateAtlas(part, frames, { duration: motionMs(el, "--atlas-motion-slow") });
}, { flush: "post" });
</script>

<template>
  <div class="ph-content">
    <div class="ph-bar"><span class="ph-crumbs"><AtlasIcon name="book-open" :size="14" />{{ spaceName }} <span aria-hidden="true">›</span> Provoz <span aria-hidden="true">›</span> {{ title }}</span><span class="ph-bar-actions"><span class="ph-chip">Upravit</span><span class="ph-chip is-primary">Publikovat</span></span></div>
    <div class="ph-page" :class="{ 'has-hero': !!hero }" :data-width="width">
      <Transition name="ph-hero">
        <PageHeaderCover v-if="hero" :key="hero.src + hero.tinted + hero.space.color" :space="hero.space" :src="hero.src" :tinted="hero.tinted" :width="width" />
      </Transition>
      <header ref="header" class="ph-header">
        <h1 class="ph-title"><span v-if="icon" class="ph-title-icon" :data-color="color" aria-hidden="true"><AtlasIcon :name="icon" :size="22" /></span><span class="ph-title-text">{{ title }}</span></h1>
        <div class="ph-meta">
          <span class="ph-badge">Publikováno</span>
          <time>Upraveno 27. 11. 2026 14:05</time>
          <span>Jana Nováková</span>
          <slot name="meta" />
        </div>
        <slot name="panel" />
      </header>
      <section ref="body" class="ph-body">
        <p class="ph-lead">Postup pro denní a týdenní zálohy aplikačních serverů a databází, obnovení ze zálohy a kontrolu, že zálohy skutečně proběhly.</p>
        <h2>Rozsah</h2>
        <p>Zálohují se všechny produkční servery v síti DC1 a databáze PostgreSQL. Testovací prostředí se zálohuje jen týdně.</p>
        <h2>Denní záloha</h2>
        <ul><li>Snapshot svazků v 01:00, uchovává se 14 dní.</li><li>Logický export databází ve 02:00 na úložiště záloh.</li><li>Kontrolní součet a zpráva do kanálu provozu.</li></ul>
        <h2>Obnovení</h2>
        <p>Obnovení začíná vždy na izolovaném serveru. Postup a kontakty na pohotovost jsou v sekci Pohotovost.</p>
        <h2>Kontrola</h2>
        <p>Jednou měsíčně se náhodně vybraná záloha obnoví a výsledek se zapíše do tabulky kontrol.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* The workspace: a container like .workspace-content, so the image and the header follow the room, not the screen. */
.ph-content { position: relative; flex: 1; min-width: 0; height: 100%; overflow: auto; container: workspace-content / inline-size; background: var(--surface); color: var(--text); }
.ph-bar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 48px; padding: 0 16px; border-bottom: 1px solid var(--line); background: var(--surface); font-size: 13px; color: var(--muted); }
.ph-crumbs { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ph-bar-actions { display: flex; gap: 8px; flex: none; }
.ph-chip { padding: 4px 10px; border: 1px solid var(--line); border-radius: 8px; color: var(--text); }
.ph-chip.is-primary { border-color: var(--accent); background: var(--accent); color: var(--accent-contrast, #fff); }
.ph-page {
  position: relative;
  /* Reserved from the room alone, so nothing moves when the image arrives (Fast first). */
  --page-hero-height: clamp(150px, 19cqi, 280px);
  --page-hero-frame: 960px;
  --ph-measure: 720px;
  --ph-gutter: 40px;
}
.ph-header { position: relative; z-index: 1; padding-top: 32px; padding-bottom: 8px; }
/* The title sits on the lower, dissolving part of the image. Screen only: in print the image is gone and the header keeps its own room. */
@media screen { .ph-page.has-hero .ph-header { padding-top: calc(var(--page-hero-height) * .6); } }
.ph-header > *, .ph-body > * { width: calc(100% - 2 * var(--ph-gutter)); max-width: var(--ph-measure); margin-inline: auto; }
.ph-title { display: flex; align-items: center; gap: 12px; margin-block: 0 8px; font-size: 34px; line-height: 1.2; letter-spacing: -.02em; font-weight: 700; }
/* A halo in the page's own colour: lines of a drawing or a busy photo never cut through the letters. */
.ph-page.has-hero .ph-title-text { text-shadow: 0 0 18px var(--surface), 0 0 4px var(--surface); }
.ph-title-icon { display: inline-grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 10px; background: oklch(from var(--surface) l c h / .7); color: oklch(55% calc(var(--ac, .1) * 1) var(--ah, 220)); box-shadow: inset 0 0 0 1px var(--line); }
.ph-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; color: var(--muted); font-size: 13px; }
.ph-badge { padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--success, #2f855a) 14%, transparent); color: var(--success, #2f855a); font-size: 12px; }
.ph-body { position: relative; z-index: 1; padding: 20px 0 48px; font-size: 15px; line-height: 1.65; }
.ph-body h2 { margin-block: 22px 6px; font-size: 20px; }
.ph-body p, .ph-body ul { margin-block: 0 10px; }
.ph-lead { color: var(--muted); }
/* The image enters and leaves as a fade; the header and text glide to their new room (script). */
.ph-hero-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out); }
.ph-hero-leave-active { transition: opacity var(--atlas-motion-base) var(--atlas-ease-in); }
.ph-hero-enter-from, .ph-hero-leave-to { opacity: 0; }
@container workspace-content (max-width: 680px) {
  .ph-page { --ph-gutter: 20px; }
  .ph-bar-actions { display: none; }
}
/* A phone-sized room (not a desktop with the sidebar and dock open): the lower band and title. */
@container workspace-content (max-width: 480px) {
  .ph-page { --page-hero-height: 132px; }
  .ph-title { font-size: 28px; }
}
@media print { .ph-page.has-hero .ph-title-text { text-shadow: none; } }
</style>
