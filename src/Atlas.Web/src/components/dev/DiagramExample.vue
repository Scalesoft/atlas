<script setup lang="ts">
import { ref } from "vue";
import { MarkdownEditor } from "@atlas/markdown/vue";
import type { MarkdownRichValue } from "@atlas/markdown/core";
import { createDiagramsPlugin } from "@atlas/markdown/plugins/diagrams";
import "@atlas/markdown/styles/base.css";
import { editorChrome, useEditorTheme } from "../../editor/editorSetup";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";

// Local sample data only; nothing leaves the gallery. The editor is the real one with the real diagrams plugin.
const theme = useEditorTheme();
const plugins = [createDiagramsPlugin()];
// The source is the diagram's text (diagrams 4).
const diagram = (source: string, caption = "") => ({ type: "diagram", attrs: { data: { version: 1, caption } }, content: [{ type: "text", text: source }] });
const text = (value: string) => ({ type: "paragraph", content: [{ type: "text", text: value }] });
const page = ref<MarkdownRichValue>({
  format: "atlas-rich",
  version: 1,
  plugins: [{ id: "diagrams", version: 4 }],
  document: {
    type: "doc",
    content: [
      diagram("flowchart LR\n  A[Požadavek] --> B{Schváleno?}\n  B -->|ano| C[Nasazení]\n  B -->|ne| D[Úprava]\n  D --> A", "Postup zakázky"),
      text("Druhý diagram má chybu na řádku 2 (závorka v popisku bez uvozovek): otevřete jeho zdroj a zkuste „Dát text do uvozovek“."),
      diagram("flowchart TD\n  A[Start] --> B[Text (x)]"),
      text("Ostatní typy (sekvence, stavy, Gantt, …) mají zvýraznění, doplňování, chyby na řádku a klik → řádek; tahátka jen vývojový diagram."),
      diagram("sequenceDiagram\n  Klient->>Server: Požadavek\n  Server-->>Klient: Odpověď"),
    ],
  },
});
</script>

<template>
  <SettingsPage title="Diagram (Mermaid)" description="Diagram je text Mermaid v dokumentu; editor kolem něj pomáhá, nic v kódu neomezuje. Kreslí se jako SVG ve stínovém DOM (označitelný text, Ctrl+F; čtečka přečte popisek a v rozbalovacím „Zdroj diagramu“ celý zdroj), čtenář i pisatel vidí totéž. Pro volné rozložení a živé karty je tabule; převod mezi nimi se nedělá.">
    <SettingsSection title="Vyzkoušejte"
      description="Diagram má jeden detail, jeho dialog (jako zdroj OpenAPI); otevře ho tlačítko „Diagram“ v liště výběru, Enter, dvojklik na kresbu nebo „Otevřít diagram“ v rohu. Kdo smí psát, v něm upravuje; čtenář ho má jen pro čtení (zdroj v textovém poli, bez vzhledu, Zavřít). Pod kresbou žádný rozbalovací zdroj: roh ho zkopíruje. V dialogu: vlevo zdroj v Monacu (na dotyku textové pole) se zvýrazněním a doplňováním (typy, uzly, šipky), vpravo náhled přes celou výšku; nahoře jedna lišta jako u zdroje stránky: název diagramu přepisovaný přímo v ní (Enter pokračuje do zdroje), vzhled (směr, rozvržení, čáry), maximalizace a vpravo Hotovo; patičku nemá. Náhled se mění za psaní prolnutím, chyba se objeví česky u svého řádku i pod zdrojem s návrhem opravy. Klik v náhledu skočí na řádek. Vývojový diagram má tahátka: dvojklik nebo F2 na uzlu přejmenuje; na každé straně uzlu je bod, jehož klik přidá uzel (navazující, ze strany, odkud diagram přichází, předchozí) a tažení vede šipku k jinému uzlu nebo do volného místa pro nový uzel (uzly, kam lze pustit, mají čárkovaný obrys, ten pod ukazatelem se rozsvítí a čára skončí šipkou na jeho okraji, řádek pod náhledem řekne, co se spojí, Esc tažení zruší). Klik vybere uzel nebo šipku (šipka se pod ukazatelem zvýrazní po celé délce) a ukáže jejich lištu: uzel přejmenování, tvar (obdélník, zaoblený, ovál, kruh, rozhodnutí, šestiúhelník, databáze, podproces) a smazání i s jeho šipkami; šipka popisek, typ (se šipkou, bez, oboustranná), čáru (plná, tečkovaná, tlustá) a smazání. Dvojklik nebo F2 přejmenuje, Enter vstoupí do lišty, Delete smaže, Esc výběr zruší; prázdný popisek šipky ho odebere. Sekvenční diagram má tahátka také: klik vybere účastníka (lišta: přejmenovat, obdélník nebo postava, přidat dalšího za, smazat i s jeho zprávami) nebo zprávu (lišta vedle ní: text, plná nebo čárkovaná čára, hrot, obrátit směr, výš a níž, smazat); tažením z bodu pod účastníkem k jinému přidáte zprávu v té výšce, kam ji pustíte, + vedle účastníka přidá dalšího, Alt+↑/↓ posune zprávu. Ostatní typy (stavový, tříd, Gantt, koláč, ER, myšlenková mapa…) upravují dvojklikem text, který je ve zdroji jednou (zpráva, poznámka, úkol); jméno, na které odkazují další řádky, se mění ve zdroji; každé gesto je jedna úprava zdroje a Ctrl+Z ji vrátí. Vložení zkopírovaného diagramu do zdroje ho nahradí, nepřilepí podruhé. Esc, Hotovo nebo klik mimo editor zavře; stránka mezitím ukazuje nehybnou kopii kresby. Na telefonu zabere editor celou obrazovku s náhledem nad zdrojem.">
      <div class="diagram-example">
        <!-- @vue-generic {'rich'} --><MarkdownEditor v-model="page" profile="rich" ariaLabel="Ukázka diagramu" :plugins="plugins"
          v-bind="editorChrome" :fullscreenable="false" :class="[theme, 'atlas-document-editor']" />
      </div>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.diagram-example { border: 1px solid var(--line); border-radius: var(--radius-md, 10px); min-height: 320px; }
</style>
