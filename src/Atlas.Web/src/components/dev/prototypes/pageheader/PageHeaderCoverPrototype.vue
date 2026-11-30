<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import type { Space } from "../../../../api";
import type { SpaceCoverChoice } from "../../../../spaceCover";
import { findSpaceCovers } from "../../../../spaceCoverCatalog";
import { spaceCoverDrawingUrl } from "../../../../spaceCoverDrawings";
import AtlasIcon from "../../../AtlasIcon.vue";
import SpaceCoverGallery from "../../../library/SpaceCoverGallery.vue";
import SpaceCoverImage from "../../../library/SpaceCoverImage.vue";
import WorkspaceSidePanel from "../../../WorkspaceSidePanel.vue";
import AppearancePicker from "../../../settings/AppearancePicker.vue";
import InlineReveal from "../../../settings/InlineReveal.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import SettingsPage from "../../../settings/SettingsPage.vue";
import SettingsRow from "../../../settings/SettingsRow.vue";
import SettingsSection from "../../../settings/SettingsSection.vue";
import { Button } from "../../../ui/button";
import { Switch } from "../../../ui/switch";
import { galleryDrawing } from "../../refresh/libraryGalleryData";
import PrototypeArticle, { type HeroImage } from "./PrototypeArticle.vue";

// PROTOTYPE 5.3 (dev gallery only): the header image of a page. Everything is local; nothing is saved or fetched.

/** A stand-in for an uploaded photo (a space upload or an image attached to the page): colourful, so the untinted case is honest. */
function photo(hue: number) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 550'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${hue} 70% 62%)'/><stop offset='.7' stop-color='hsl(${hue + 30} 80% 78%)'/><stop offset='1' stop-color='hsl(${hue + 45} 85% 86%)'/></linearGradient></defs>`
    + `<rect width='1600' height='550' fill='url(#s)'/><circle cx='1180' cy='250' r='90' fill='hsl(${hue + 50} 95% 90%)'/>`
    + `<path d='M0 360 260 230 470 330 720 180 980 320 1210 220 1600 340V550H0z' fill='hsl(${hue - 30} 35% 42%)'/>`
    + `<path d='M0 430 300 330 560 420 860 300 1130 410 1400 340 1600 400V550H0z' fill='hsl(${hue - 40} 40% 28%)'/>`
    + `<path d='M0 500 400 440 800 500 1200 450 1600 490V550H0z' fill='hsl(${hue - 50} 45% 18%)'/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type Cover = { kind: "drawing"; key: string } | { kind: "photo"; src: string; tinted: boolean };
interface DemoSpace { id: string; name: string; icon: string; color: string; cover: Cover; label: string }
const spaces: DemoSpace[] = [
  { id: "ops", name: "Runbooky a provoz", icon: "server", color: "teal-2", cover: { kind: "drawing", key: "it-backup" }, label: "Kresba · tyrkysová" },
  { id: "sales", name: "Obchod", icon: "handshake", color: "amber-2", cover: { kind: "drawing", key: "ops-sales" }, label: "Kresba · jantarová" },
  { id: "office", name: "Kancelář Brno", icon: "building", color: "indigo-2", cover: { kind: "photo", src: photo(210), tinted: false }, label: "Fotografie" },
  { id: "office-tint", name: "Kancelář Brno", icon: "building", color: "violet-2", cover: { kind: "photo", src: photo(210), tinted: true }, label: "Fotografie · sladěná" },
];
const coverSrc = (cover: Cover) => (cover.kind === "drawing" ? spaceCoverDrawingUrl(cover.key) ?? "" : cover.src);
const coverTinted = (cover: Cover) => cover.kind === "drawing" || cover.tinted;

// ---- The space setting (Nastavení prostoru › Vzhled), saved at once like the space image itself.
const spaceId = ref("ops");
const space = computed(() => spaces.find((item) => item.id === spaceId.value)!);
// Off by default (spec): an update changes no existing page.
const spaceSetting = ref<"off" | "cover">("off");
const spaceSettingOptions = [
  { value: "off", label: "Vypnuto", description: "Stránky nemají obrázek v záhlaví, pokud si ho samy nenastaví." },
  { value: "cover", label: "Obrázek prostoru", description: "Nad názvem každé stránky je obrázek prostoru, který se rozplývá do stránky." },
];

