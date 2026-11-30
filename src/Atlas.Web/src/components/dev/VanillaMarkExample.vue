<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { parseReleaseNote, releaseNotes } from "../../whatsNew/releaseNotes";
import WhatsNewPage from "../WhatsNewPage.vue";
import ReleaseMark from "../release/ReleaseMark.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";
import { Button } from "../ui/button";
import { useGalleryMotion } from "./galleryMotion";
import blossom from "./assets/vanilla-mark/blossom.svg?raw";
import bloom from "./assets/vanilla-mark/bloom.svg?raw";
import strands from "./assets/vanilla-mark/strands.svg?raw";
import swirl from "./assets/vanilla-mark/swirl.svg?raw";
import orchid from "./assets/vanilla-mark/orchid.svg?raw";

// Prototype of the 5.3 „Vivid Vanilla“ mark (tooling/brand/vanilla-mark.mjs, docs/vanilla-mark-5.3.md): the chosen direction E (the orchid
// fades and a bunch of three pods grows from it), its predecessor D (ink from the flower) and the first three ways the colour gets into the pod, before one goes into assets/brand/vanilla.svg.
// The variants are drawn inline like ReleaseMark draws a mark, so their motion starts on mount; each copy gets its own ids, because the
// same SVG stands on the page twice (light and dark).
const variants = [
  { id: "blossom", title: "E · Orchidej a trs lusků (výchozí)", svg: blossom,
    text: "Uprostřed rozkvete velká vanilková orchidej a její lístky i pysk se jeden po druhém zbarví. Pak odkvete, stáhne se na vršek stonku a vyroste z ní trs tří štíhlých lusků. Barva z jejího středu do nich vteče a víří, za ní vyrostou semínka. Lusky se vyloupnou (stín, lesk, záře) a přejede po nich odlesk." },
  { id: "bloom", title: "D · Inkoust z květu", svg: bloom,
    text: "B a C dohromady: na konci lusku rozkvete orchidej a lístky dostanou barvy; z květu vytékají kapky barvy, víří nahoru lusku a usadí se, za nimi vyrostou semínka. Barva se slije, lusk se „vyloupne“ (krátké zvětšení, stín, lesk, jemná záře) a květ zůstane." },
  { id: "strands", title: "A · Tahy podél rýh", svg: strands,
    text: "Barva steče od stopky po každé rýze a po obou bocích lusku, v čele každého tahu bílý bod. Nejbližší čárovému stylu ostatních značek a nejčitelnější v malé velikosti." },
  { id: "swirl", title: "B · Inkoust v mléce", svg: swirl,
    text: "Do lusku kápne sedm barev, zavíří, proplétají se a usadí se každá na své místo, pak se slijí do čisté duhy a rýhy chytí barvu. Nejvíc „vivid“, nejvíc WOW." },
  { id: "orchid", title: "C · Z květu orchideje", svg: orchid,
    text: "Na konci lusku rozkvete vanilková orchidej, každý okvětní lístek dostane jednu barvu a květ ji vlije do lusku až ke stopce; pak odkvete a zůstane jizvička. Příběh: vanilka je plod orchideje." },
] as const;

let instances = 0;
/** One copy of a variant with its own ids (as ReleaseMark does). */
function copy(svg: string) {
  const suffix = `g${++instances}`;
  return [...svg.matchAll(/\bid="([^"]+)"/g)].reduce((out, [, id]) => out.replaceAll(`id="${id}"`, `id="${id}-${suffix}"`).replaceAll(`#${id})`, `#${id}-${suffix})`), svg);
}

const run = ref(0);
// The copies are made once per replay: a copy made in the template would be a new string on every render (Přehrát splash znovu),
// and v-html would restart every mark at the normal speed.
const copies = computed(() => { void run.value; return { variants: variants.map(variant => [copy(variant.svg), copy(variant.svg)]), small: [16, 24, 32, 48, 64, 16].map(() => copy(blossom)) }; });
// The gallery header's „Zpomalit 3×“ and „Omezený pohyb“: the mark's timeline is its own (seconds, not motion tokens), so slowing it
// down sets the playback rate of its animations; reduced motion is the [data-still] path of every release mark. Each switch replays.
const { slow, reduced: still } = useGalleryMotion();
const root = ref<HTMLElement>();
watch([slow, still], () => run.value++);
watch(run, async () => { await nextTick(); root.value?.getAnimations({ subtree: true }).forEach(animation => { animation.playbackRate = slow.value ? 1 / 3 : 1; }); }, { flush: "post", immediate: true });

