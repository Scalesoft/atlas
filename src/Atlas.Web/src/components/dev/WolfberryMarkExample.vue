<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ReleaseMark from "../release/ReleaseMark.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";
import { Button } from "../ui/button";
import { useGalleryMotion } from "./galleryMotion";
import steps from "./assets/wolfberry-mark/steps.svg?raw";
import cycle from "./assets/wolfberry-mark/cycle.svg?raw";
import diagram from "./assets/wolfberry-mark/diagram.svg?raw";

// Prototype of the 5.4 „Woven Wolfberry“ mark (tooling/brand/wolfberry-mark.mjs, docs/wolfberry-mark-5.4.md): the splash shows a
// blueprint of the wolfberry's growth from bud to fruit (A), the small places the finished twig (C, assets/brand/wolfberry-icon.svg). Drawn inline like ReleaseMark draws a mark, so the motion
// starts on mount; each copy gets its own ids, because the same SVG stands on the page twice (light and dark).
const variants = [
  { id: "steps", title: "A · Výkres po krocích (velká značka)", svg: steps,
    text: "Jako by konstruktér motorů kreslil diagram do učebnice biologie: vlasové modré čáry, konstrukční osy, pozice s čísly kroků, přípojné body na šipkách, kóty. Vždy jsou vidět dva kroky diagramu. Šipka doroste k novému políčku, to ukáže úchyty jako v editoru a stav z předchozího políčka se v něm na místě posune dál (poupě → květ → zelená bobule → zralá bobule v řezu se semínky). Pak diagram popojede, starší políčko se schová a přijde další krok. Na konci odlesk a záblesky." },
  { id: "diagram", title: "C · Diagram, z něhož vyroste větvička (malá značka)", svg: diagram,
    text: "Shora dolů rostoucí vývojový diagram (kořen, sběrnice, rozhodovací kosočtverec, čtyři uzly) se promění ve větvičku: uzly v bobule, šipky v kalichy, kosočtverec v rozvětvení. Světlo proběhne od kořene ke každé bobuli a ta dozraje. Hotová věc k výkresu A: ukazuje se jako ikona a vodoznak." },
  { id: "cycle", title: "B · Barevná smyčka (předchozí kolo, nepoužije se)", svg: cycle,
    text: "Tři barevná políčka ve smyčce: fialový květ, zelená a červená bobule, šipky s lístky. Obsah se mění na místě, poslední šipka uzavře smyčku." },
] as const;

let instances = 0;
/** One copy of a variant with its own ids (as ReleaseMark does). */
function copy(svg: string) {
  const suffix = `g${++instances}`;
  return [...svg.matchAll(/\bid="([^"]+)"/g)].reduce((out, [, id]) => out.replaceAll(`id="${id}"`, `id="${id}-${suffix}"`).replaceAll(`#${id})`, `#${id}-${suffix})`), svg);
}

const run = ref(0);
// The copies are made once per replay: a copy made in the template would be a new string on every render and restart every mark.
const copies = computed(() => { void run.value; return { variants: variants.map(variant => [copy(variant.svg), copy(variant.svg)]), small: [16, 24, 32, 48, 64, 16].map(() => copy(diagram)) }; });
// The gallery header's „Zpomalit 3×“ and „Omezený pohyb“: slowing down sets the playback rate of the mark's own animations; reduced
// motion is the [data-still] path of every release mark. Each switch replays.
const { slow, reduced: still } = useGalleryMotion();
const root = ref<HTMLElement>();
watch([slow, still], () => run.value++);
watch(run, async () => { await nextTick(); root.value?.getAnimations({ subtree: true }).forEach(animation => { animation.playbackRate = slow.value ? 1 / 3 : 1; }); }, { flush: "post", immediate: true });
// The marks play once; replay them whenever the variants scroll into view, so a reader who scrolls down still sees the motion.
let seen = true;
const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting && !seen) run.value++; seen = entry.isIntersecting; }, { threshold: 0.5 });
onMounted(() => { if (root.value) observer.observe(root.value); });
onBeforeUnmount(() => observer.disconnect());
</script>