// ---- The page override, in the page's appearance panel next to its icon and colour. Saved on Použít, like the icon.
type PageMode = "inherit" | "custom" | "none";
interface PageLook { icon: string; color: string; mode: PageMode; source: "catalog" | "attachment"; catalogKey: string; attachment: string; tinted: boolean }
const title = "Zálohování serverů";
const saved = reactive<PageLook>({ icon: "database-backup", color: "teal-2", mode: "inherit", source: "catalog", catalogKey: "it-storage", attachment: "photo", tinted: false });
const draft = reactive<PageLook>({ ...saved });
const panelOpen = ref(false);
const look = computed(() => (panelOpen.value ? draft : saved));
const modeOptions = computed(() => [
  { value: "inherit", label: "Podle prostoru", description: spaceSetting.value === "cover" ? "Obrázek prostoru" : "Prostor obrázek nepoužívá" },
  { value: "custom", label: "Vlastní obrázek" },
  { value: "none", label: "Bez obrázku" },
]);
const sourceOptions = [{ value: "catalog", label: "Kresba z katalogu" }, { value: "attachment", label: "Obrázek z příloh stránky" }];
const attachments = [
  { id: "photo", name: "serverovna.jpg", src: photo(195) },
  { id: "diagram", name: "schema-zaloh.png", src: galleryDrawing("servers") },
];
// "Automaticky" of the gallery picks by the page's title, as the space picks by its name.
const autoKey = findSpaceCovers("zálohy", "")[0]?.id ?? null;
const modeRow = ref<{ $el: HTMLElement }>();
// „Bez obrázku“ in the gallery closes it, so arrows only walk over it (they select in a radio group): a click, Enter or
// Space takes it, and the focus moves to the mode it switched instead of falling out of the collapsed gallery.
async function chooseNone() {
  draft.mode = "none";
  await nextTick();
  modeRow.value?.$el.querySelector<HTMLElement>('[role="radio"][data-state="checked"]')?.focus();
}
function chooseDrawing(choice: SpaceCoverChoice, byKey: boolean) {
  if (choice.source === "None") { if (!byKey) void chooseNone(); }
  else draft.catalogKey = choice.source === "Auto" ? autoKey ?? draft.catalogKey : choice.catalogKey ?? draft.catalogKey;
}
function togglePanel() {
  if (panelOpen.value) { panelOpen.value = false; return; }
  Object.assign(draft, saved);
  panelOpen.value = true;
}
function apply() { Object.assign(saved, draft); panelOpen.value = false; }

/** What the page shows: its own choice, else the space's setting. Drawings are tinted in the space's colours. */
const hero = computed<HeroImage | null>(() => {
  const s = space.value;
  const tintSpace = { id: s.id, icon: s.icon, color: s.color };
  const page = look.value;
  if (page.mode === "none") return null;
  if (page.mode === "custom") {
    if (page.source === "catalog") return { src: spaceCoverDrawingUrl(page.catalogKey) ?? "", tinted: true, space: tintSpace };
    const file = attachments.find((item) => item.id === page.attachment)!;
    return { src: file.src, tinted: page.tinted, space: tintSpace };
  }
  return spaceSetting.value === "cover" ? { src: coverSrc(s.cover), tinted: coverTinted(s.cover), space: tintSpace } : null;
});
const heroOrigin = computed(() => (look.value.mode === "custom" ? "Vlastní obrázek stránky" : look.value.mode === "none" ? "Bez obrázku (stránka)" : hero.value ? `Obrázek prostoru ${space.value.name}` : "Bez obrázku (prostor)"));

