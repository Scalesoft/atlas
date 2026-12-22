<script setup lang="ts">
import { ref } from "vue";
import { MarkdownEditor, MarkdownRenderer } from "@atlas/markdown/vue";
import type { MarkdownRichValue } from "@atlas/markdown/core";
import { chartNode, createChartsPlugin } from "@atlas/markdown/plugins/charts";
import "@atlas/markdown/styles/base.css";
import { editorChrome, useEditorTheme } from "../../editor/editorSetup";
import SettingsPage from "../settings/SettingsPage.vue";
import SettingsSection from "../settings/SettingsSection.vue";

// Local sample data only; nothing leaves the gallery. The editor is the real one with the real charts plugin.
const theme = useEditorTheme();
const plugins = [createChartsPlugin()];
// The table a linked chart takes its data from: its table, rows and cells carry the ids the chart refers to.
const table = [["Měsíc", "Příjem", "Výdaj"], ["Leden", "1 250", "100"], ["Únor", "2 000", "150"]];
const cellId = (r: number, c: number) => `ukazka-${r}-${c}`;
const tableNode = { type: "table", attrs: { chartRef: "ukazka" }, content: table.map((row, r) => ({ type: "tableRow", attrs: { chartRef: `ukazka-${r}` },
  content: row.map((text, c) => ({ type: r ? "tableCell" : "tableHeader", attrs: { chartRef: cellId(r, c) }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] })) })) };
const page = ref<MarkdownRichValue>({
  format: "atlas-rich",
  version: 1,
  plugins: [{ id: "charts", version: 2 }],
  document: {
    type: "doc",
    content: [
      // The grid is the chart's rows of cells (charts 2): two people changing different cells both keep their change.
      chartNode({ version: 1, title: "Příjmy podle čtvrtletí", kind: "bar", source: null, sourceStatus: null,
        grid: [["Čtvrtletí", "Kč"], ["Q1", "1 250"], ["Q2", "1 800"], ["Q3", "1 430"]] }),
      { type: "paragraph", content: [{ type: "text", text: "Graf pod tabulkou je s ní propojený: data upravujte v tabulce, graf na ni vede tlačítkem." }] },
      tableNode,
      chartNode({ version: 1, title: "Příjem a výdaj", kind: "line", grid: table, sourceStatus: "linked",
        source: { tableId: "ukazka", cells: table.map((row, r) => row.map((_, c) => cellId(r, c))) } }),
    ],
  },
});
</script>

<template>
  <SettingsPage title="Graf" description="Graf (slash „Graf“, plugin charts) se upravuje tam, kde je vidět; nepřidává žádnou jinou navigaci. Použijte ho pro několik číselných řad; pro tabulková data bez grafu zůstává tabulka.">
    <SettingsSection title="Vyzkoušejte"
      description="Klik nebo Enter na název ho přepíše přímo v grafu (Enter nebo opuštění uloží, Esc vrátí, Ctrl+Z krok zpět). Typ grafu se mění jen tlačítkem „Typ grafu“ v liště bloku (volba se použije hned), na grafu samém na to není druhý ovladač. „Data grafu“ pod grafem se rozbalí a sbalí plynule (výška a průhlednost, jde vrátit uprostřed). V nich je tabulka jako na stránce: stejné úchyty, přesun, nabídky, výběr, Tab, Enter i vložení z Excelu nebo z tabulky; jen prostý text, bez slučování a barev, první řádek a sloupec zůstávají první. Tlačítko „Upravit: Graf“ nebo Enter na vybraném grafu data rozbalí s kurzorem v první buňce, Esc se vrátí na graf. Platná změna se zapíše hned a graf se překreslí, Ctrl+Z je krok zpět stránky; buňka, která není číslo, to řekne v sobě a graf drží poslední hodnotu. Graf propojený s tabulkou data neopakuje: „Data z tabulky na stránce“ na ni přejde, „Odpojit od tabulky“ z nich udělá vlastní data.">
      <div class="chart-example">
        <!-- @vue-generic {'rich'} --><MarkdownEditor v-model="page" profile="rich" ariaLabel="Ukázka grafu" :plugins="plugins"
          v-bind="editorChrome" :fullscreenable="false" :class="[theme, 'atlas-document-editor']" />
      </div>
    </SettingsSection>
    <SettingsSection title="Akce čtenáře"
      description="Ve čtečce i v editoru má blok (graf, diagram, vzorec) tytéž tlačítka v rohu, po najetí nebo zaostření: zvětšit a kopírovat zdroj (addMarkdownReadActions, .md-read-actions). Použijte je pro to, co smí každý, kdo stránku vidí; úpravy jsou jinde (klik na název, tabulka dat) a jen pro pisatele. Geometrie je stejná pro čtenáře i pisatele, takže zamčení stránky nic neposune. Nová tlačítka tam nepřidávejte, dokud nejde o akci pro každého čtenáře.">
      <div class="chart-example" data-example-read-actions>
        <MarkdownRenderer :value="page" profile="rich" :plugins="plugins" ariaLabel="Ukázka grafu při čtení" :class="theme" />
      </div>
    </SettingsSection>
  </SettingsPage>
</template>

<style scoped>
.chart-example { border: 1px solid var(--line); border-radius: var(--radius-md, 10px); min-height: 320px; }
</style>
