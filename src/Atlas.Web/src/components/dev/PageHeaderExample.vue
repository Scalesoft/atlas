<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { Space } from "../../api";
import { pageHeaderImage, type SpacePageHeaderImage } from "../../pageHeader/pageHeaderImage";
import type { PageDecoration } from "../../pageDecorations";
import type { SpaceCover } from "../../spaceCover";
import AtlasIcon from "../AtlasIcon.vue";
import PageHeaderCover from "../PageHeaderCover.vue";
import PageIconPicker from "../PageIconPicker.vue";
import WorkspaceSidePanel from "../WorkspaceSidePanel.vue";
import OptionPills from "../settings/OptionPills.vue";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsRow from "../settings/SettingsRow.vue";
import SettingsSection from "../settings/SettingsSection.vue";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { useGalleryFetch } from "./refresh/galleryFetch";
import { galleryDrawing } from "./refresh/libraryGalleryData";

// Gallery example of the page header image (5.3): the real PageHeaderCover behind a page's header and the real Vzhled panel
// (PageIconPicker with its PageHeaderImageField), on local data. Its requests are answered locally (useGalleryFetch); nothing is saved.

/** A stand-in for an uploaded photo: colourful, so the untinted case is honest. Real photos were measured (docs/page-header-cover.md). */
function photo(hue: number) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 550'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${hue} 70% 62%)'/><stop offset='.7' stop-color='hsl(${hue + 30} 80% 78%)'/><stop offset='1' stop-color='hsl(${hue + 45} 85% 86%)'/></linearGradient></defs>`
    + `<rect width='1600' height='550' fill='url(#s)'/><circle cx='1180' cy='250' r='90' fill='hsl(${hue + 50} 95% 90%)'/>`
    + `<path d='M0 360 260 230 470 330 720 180 980 320 1210 220 1600 340V550H0z' fill='hsl(${hue - 30} 35% 42%)'/>`
    + `<path d='M0 430 300 330 560 420 860 300 1130 410 1400 340 1600 400V550H0z' fill='hsl(${hue - 40} 40% 28%)'/>`
    + `<path d='M0 500 400 440 800 500 1200 450 1600 490V550H0z' fill='hsl(${hue - 50} 45% 18%)'/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
type DemoSpace = Pick<Space, "id" | "name" | "icon" | "color"> & { cover: SpaceCover; src?: string; label: string };
const drawing = (key: string): SpaceCover => ({ source: "Catalog", catalogKey: key, version: null, tinted: true });
const upload = (tinted: boolean): SpaceCover => ({ source: "Upload", catalogKey: null, version: "demo", tinted });
const spaces: DemoSpace[] = [
  { id: "ops", name: "Runbooky a provoz", icon: "server", color: "teal-2", cover: drawing("it-backup"), label: "Kresba · tyrkysová" },
  { id: "sales", name: "Obchod", icon: "handshake", color: "amber-2", cover: drawing("ops-sales"), label: "Kresba · jantarová" },
  { id: "office", name: "Kancelář Brno", icon: "building", color: "indigo-2", cover: upload(false), src: photo(210), label: "Fotografie" },
  { id: "office-tint", name: "Kancelář Brno", icon: "building", color: "violet-2", cover: upload(true), src: photo(210), label: "Fotografie · sladěná" },
];
/** The page's image as the app resolves it; a demo upload or attachment has no server address, so its stand-in replaces the URL. */
function imageOf(space: DemoSpace, setting: SpacePageHeaderImage, decoration: PageDecoration | null) {
  const image = pageHeaderImage({ ...space, pageHeaderImage: setting }, decoration);
  const mode = decoration?.headerImage ?? "Inherit";
  if (image && mode === "Inherit" && space.src) return { ...image, src: space.src };
  if (image && mode === "Attachment") return { ...image, src: attachments.find(file => file.id === decoration?.headerAttachmentId)?.url ?? image.src };
  return image;
}