// ---- Demo controls: theme, width variant, screen, sidebar, dock.
const mode = ref<"light" | "dark">("light");
const width = ref<"frame" | "workspace">("workspace");
const screen = ref("1440");
const sidebar = ref(true);
const dock = ref(false);
const screens = ["390", "1280", "1440", "1920", "2560", "3440"].map((value) => ({ value, label: value === "390" ? "Telefon 390" : `${value} px` }));
const widthOptions = [{ value: "workspace", label: "Celá pracovní plocha (nejvýš 1600 px)" }, { value: "frame", label: "Rámec stránky (960 px)" }];
const themeOptions = [{ value: "light", label: "Světlý" }, { value: "dark", label: "Tmavý" }];
// The stage is the workspace: the screen without the sidebar (280 px), none on a phone.
const stageWidth = computed(() => Number(screen.value) - (sidebar.value && screen.value !== "390" ? 280 : 0));
const stageHeight = computed(() => (screen.value === "390" ? 760 : 640));
const viewport = ref<HTMLElement>();
const room = ref(1000);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver((entries) => { room.value = Math.floor((entries[0]?.contentRect.width ?? 1002) - 2); });
  // The room of the section, not of the box itself: the box narrows to the scaled stage.
  if (viewport.value?.parentElement) observer.observe(viewport.value.parentElement);
});
onBeforeUnmount(() => observer?.disconnect());
// Wider workspaces are drawn at their real width and scaled down to fit, so 2560 and 3440 look as they will.
const scale = computed(() => Math.min(1, room.value / stageWidth.value));

const previews = [
  { mode: "light", space: spaces[0]!, note: "Kresba, světlý" },
  { mode: "dark", space: spaces[0]!, note: "Kresba, tmavý" },
  { mode: "light", space: spaces[2]!, note: "Fotografie, světlý" },
  { mode: "dark", space: spaces[2]!, note: "Fotografie, tmavý" },
  { mode: "light", space: spaces[3]!, note: "Fotografie sladěná, světlý" },
  { mode: "dark", space: spaces[1]!, note: "Kresba jantarová, tmavý" },
] as const;
const previewHero = (s: DemoSpace): HeroImage => ({ src: coverSrc(s.cover), tinted: coverTinted(s.cover), space: { id: s.id, icon: s.icon, color: s.color } });
</script>

