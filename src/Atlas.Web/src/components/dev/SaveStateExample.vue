<script setup lang="ts">
import { ref } from "vue";
import { Button } from "../ui/button";
import SaveState, { type SaveStateKind } from "../SaveState.vue";
import UnsentTextNotice from "../UnsentTextNotice.vue";
import { holdUnsentText, setUnsentAccount } from "../../editor/unsentText";

const live = ref<SaveStateKind>("saved");
const states: SaveStateKind[] = ["saving", "saved", "offline", "paused", "error"];
let timer: ReturnType<typeof setTimeout> | undefined;
/** As typing does: Ukládám… a moment after a change, Uloženo once the checkpoint is back. */
function type() {
  clearTimeout(timer);
  live.value = "saving";
  timer = setTimeout(() => { live.value = "saved"; }, 1200);
}
/** As an editor does when the server refused what was typed. */
function refuse() {
  setUnsentAccount("gallery");
  holdUnsentText({ account: "gallery", pageId: "gallery", title: "Ukázková stránka", markdown: () => "Text, který server nepřevzal." });
}
</script>

<template>
  <div class="save-state-example" data-save-state-example>
    <p class="st-muted">
      Stav ukládání (SaveState.vue) říká, co se děje s prací, která se ukládá sama: stránka po úhozech a tabule po každém kroku.
      Nic nepotvrzuje a změny ohlašuje čtečce; jen chyba se dá rozkliknout: řekne důvod a nabídne „Zkusit znovu“. Tam, kde uživatel ukládá vlastním tlačítkem (nastavení, profil), zůstává SaveBar.
      „Uloženo“ po chvíli zeslábne na tichou ikonu (slovo zůstává čtečce a v popisku); plný čip si nechávají jen stavy, které je třeba vidět:
      Ukládám…, offline, pozastaveno a chyba. Další změna čip vrátí hned. Řádek se nikdy nepohne, rezervované místo zůstává.
    </p>
    <div class="save-state-row">
      <figure v-for="state in states" :key="state"><SaveState :state="state" error="Server odmítl uložení." :retry="type" /><figcaption>{{ state }}{{ state === "saved" ? " (po chvíli tichá ikona)" : "" }}</figcaption></figure>
    </div>
    <div class="save-state-row">
      <SaveState :state="live" />
      <Button type="button" variant="outline" data-save-state-type @click="type">Napsat znak</Button>
    </div>
    <p class="st-muted">
      Co server nepřevzal a žádný editor už nedrží (odmítnutý zápis, konec přihlášení, výpadek po odchodu), nabízí ke zkopírování jediné místo v aplikaci,
      UnsentTextNotice.vue; editor text předá přes editor/unsentText. Zavřít jde až po zkopírování. Dokud je spojení živé, odchod se na nic neptá.
    </p>
    <UnsentTextNotice />
    <div class="save-state-row"><Button type="button" variant="outline" data-unsent-example @click="refuse">Server odmítl text</Button></div>
  </div>
</template>

<style scoped>
.save-state-example { display: grid; gap: 16px; min-width: 0; }
.save-state-example > p { margin: 0; }
.save-state-row { display: flex; flex-wrap: wrap; align-items: center; gap: 16px 28px; }
figure { display: grid; justify-items: start; gap: 6px; margin: 0; }
figcaption { color: var(--muted); font-size: 12px; }
</style>