const spaceId = ref("ops");
const space = computed(() => spaces.find(item => item.id === spaceId.value)!);
const setting = ref<SpacePageHeaderImage>("SpaceCover");
const settingOptions = [{ value: "Off", label: "Bez obrázku" }, { value: "SpaceCover", label: "Obrázek prostoru" }];
const attachments = [
  { id: "photo", name: "serverovna.jpg", isImage: true, url: photo(195) },
  { id: "diagram", name: "schema-zaloh.png", isImage: true, url: galleryDrawing("servers") },
];
// The panel's requests: the attachments, „Automaticky“ of the drawings and Použít, which answers with what it was sent.
useGalleryFetch({
  "/auth/csrf": () => ({ token: "gallery" }),
  "/attachments": () => ({ items: attachments }),
  "/space-covers/match": () => ({ catalogKey: "it-backup" }),
  "/decoration": init => ({ decoration: { ...JSON.parse(String(init?.body ?? "{}")), revisionId: "gallery" } }),
});
const saved = ref<PageDecoration | null>(null);
const preview = ref<PageDecoration>();
const image = computed(() => imageOf(space.value, setting.value as SpacePageHeaderImage, preview.value ?? saved.value));

// Demo controls. The stage is the workspace: the screen without the sidebar (280 px), none on a phone; wider ones are scaled to fit.
const mode = ref<"light" | "dark">("light");
const screen = ref("1440");
const sidebar = ref(true);
const dock = ref(false);
const screens = ["390", "1280", "1440", "1920", "2560", "3440"].map(value => ({ value, label: value === "390" ? "Telefon 390" : `${value} px` }));
const stageWidth = computed(() => Number(screen.value) - (sidebar.value && screen.value !== "390" ? 280 : 0));
const stageHeight = computed(() => (screen.value === "390" ? 720 : 620));
const viewport = ref<HTMLElement>(), grid = ref<HTMLElement>();
const room = ref(1000), cell = ref(452);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(() => {
    room.value = Math.floor((viewport.value?.parentElement?.clientWidth ?? 1002) - 2);
    // A preview cell can be narrower than the 452 px of a half-size page (390 px): the page then shrinks with it.
    cell.value = Math.floor(grid.value?.querySelector<HTMLElement>(".page-header-example-cell")?.clientWidth ?? 452);
  });
  if (viewport.value?.parentElement) observer.observe(viewport.value.parentElement);
  if (grid.value) observer.observe(grid.value);
});
onBeforeUnmount(() => observer?.disconnect());
const scale = computed(() => Math.min(1, room.value / stageWidth.value));
const previewScale = computed(() => Math.min(452, cell.value) / 900);
const previews = [
  { mode: "light", space: spaces[0]!, note: "Kresba, světlý" },
  { mode: "dark", space: spaces[0]!, note: "Kresba, tmavý" },
  { mode: "light", space: spaces[2]!, note: "Fotografie, světlý" },
  { mode: "dark", space: spaces[2]!, note: "Fotografie, tmavý" },
  { mode: "light", space: spaces[3]!, note: "Fotografie sladěná, světlý" },
  { mode: "dark", space: spaces[1]!, note: "Kresba jantarová, tmavý" },
] as const;
</script>