<template>
  <SettingsPage title="Prototyp: obrázek v záhlaví stránky" description="Návrh pro 5.3, jen v galerii. Obrázek leží za horní částí stránky, název stojí na jeho spodní části a obrázek se rozplývá do pozadí stránky. Není povinný: zapíná se v nastavení prostoru a stránka ho může změnit ve svém vzhledu. Data jsou ukázková a nic se neukládá.">
    <SettingsSection title="Nastavení prostoru › Vzhled" icon="palette" description="Nová řádka pod obrázkem prostoru (SpaceCoverField). Ukládá se hned jako obrázek prostoru. Výchozí hodnota je Vypnuto, takže aktualizace žádný prostor nezmění.">
      <div class="ph-space-row">
        <SpaceCoverImage class="ph-space-thumb" :space="{ id: space.id, icon: space.icon, color: space.color, cover: { source: 'Upload', catalogKey: null, version: null, tinted: coverTinted(space.cover) } }" :src="coverSrc(space.cover)" instant :mark-size="60" />
        <div class="ph-space-pick"><span class="ph-space-name">{{ space.name }}</span><OptionPills v-model="spaceId" :options="spaces.map(item => ({ value: item.id, label: item.label }))" label="Ukázkový obrázek prostoru" /></div>
      </div>
      <SettingsRow label="Obrázek v záhlaví stránek" help="Stránka to může změnit ve svém vzhledu (Podle prostoru, Vlastní obrázek, Bez obrázku)." stacked :label-for="false">
        <OptionPills v-model="spaceSetting" :options="spaceSettingOptions" label="Obrázek v záhlaví stránek" hide-label />
      </SettingsRow>
    </SettingsSection>

    <SettingsSection title="Stránka" icon="file-text" description="Vzhled stránky otevřete tlačítkem Vzhled v řádku pod názvem. Panel ukazuje změnu hned na stránce; uloží se tlačítkem Použít, Zrušit ji vrátí.">
      <div class="ph-controls">
        <OptionPills v-model="mode" :options="themeOptions" label="Motiv" segmented />
        <OptionPills v-model="width" :options="widthOptions" label="Šířka obrázku" segmented />
        <OptionPills v-model="screen" :options="screens" label="Obrazovka" />
        <label class="ph-switch"><Switch v-model="sidebar" :disabled="screen === '390'" />Postranní panel otevřený</label>
        <Button variant="outline" :aria-expanded="dock" @click="dock = !dock"><AtlasIcon name="panel-right-close" :size="15" />{{ dock ? "Zavřít dok stránky" : "Otevřít dok stránky" }}</Button>
      </div>
      <p class="ph-note" role="status">Pracovní plocha {{ stageWidth }} px<template v-if="scale < 1">, zmenšeno na {{ Math.round(scale * 100) }} %</template> · {{ heroOrigin }}</p>
      <div ref="viewport" class="ph-viewport" :style="{ height: `${stageHeight * scale}px`, maxWidth: `${stageWidth * scale + 2}px` }">
        <div class="atlas settings-ui ph-stage" :data-mode="mode" :style="{ width: `${stageWidth}px`, height: `${stageHeight}px`, transform: `scale(${scale})` }">
          <PrototypeArticle :title="title" :space-name="space.name" :icon="look.icon" :color="look.color" :hero="hero" :width="width">
            <template #meta>
              <button type="button" class="ph-look" aria-controls="ph-look-panel" :aria-expanded="panelOpen" @click="togglePanel"><AtlasIcon name="palette" :size="14" />Vzhled</button>
            </template>
            <template #panel>
              <InlineReveal id="ph-look-panel" :open="panelOpen">
                <section class="ph-panel" aria-label="Vzhled stránky" @keydown.esc.stop="panelOpen = false" @keydown.ctrl.enter.prevent="apply">
                  <AppearancePicker v-model:icon="draft.icon" v-model:color="draft.color" variant="ink" :name="title" description="Vlastní ikona" icons-label="Ikona stránky" />
                  <SettingsRow ref="modeRow" label="Obrázek v záhlaví" stacked :label-for="false">
                    <OptionPills v-model="draft.mode" :options="modeOptions" label="Obrázek v záhlaví" hide-label />
                  </SettingsRow>
                  <InlineReveal :open="draft.mode === 'custom'">
                    <div class="ph-custom">
                      <OptionPills v-model="draft.source" :options="sourceOptions" label="Odkud" hide-label segmented />
                      <Transition name="st-fade" mode="out-in">
                      <SpaceCoverGallery v-if="draft.source === 'catalog'" :space="{ id: space.id, icon: space.icon, color: space.color }" :cover="{ source: 'Catalog', catalogKey: draft.catalogKey }" :auto-key="autoKey" @choose="chooseDrawing" @confirm="(choice) => choice.source === 'None' && chooseNone()" />
                      <div v-else class="ph-attachments">
                        <button v-for="file in attachments" :key="file.id" type="button" class="ph-attachment" :aria-pressed="draft.attachment === file.id" @click="draft.attachment = file.id">
                          <img :src="file.src" alt="" /><span>{{ file.name }}</span>
                        </button>
                        <p class="ph-note">Obrázky, které už jsou přílohou stránky. Nový obrázek přidáte jako přílohu (přetažením do stránky).</p>
                        <label class="ph-switch"><Switch v-model="draft.tinted" />Sladit do barev prostoru</label>
                      </div>
                      </Transition>
                    </div>
                  </InlineReveal>
                  <div class="ph-actions">
                    <Button @click="apply"><AtlasIcon name="check" :size="15" />Použít</Button>
                    <Button variant="ghost" @click="panelOpen = false">Zrušit</Button>
                  </div>
                </section>
              </InlineReveal>
            </template>
          </PrototypeArticle>
          <WorkspaceSidePanel v-model:open="dock" label="Dok stránky" :tabs="[{ id: 'outline', label: 'Obsah' }, { id: 'history', label: 'Historie' }]" active-tab="outline" :min-width="360" :default-width="380" :auto-focus="false">
            <ol class="ph-outline"><li>Rozsah</li><li>Denní záloha</li><li>Obnovení</li><li>Kontrola</li></ol>
          </WorkspaceSidePanel>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection title="Vedle sebe" icon="layout-grid" description="Stejná stránka s různými obrázky a v obou motivech, šířka 900 px. Název má vždy barvu textu stránky; pod ním je obrázek viditelný nejvýš z 35 % a kolem písma je jemná záře v barvě stránky.">
      <div class="ph-grid">
        <figure v-for="item in previews" :key="item.note" class="ph-mini">
          <div class="ph-mini-frame" inert><div class="atlas settings-ui ph-mini-stage" :data-mode="item.mode">
            <PrototypeArticle :title="title" :space-name="item.space.name" icon="database-backup" :color="item.space.color" :hero="previewHero(item.space)" width="workspace" />
          </div></div>
          <figcaption>{{ item.note }}</figcaption>
        </figure>
      </div>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.ph-space-row { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-bottom: 16px; }