const splash = ref(0);
const note = parseReleaseNote("5.3.0", "codename: Vivid Vanilla\nmark: vanilla\n\n*15. 1. 2027*\n\n### Hlavně\n"
  + "Ukázkový text: barevnější Atlas, ve kterém je vidět, kdo co umí a co na čem závisí.\n"
  + "- **Znalosti:** ukázková karta.\n- **Kanban:** ukázková karta.\n- **Závislosti:** ukázková karta.\n- **Obrázek v záhlaví:** ukázková karta.\n");
const notes = [note, ...releaseNotes];
const dark = document.documentElement.dataset.mode === "dark";
</script>

<template>
  <SettingsPage title="Značka 5.3 Vivid Vanilla (prototyp)" description="Vanilkový lusk ve stylu Bloom se promíchá do duhy a na konci po něm jednou přejede odlesk. Tři varianty míchání se stejným výsledkem; doporučení a snímky jsou v docs/vanilla-mark-5.3.md.">
    <SettingsSection title="Varianty" description="Výchozí je E, D je jeho předchůdce. A–C jsou první návrhy pro srovnání a končí stejně: duhový lusk, jehož duha pokračuje z barev loga (fialová, modrá, tyrkysová) přes zelenou a zlatou do korálové a růžové; pak jeden odlesk a klid.">
      <div class="vanilla-actions">
        <Button type="button" data-vanilla-replay @click="run++">Přehrát znovu</Button>
      </div>
      <p class="vanilla-note">Přepínače „Zpomalit 3×“ a „Omezený pohyb“ v záhlaví galerie platí i tady. Omezený pohyb ukazuje, co uvidí čtenář s <code>prefers-reduced-motion</code> nebo s volbou Atlasu: žádné míchání ani odlesk, jen 160 ms prolnutí do hotové duhy.</p>
      <div ref="root" class="vanilla-variants" :data-still="still || undefined">
        <article v-for="(variant, i) in variants" :key="`${variant.id}-${run}`" class="vanilla-variant" :data-variant="variant.id">
          <h3>{{ variant.title }}</h3>
          <div class="vanilla-tiles">
            <div class="vanilla-tile" aria-hidden="true" v-html="copies.variants[i][0]" />
            <div class="vanilla-tile is-dark" data-mode="dark" aria-hidden="true" v-html="copies.variants[i][1]" />
          </div>
          <p class="vanilla-note">{{ variant.text }}</p>
        </article>
      </div>
    </SettingsSection>

    <SettingsSection title="Malé velikosti" description="Hotový stav v malém. Ikona 20 px je ReleaseMark variant icon v hlášce o nové verzi (whatsNew/notice.ts); 16 px je jako ikona v záložce prohlížeče.">
      <div class="vanilla-sizes">
        <span class="vanilla-size"><ReleaseMark :key="`i${run}`" mark="vanilla" variant="icon" /><small>icon 20 px</small></span>
        <span v-for="(size, i) in [16, 24, 32, 48, 64]" :key="size" class="vanilla-size" data-still>
          <span class="vanilla-raw" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true" v-html="copies.small[i]" /><small>{{ size }} px</small>
        </span>
        <span class="vanilla-tab" aria-hidden="true">
          <span class="vanilla-raw" style="width: 16px; height: 16px" data-still v-html="copies.small[5]" />
          <span>Co je nového · Atlas</span>
        </span>
      </div>
    </SettingsSection>

    <SettingsSection title="Na splashi po aktualizaci" description="Skutečný WhatsNewPage s vymyšleným popisem verze 5.3.0 (mark: vanilla), ukázkové karty. Ukazuje assets/brand/vanilla.svg, tedy výchozí variantu E.">
      <div class="vanilla-actions"><Button type="button" variant="outline" @click="splash++">Přehrát splash znovu</Button></div>
      <WhatsNewPage :key="`s${splash}`" current="5.3.0" since="5.2.2" :notes="notes" :dark="dark" />
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.vanilla-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.vanilla-note { max-width: 70ch; color: var(--muted); font-size: 13px; line-height: 1.5; }
.vanilla-variants { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
.vanilla-variant h3 { margin: 0 0 8px; font-size: 15px; }
.vanilla-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.vanilla-tile { aspect-ratio: 1; border: 1px solid var(--line); border-radius: var(--st-radius, 14px); background: #fff; }
.vanilla-tile.is-dark { background: #14161c; border-color: #14161c; }
.vanilla-tile :deep(svg), .vanilla-raw :deep(svg) { display: block; width: 100%; height: 100%; }
.vanilla-sizes { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 20px; }
.vanilla-size { display: inline-flex; flex-direction: column; align-items: center; gap: 6px; color: var(--muted); }
.vanilla-raw { display: block; }
.vanilla-tab { display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border: 1px solid var(--line); border-bottom: 0; border-radius: 10px 10px 0 0; background: var(--surface); font-size: 13px; }
</style>