<template>
  <SettingsPage title="Obrázek v záhlaví stránky" description="PageHeaderCover leží za horní částí stránky: název stojí na jeho spodní části a obrázek se rozplývá maskou do pozadí, bez barvy navíc. Místo mu hostitel rezervuje jen podle šířky pracovní plochy (data-header-image na hlavičce), takže pozdní obrázek se prolne a nic neposkočí. Zapíná ho prostor (Obecné › Obrázek v záhlaví stránek: Bez obrázku, nebo Obrázek prostoru) a stránka ho mění v panelu Vzhled (PageIconPicker s PageHeaderImageField: Podle prostoru, Vlastní obrázek, Bez obrázku). Kdy použít: PageHeaderCover jen jako první dítě hlavičky stránky (document-header), za jejím názvem. Kdy ne: obrázek prostoru na jeho kartě a v přehledu prostoru je SpaceCoverImage a SpaceHeader; PageHeaderCover ho jen používá k vykreslení. Výběr kresby je SpaceCoverGallery. Data jsou ukázková a nic se neukládá.">
    <SettingsSection title="Stránka" icon="file-text" description="Skutečný PageIconPicker: Vzhled otevře panel; změna je hned vidět na stránce, Použít ji ponechá, Zrušit vrátí. Zapnutí a vypnutí obrázek prolne a hlavičku i text posune na nové místo (FLIP na translate); změna z otevřeného panelu místo toho posune okno o rozdíl, takže panel zůstane pod ukazatelem. S omezeným pohybem zůstane jen krátké prolnutí. Na telefonu (místo užší než 480 px) je pás nižší.">
      <div class="page-header-example-controls">
        <OptionPills v-model="spaceId" :options="spaces.map(item => ({ value: item.id, label: item.label }))" label="Obrázek prostoru" />
        <OptionPills v-model="setting" :options="settingOptions" label="Prostor: Obrázek v záhlaví stránek" segmented />
        <OptionPills v-model="mode" :options="[{ value: 'light', label: 'Světlý' }, { value: 'dark', label: 'Tmavý' }]" label="Motiv" segmented />
        <OptionPills v-model="screen" :options="screens" label="Obrazovka" />
        <label class="page-header-example-switch"><Switch v-model="sidebar" :disabled="screen === '390'" />Postranní panel otevřený</label>
        <Button variant="outline" :aria-expanded="dock" @click="dock = !dock"><AtlasIcon name="panel-right-close" :size="15" />{{ dock ? "Zavřít dok stránky" : "Otevřít dok stránky" }}</Button>
      </div>
      <p class="page-header-example-note" role="status">Pracovní plocha {{ stageWidth }} px<template v-if="scale < 1">, zmenšeno na {{ Math.round(scale * 100) }} %</template> · {{ image ? "s obrázkem" : "bez obrázku" }}</p>
      <div ref="viewport" class="page-header-example-viewport" :style="{ height: `${stageHeight * scale}px`, maxWidth: `${stageWidth * scale + 2}px` }">
        <div class="atlas settings-ui page-header-example-stage" :data-mode="mode" :style="{ width: `${stageWidth}px`, height: `${stageHeight}px`, transform: `scale(${scale})` }">
          <div class="workspace-content page-header-example-content">
            <div class="document-header" :data-header-image="image ? '' : undefined">
              <PageHeaderCover :space="space" :image="image" />
              <h1 class="document-title"><span class="document-title-text">Zálohování serverů</span></h1>
              <div class="document-meta">
                <time>Upraveno 27. 11. 2026 14:05</time>
                <PageIconPicker page-id="gallery" user-id="gallery" can-edit :decoration="saved" title="Zálohování serverů" :space="{ ...space, pageHeaderImage: setting as SpacePageHeaderImage }"
                  @saved="saved = $event" @preview="preview = $event" />
              </div>
            </div>
            <section class="document-body page-header-example-body">
              <p>Postup pro denní a týdenní zálohy aplikačních serverů a databází, obnovení ze zálohy a kontrolu, že zálohy skutečně proběhly.</p>
              <h2>Rozsah</h2>
              <p>Zálohují se všechny produkční servery v síti DC1 a databáze PostgreSQL. Testovací prostředí se zálohuje jen týdně.</p>
            </section>
          </div>
          <WorkspaceSidePanel v-model:open="dock" label="Dok stránky" :tabs="[{ id: 'outline', label: 'Obsah' }]" active-tab="outline" :min-width="360" :default-width="380" :auto-focus="false">
            <ol class="page-header-example-outline"><li>Rozsah</li><li>Denní záloha</li><li>Obnovení</li></ol>
          </WorkspaceSidePanel>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection title="Vedle sebe" icon="layout-grid" description="Stránka široká 900 px s různými obrázky v obou motivech. Název má vždy barvu textu stránky; pod ním je obrázek viditelný nejvýš z 35 % a kolem písma je jemná záře v barvě stránky. Fotografie se v tmavém motivu ztlumí.">
      <div ref="grid" class="page-header-example-grid">
        <figure v-for="item in previews" :key="item.note" class="page-header-example-cell">
          <div class="page-header-example-frame" :style="{ height: `${420 * previewScale}px` }" inert>
            <div class="atlas settings-ui page-header-example-mini" :data-mode="item.mode" :style="{ transform: `scale(${previewScale})` }">
              <div class="workspace-content page-header-example-content">
                <div class="document-header" data-header-image>
                  <PageHeaderCover :space="item.space" :image="imageOf(item.space, 'SpaceCover', null)" />
                  <h1 class="document-title"><span class="document-title-text">Zálohování serverů</span></h1>
                  <div class="document-meta"><time>Upraveno 27. 11. 2026 14:05</time></div>
                </div>
                <section class="document-body page-header-example-body"><p>Postup pro denní a týdenní zálohy aplikačních serverů a databází.</p></section>
              </div>
            </div>
          </div>
          <figcaption>{{ item.note }}</figcaption>
        </figure>
      </div>
    </SettingsSection>

    <SettingsSection title="Nastavení prostoru" icon="settings" description="V Obecné pod obrázkem prostoru (SpaceProfileFields, řádek se ukládá s formulářem). Výchozí je Bez obrázku, takže aktualizace žádnou stránku nezmění; domovská stránka prostoru se SpaceHeader obrázek v záhlaví nemá.">
      <SettingsRow label="Obrázek v záhlaví stránek" help="Obrázek prostoru nad názvem stránek, který se rozplývá do stránky. Každá stránka to může změnit ve svém vzhledu." stacked :label-for="false">
        <OptionPills v-model="setting" :options="settingOptions" label="Obrázek v záhlaví stránek" hide-label />
      </SettingsRow>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.page-header-example-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 20px; }