.ph-space-thumb { width: 192px; aspect-ratio: 32 / 11; border-radius: 10px; flex: none; }
.ph-space-pick { display: grid; gap: 8px; min-width: 0; }
.ph-space-name { font-weight: 600; }
.ph-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; }
.ph-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
.ph-note { margin: 8px 0; color: var(--muted); font-size: 13px; }
.ph-viewport { position: relative; overflow: hidden; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg); }
/* transform also makes the stage the containing block of the dock when it floats (position: fixed). */
.ph-stage { display: flex; transform-origin: 0 0; background: var(--surface); }
.ph-stage :deep(.workspace-panel:not(.is-overlay)) { position: relative; top: 0; height: auto; align-self: stretch; }
.ph-stage :deep(.workspace-panel.is-overlay) { position: absolute; }
.ph-look { display: inline-flex; align-items: center; gap: 5px; border: 0; background: transparent; color: var(--muted); padding: 2px 4px; font: inherit; font-size: 12px; border-radius: 5px; cursor: pointer; transition: color var(--atlas-motion-fast) var(--atlas-ease-out), background-color var(--atlas-motion-fast) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.ph-look:active, .ph-attachment:active { scale: var(--atlas-press); }
@media (hover: hover) and (pointer: fine) { .ph-look:hover { color: var(--accent); background: var(--accent-soft); } }
.ph-look:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ph-panel { display: grid; gap: 14px; margin: 10px auto 6px; padding: 16px; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg); background: var(--surface); font-size: 13px; }
.ph-custom { display: grid; gap: 10px; padding-top: 2px; }
.ph-attachments { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; }
.ph-attachments .ph-note { flex-basis: 100%; margin: 0; }
.ph-attachment { display: grid; gap: 4px; width: 160px; padding: 4px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: 12px; text-align: left; cursor: pointer; transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), scale var(--atlas-motion-fast) var(--atlas-ease-out); }
.ph-attachment img { width: 100%; aspect-ratio: 32 / 11; object-fit: cover; border-radius: 7px; }
.ph-attachment span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 2px 2px; }
.ph-attachment[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
@media (hover: hover) and (pointer: fine) { .ph-attachment:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); } }
.ph-attachment:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ph-actions { display: flex; gap: 8px; }
.ph-outline { margin: 0; padding: 12px 16px 12px 32px; line-height: 2; font-size: 13px; }
.ph-mini { margin: 0; display: grid; gap: 6px; min-width: 0; }
.ph-mini figcaption { color: var(--muted); font-size: 12px; }
/* A 900 px page drawn at half size. */
.ph-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 452px), 1fr)); }
.ph-mini-frame { position: relative; width: 100%; max-width: 452px; height: 210px; overflow: hidden; border: 1px solid var(--line); border-radius: 10px; }
.ph-mini-stage { display: flex; width: 900px; height: 420px; transform: scale(.5); transform-origin: 0 0; pointer-events: none; }
</style>
