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
      text("Ostatní typy (Gantt, koláč, …) mají zvýraznění, doplňování, chyby na řádku a klik → řádek; tahátka mají vývojový, stavový, tříd, ER a sekvenční diagram a myšlenková mapa."),
      diagram("sequenceDiagram\n  Klient->>Server: Požadavek\n  loop každou minutu\n    Server-->>Klient: Odpověď\n  end"),
      diagram("stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Schvaleni : odeslat\n  Schvaleni --> Hotovo : schválit\n  Schvaleni --> Navrh : vrátit\n  Hotovo --> [*]", "Stavy zakázky"),
      diagram("classDiagram\n  class Zvire[\"Zvíře\"]\n  Zvire <|-- Kachna : dědí\n  Zvire \"1\" *-- \"*\" Noha : má\n  Kachna ..> Rybnik", "Třídy"),
      diagram("erDiagram\n  ZAKAZNIK[\"Zákazník\"]\n  ZAKAZNIK ||--o{ OBJEDNAVKA : dělá\n  OBJEDNAVKA ||--|{ POLOZKA : obsahuje", "Entity"),
      diagram("mindmap\n  root((Atlas))\n    Stránky\n      Diagramy\n      Tabulky\n    Tabule\n      Spojnice", "Myšlenková mapa"),
      text("Velký diagram: v dialogu ho „Přizpůsobit oknu“ v pravém horním rohu náhledu vejde celý, −/+ a Ctrl s kolečkem ho přiblíží kolem ukazatele."),
      diagram(`flowchart LR\n${Array.from({ length: 24 }, (_, index) => `  K${index}[Krok ${index + 1}] --> K${index + 1}[Krok ${index + 2}]`).join("\n")}`, "Dlouhý postup"),
    ],
  },
});
</script>

<template>
  <SettingsPage title="Diagram (Mermaid)" description="Diagram je text Mermaid v dokumentu; editor kolem něj pomáhá, nic v kódu neomezuje. Kreslí se jako SVG ve stínovém DOM (označitelný text, Ctrl+F; čtečka přečte popisek a v rozbalovacím „Zdroj diagramu“ celý zdroj), čtenář i pisatel vidí totéž. Pro volné rozložení a živé karty je tabule; převod mezi nimi se nedělá.">
    <SettingsSection title="Vyzkoušejte"
      description="Diagram má jeden detail, jeho dialog (jako zdroj OpenAPI); otevře ho tlačítko „Diagram“ v liště výběru, Enter, dvojklik na kresbu nebo „Otevřít diagram“ v rohu. Kdo smí psát, v něm upravuje; čtenář ho má jen pro čtení (zdroj v textovém poli, bez vzhledu, Zavřít). Pod kresbou žádný rozbalovací zdroj: roh ho zkopíruje. V dialogu: vlevo zdroj v Monacu (na dotyku textové pole) se zvýrazněním a doplňováním (typy, uzly, šipky), vpravo náhled přes celou výšku; nahoře jedna lišta jako u zdroje stránky: název diagramu přepisovaný přímo v ní (Enter pokračuje do zdroje), vzhled (směr, rozvržení, čáry), maximalizace a vpravo Hotovo; patičku nemá. Náhled se mění za psaní prolnutím, chyba se objeví česky u svého řádku i pod zdrojem s návrhem opravy. Klik v náhledu skočí na řádek. Vývojový diagram má tahátka: dvojklik nebo F2 na uzlu přejmenuje; na každé straně uzlu je bod, jehož klik přidá uzel (navazující, ze strany, odkud diagram přichází, předchozí) a tažení vede šipku k jinému uzlu nebo do volného místa pro nový uzel (uzly, kam lze pustit, mají čárkovaný obrys, ten pod ukazatelem se rozsvítí a čára skončí šipkou na jeho okraji, řádek pod náhledem řekne, co se spojí, Esc tažení zruší). Klik vybere uzel nebo šipku (šipka se pod ukazatelem zvýrazní po celé délce) a ukáže jejich lištu: uzel přejmenování, tvar (obdélník, zaoblený, ovál, kruh, rozhodnutí, šestiúhelník, databáze, podproces) a smazání i s jeho šipkami; šipka popisek, typ (se šipkou, bez, oboustranná), čáru (plná, tečkovaná, tlustá) a smazání. Dvojklik nebo F2 přejmenuje, Enter vstoupí do lišty, Delete smaže, Esc výběr zruší; prázdný popisek šipky ho odebere. Sekvenční diagram má tahátka také: klik vybere účastníka (lišta: přejmenovat, obdélník nebo postava, přidat dalšího za, smazat i s jeho zprávami) nebo zprávu (lišta vedle ní: text, plná nebo čárkovaná čára, hrot, obrátit směr, výš a níž, smazat); tažením z bodu pod účastníkem k jinému přidáte zprávu v té výšce, kam ji pustíte, + vedle účastníka přidá dalšího, Alt+↑/↓ posune zprávu. Konec vybrané šipky, vztahu nebo zprávy se přesune na jiný uzel, třídu či účastníka: na koncích jsou úchyty (kroužek je začátek, plný bod konec), které se táhnou na zvýrazněný cíl, nebo z klávesnice tlačítka „Přesunout začátek jinam“ a „Přesunout konec jinam“ v liště (Tab a šipky vybírají cíl, Enter potvrdí, Esc zruší, klik na cíl také); uzel, který šipka opustila, ve zdroji zůstane, a zpráva se řídí pravidly sekvenčního diagramu (pořadí účastníků, create/destroy, aktivace); lišta šipky obrací směr a lišta uzlu „Spojit s dalším…“ ji nakreslí z klávesnice. Stavový diagram má tahátka také: klik vybere stav (lišta: přejmenovat, přidat navazující, spojit, smazat i s přechody) nebo přechod (popisek, obrátit, přesunout konec, smazat); body na okraji stavu přidají stav nebo tažením přechod, jehož popisek se hned otevře; „[*]“ začíná i končí přechody; složené stavy, fork a poznámky zůstávají ve zdroji. Diagram tříd je stejný, jen vztah má v liště druh (dědičnost, kompozice, agregace, asociace, závislost, realizace, spojení) a třída se přejmenuje popiskem class X[&quot;Text&quot;]. ER diagram také: entita se přejmenuje popiskem X[&quot;Text&quot;], vztah rolí za dvojtečkou, nový vztah je „jeden k více“ a kardinality se mění ve zdroji. Myšlenková mapa: přejmenovat, body na okraji uzlu přidají větev pod něj, Delete smaže uzel bez větví a tažením z uzlu na jiný se ten jiný i s větvemi přesune pod něj. Zpráva sekvenčního diagramu puštěná nad horní okraj bloku (loop, alt) leží před blokem, pod jeho první zprávou v něm. Náhled se přibližuje v pravém horním rohu: −, procento (klik = skutečná velikost), + a „Přizpůsobit oknu“, také Ctrl s kolečkem nebo sevřením touchpadu kolem ukazatele. Ostatní typy (Gantt, koláč…) upravují dvojklikem text, který je ve zdroji jednou (poznámka, úkol); jméno, na které odkazují další řádky, se mění ve zdroji; každé gesto je jedna úprava zdroje a Ctrl+Z ji vrátí. Vložení zkopírovaného diagramu do zdroje ho nahradí, nepřilepí podruhé. Esc, Hotovo nebo klik mimo editor zavře; stránka mezitím ukazuje nehybnou kopii kresby. Na telefonu zabere editor celou obrazovku s náhledem nad zdrojem.">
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