.page-header-example-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
.page-header-example-note { margin: 8px 0; color: var(--muted); font-size: 13px; }
.page-header-example-viewport { position: relative; overflow: hidden; border: 1px solid var(--line); border-radius: var(--atlas-radius-lg); }
/* transform also makes the stage the containing block of the dock when it floats (position: fixed). */
.page-header-example-stage { display: flex; transform-origin: 0 0; background: var(--surface); color: var(--text); }
.page-header-example-stage :deep(.workspace-panel:not(.is-overlay)) { position: relative; top: 0; height: auto; align-self: stretch; }
.page-header-example-stage :deep(.workspace-panel.is-overlay) { position: absolute; }
.page-header-example-content { flex: 1; min-width: 0; height: 100%; overflow: auto; background: var(--surface); }
.page-header-example-body { padding-block: 12px 32px; font-size: 15px; line-height: 1.65; }
.page-header-example-body > * { width: calc(100% - 80px); max-width: 740px; margin-inline: auto; }
.page-header-example-outline { margin: 0; padding: 12px 16px 12px 32px; line-height: 2; font-size: 13px; }
.page-header-example-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 452px), 1fr)); }
.page-header-example-cell { margin: 0; display: grid; gap: 6px; min-width: 0; }
.page-header-example-cell figcaption { color: var(--muted); font-size: 12px; }
.page-header-example-frame { position: relative; width: 100%; max-width: 452px; overflow: hidden; border: 1px solid var(--line); border-radius: 10px; }
.page-header-example-mini { display: flex; width: 900px; height: 420px; transform-origin: 0 0; pointer-events: none; background: var(--surface); }
</style>