<template>
  <SettingsPage title="Značka 5.4 Woven Wolfberry" description="Výkres a hotová věc: na úvodní obrazovce po aktualizaci běží technický výkres, jak z poupěte roste plod (A); v seznamu vydání a v ikoně je hotová větvička (C). Snímky a časová osa jsou v docs/wolfberry-mark-5.4.md.">
    <SettingsSection title="Kde se která ukáže" description="ReleaseMark se skutečnými soubory: hero je assets/brand/wolfberry.svg, vodoznak a ikona wolfberry-icon.svg.">
      <div class="wolfberry-places">
        <figure><ReleaseMark :key="`h${run}`" mark="wolfberry" variant="hero" /><figcaption>hero · úvodní obrazovka a obálka vydání</figcaption></figure>
        <figure class="wolfberry-entry"><ReleaseMark :key="`w${run}`" mark="wolfberry" variant="watermark" class="wolfberry-watermark" /><strong>Atlas 5.4 · Woven Wolfberry</strong><figcaption>watermark · záznam v „Co je nového“</figcaption></figure>
        <figure><span class="wolfberry-notice"><ReleaseMark :key="`i${run}`" mark="wolfberry" variant="icon" />Je k dispozici Atlas 5.4</span><figcaption>icon 20 px · hláška o nové verzi</figcaption></figure>
      </div>
    </SettingsSection>
    <SettingsSection title="Varianty" description="A je velká značka, C malá. B je předchozí kolo pro srovnání.">
      <div class="wolfberry-actions">
        <Button type="button" data-wolfberry-replay @click="run++">Přehrát znovu</Button>
      </div>
      <p class="wolfberry-note">Přepínače „Zpomalit 3×“ a „Omezený pohyb“ v záhlaví galerie platí i tady. Omezený pohyb ukazuje, co uvidí čtenář s <code>prefers-reduced-motion</code> nebo s volbou Atlasu: jen 160 ms prolnutí do hotového diagramu.</p>
      <div ref="root" class="wolfberry-variants" :data-still="still || undefined">
        <article v-for="(variant, i) in variants" :key="`${variant.id}-${run}`" class="wolfberry-variant" :data-variant="variant.id">
          <h3>{{ variant.title }}</h3>
          <div class="wolfberry-tiles">
            <div class="wolfberry-tile" aria-hidden="true" v-html="copies.variants[i][0]" />
            <div class="wolfberry-tile is-dark" data-mode="dark" aria-hidden="true" v-html="copies.variants[i][1]" />
          </div>
          <p class="wolfberry-note">{{ variant.text }}</p>
        </article>
      </div>
    </SettingsSection>

    <SettingsSection title="Malé velikosti" description="Hotová větvička C v malém, bez ořezu okraje, který ikona ReleaseMark dělá; 16 px je jako ikona v záložce prohlížeče.">
      <div class="wolfberry-sizes">
        <span v-for="(size, i) in [16, 24, 32, 48, 64]" :key="size" class="wolfberry-size" data-still>
          <span class="wolfberry-raw" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true" v-html="copies.small[i]" /><small>{{ size }} px</small>
        </span>
        <span class="wolfberry-tab" aria-hidden="true">
          <span class="wolfberry-raw" style="width: 16px; height: 16px" data-still v-html="copies.small[5]" />
          <span>Co je nového · Atlas</span>
        </span>
      </div>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.wolfberry-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.wolfberry-note { max-width: 70ch; color: var(--muted); font-size: 13px; line-height: 1.5; }
.wolfberry-variants { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
.wolfberry-variant h3 { margin: 0 0 8px; font-size: 15px; }
.wolfberry-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.wolfberry-tile { aspect-ratio: 1; border: 1px solid var(--line); border-radius: var(--st-radius, 14px); background: #fff; }
.wolfberry-tile.is-dark { background: #14161c; border-color: #14161c; }
.wolfberry-tile :deep(svg), .wolfberry-raw :deep(svg) { display: block; width: 100%; height: 100%; }
.wolfberry-sizes { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 20px; }
.wolfberry-size { display: inline-flex; flex-direction: column; align-items: center; gap: 6px; color: var(--muted); }
.wolfberry-raw { display: block; }
.wolfberry-places { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; align-items: start; }
.wolfberry-places figure { display: flex; flex-direction: column; gap: 8px; margin: 0; }
.wolfberry-places figcaption { color: var(--muted); font-size: 13px; }
.wolfberry-entry { position: relative; overflow: hidden; min-height: 240px; padding: 16px; border: 1px solid var(--line); border-radius: var(--st-radius, 14px); }
.wolfberry-watermark { position: absolute; top: -20px; right: -40px; }
.wolfberry-entry figcaption { margin-top: auto; }
.wolfberry-notice { display: inline-flex; align-items: center; gap: 8px; width: fit-content; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); font-size: 13px; }
.wolfberry-tab { display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border: 1px solid var(--line); border-bottom: 0; border-radius: 10px 10px 0 0; background: var(--surface); font-size: 13px; }
</style>
