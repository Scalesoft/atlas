<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import "@atlas/markdown/styles/base.css";
import "../../../../projector/requirements.css";
import "../../../../projector/requirementHeading.css";
import AtlasIcon from "../../../AtlasIcon.vue";
import OptionPills from "../../../settings/OptionPills.vue";
import { Switch } from "../../../ui/switch";
import ProtoRequirementRow from "./ProtoRequirementRow.vue";
import { blockersByWho, sampleRequirements, type ProtoRequirement } from "./data";

/**
 * Prototype 5.3 of Projector's dependencies and blockers, one interaction per gallery page so each is reviewed on its own. A deployment
 * page in miniature (local sample data, nothing is saved), a switch between the variants, Úpravy/Čtení, and what each variant needs in
 * the data. Development only.
 */
const props = defineProps<{ interaction: "dependencies" | "blocker" | "who" }>();

// The product's Detail levels (requirementViewMode.ts, i18n levels) on every page: one mechanism, two densities (M lines under the
// heading, S a chip in the heading with the same line in a panel).
const details = [
  { value: "m", label: "M · s poznámkami", icon: "type" },
  { value: "s", label: "S · jen nadpisy", icon: "panel-right-close" },
];
// Alternatives where there are some; the dependencies have none any more (owner 2026-11-30: M and S of one mechanism).
const variants = {
  dependencies: [{ value: "line", label: "Řádky", icon: "type" }],
  blocker: [
    { value: "line", label: "A · Řádek Blokováno", icon: "type", badge: "Doporučeno" },
    { value: "obstacle", label: "B · Překážka jako požadavek", icon: "list-checks" },
  ],
  who: [
    { value: "today", label: "Dnes", icon: "history" },
    { value: "proposal", label: "Návrh", icon: "user", badge: "Doporučeno" },
  ],
} as const;

const copy = {
  dependencies: {
    title: "Závislosti mezi požadavky",
    lead: "Závislosti se píšou jako štítky: Atlas nabízí existující požadavky, ale přijme i název, který ještě neexistuje. Vidět jsou oběma směry. Jeden mechanismus ve dvou hustotách podle Detailu stránky: v M řádky pod nadpisem, v S čip v nadpisu se stejnými řádky v panelu.",
    tasks: ["U „Informovaných souhlasů“ klikněte do řádku Závisí na, napište „ssl“ a Enter.", "Napište název, který neexistuje (např. „Právní posudek textů“) a Enter: vznikne nový požadavek v sekci.",
      "Backspace v prázdném poli vybere poslední požadavek, druhý ho odebere; ←/→ mezi nimi, Enter otevře.", "U „Informovaných souhlasů“ dejte na konci řádku „+ blokuje“ a vyberte požadavek: u něj se souhlasy objeví v řádku Závisí na.",
      "Zkuste u „Serveru pro portál“ přidat závislost na „Instalaci portálu“: vznikl by kruh."],
    variants: {
      m: { what: "Detail M (výchozí): pod nadpisem jsou řádky „Závisí na“ a „Blokuje“. Popisek je kreslený (nejde smazat), za ním propojené požadavky jako štítky se stavem a pole, do kterého se píše. Psaní nabízí požadavky stránky (a v produktu i jiných stránek prostoru); jméno, které nikdo nemá, nabídne jako „Nový požadavek“. Vše z klávesnice: ↑/↓, Enter nebo Tab, Backspace, ←/→, Esc. Požadavek bez závislostí má v nadpisu tiché „+ závislost“, druhý směr nabízí „+ blokuje“ na konci řádku (obojí při najetí, s kurzorem v řádku, na dotyku vždy).",
        data: ["„Závisí na“ zůstává dnešním odstavcem závislostí s odkazy na sekce; editor ho jen vykreslí jako štítky s polem pro psaní.", "„Blokuje“ se počítá z ostatních požadavků (index vazbu zná, API `dependents`); přidání zapíše odkaz do řádku druhého požadavku. U jiné stránky navrhujeme jen čtení (zápis do cizí stránky).", "„Nový požadavek“ vloží nadpis se stavem neřešeno na konec sekce a hned na něj odkáže.", "Migrace: žádná."] },
      s: { what: "Detail S: každý požadavek je sbalený na řádek nadpisu (jako dnes), řádky pod ním nejsou vidět. Závislosti nese čip „závisí na 2 · blokuje 1“; otevře panel se stejnými řádky „Závisí na“ a „Blokuje“, stejným psaním a stejnými klávesami jako v M. Šipka na konci řádku rozbalí jeden požadavek; posunutí Detailu ruční sbalení zruší (jako dnes).",
        tasks: ["Klikněte na čip „závisí na … · blokuje …“ u „Instalace portálu“: panel má stejné řádky jako M.", "Napište do řádku Závisí na název a Enter; Esc panel zavře.", "Šipkou na konci řádku rozbalte jeden požadavek: čip zmizí a objeví se řádky.", "Přepněte Detail na M: všechny požadavky se rozbalí."],
        data: ["Beze změny datového modelu (jako M).", "Jedna komponenta řádku pro obě hustoty: chování, klávesy i texty jsou stejné, mění se jen místo.", "Migrace: žádná."] },
    },
  },
  blocker: {
    title: "Blokace",
    lead: "Kdo blokuje, co a od kdy. Napsané jako řádek textu pod nadpisem, ale s pevným popiskem, který nejde smazat, a se jménem z adresáře nebo libovolným textem.",
    tasks: ["U „Šablon požadavků a dotazníků“ přepište, kdo blokuje: pište jméno, ↓/Enter vybere z adresáře, jinak zůstane text.", "Tab přejde na důvod a datum, Enter uloží, Esc vrátí původní.",
      "Zablokujte „SSL certifikát“: stav → Blokováno…, kurzor skočí do řádku Blokováno.", "× na konci řádku odblokuje (vrátí se předchozí stav). Dole je souhrn „Kdo blokuje“."],
    variants: {
      line: { what: "Řádek „Blokováno: kdo — co · od kdy“. „Blokováno“ je kreslený popisek; kdo je pole strany (nabízí lidi a organizace z adresáře, přijme i text), co a od kdy jsou text a datum. Jako u závislostí podle Detailu: v M je řádek pod nadpisem (rozbalí se, když požadavek zablokujete, a sbalí, když ho odblokujete), v S ho nese čip „blokuje Petr Dvořák · od 25. 11.“ a otevře ho v panelu. Stav „blokováno“ řádek založí a dá do něj kurzor (v S otevře panel).",
        tasks: ["U „Šablon požadavků a dotazníků“ přepište, kdo blokuje: pište jméno, ↓/Enter vybere z adresáře, jinak zůstane text.", "Tab přejde na důvod a datum, Enter uloží, Esc vrátí původní.",
          "Zablokujte „SSL certifikát“: stav → blokováno; řádek se rozbalí a kurzor skočí do „kdo“.", "× na konci řádku odblokuje (vrátí se předchozí stav, řádek se sbalí).", "Přepněte Detail na S: blokace nese čip, klik ho otevře v panelu."],
        data: ["V dokumentu odstavec s příznakem `blocker` (jako dnešní `dependencies`): kreslený popisek, uvnitř jméno jako kontakt (inline) nebo text, důvod a datum. Řádek textu v dokumentu (rozhodnuto), ne atributy nadpisu.", "Schéma editoru (manifest, Atlas.Markdown.Sync), Markdown řádku, index Projectoru (kdo blokuje pro souhrn a filtr), nástroje MCP. Do historie se dál zapíše „Blokováno: …“.", "Migrace: přidání schématu a sloupců indexu (FluentMigrator), přeindexování jako úloha na pozadí. Stávající blokace bez řádku zůstanou, důvod se čte jako dnes; vlastní slova („blokováno Staprem“) se automaticky nepřevádějí."] },
      obstacle: { tasks: ["U „Informovaných souhlasů“: stav → Přidat překážku…, napište co a kdo (Tab), Přidat překážku.", "Zaškrtněte překážku: souhlasy přestanou být blokované.", "Souhrn „Kdo blokuje“ bere stranu překážky."],
        what: "Místo stavu „blokováno“ se přidá překážka: vnořený požadavek „čeká na vstup“ s tím, kdo ho má vyřešit. Blokovaný požadavek na něm závisí; zaškrtnutím překážky blokace skončí. Kdo blokuje, je strana překážky.",
        data: ["Beze změny schématu: překážka je požadavek, závislost je dnešní řádek. Stačí příznak překážky.", "Víc nadpisů na stránce; „blokováno“ se odvozuje, ruční přepnutí stavu se ztratí.", "Migrace: žádná."] },
    },
  },
  who: {
    title: "Kdo (strana požadavku)",
    lead: "Strana už dnes je pole požadavku, ale v poznámkách bývá i text „Kdo: …“ zkopírovaný z katalogu. Ten jde smazat a nic ho nevrátí.",
    tasks: ["Dnes: smažte v „Strukturovaných dotaznících“ text „Kdo:“ (v Úpravách je to obyčejný text).", "Návrh: v řádku „Kdo“ přepište jméno: ↓/Enter vybere z adresáře, jinak zůstane napsaný text (třeba „Ministerstvo zdravotnictví“). Esc vrátí původní.",
      "Návrh: smažte jméno, Esc zavře nabídku jmen a Enter uloží: řádek zmizí, popisek „Kdo“ smazat nejde. Vrátí ho tichý čip „+ kdo“.", "Návrh: přepněte Detail na S: stranu nese čip „kdo …“, klik otevře týž řádek v panelu."],
    variants: {
      today: { what: "Čip strany ukazuje u úkolu jen ikonu a jméno, není zřejmé, že jde o pole. Poznámka „Kdo: Tým nasazení.“ je samostatný text, který se se stranou nijak nesvazuje.", data: ["Strana: atribut `party` a `partyContactId` nadpisu.", "„Kdo: …“ je odstavec poznámky (převod katalogu)."] },
      proposal: { what: "Strana je řádek s kresleným popiskem, stejně jako „Blokováno“ a „Závisí na“: „Kdo“, „Od koho“ nebo „Komu“ a za ním jméno. Popisek smazat nejde, jméno se píše jako text; adresář nabízí, ale přijme se cokoli. Podle Detailu: v M je řádek pod nadpisem (bez strany jen tichý čip „+ kdo“), v S stranu nese čip „kdo …“ a otevře týž řádek v panelu. Poznámka „Kdo: …“ ze stránky zmizí, protože totéž říká řádek.",
        data: ["Beze změny datového modelu.", "Úklid: idempotentní úloha na pozadí smaže odstavce „Kdo: X.“, které se shodují se stranou požadavku (jinak je nechá a nahlásí). Spustitelná znovu z Úloh.", "Katalog a předvolby přestanou „Kdo:“ do poznámek psát."] },
    },
  },
} as const;

const today = "2026-11-30";
const detail = ref<"m" | "s">("m");
const variant = ref<string>(variants[props.interaction].find(option => "badge" in option)?.value ?? variants[props.interaction][0].value);
const editable = ref(true);
// The gallery has no app shell to set the theme on <html> (App.vue does): the prototype sets it itself and gives it back on leaving.
const root = document.documentElement, modeBefore = root.dataset.mode;
const dark = ref(modeBefore === "dark");
watch(dark, value => { root.dataset.mode = value ? "dark" : "light"; });
onBeforeUnmount(() => { if (modeBefore === undefined) delete root.dataset.mode; else root.dataset.mode = modeBefore; });
const items = ref<ProtoRequirement[]>(sampleRequirements());
const flashKey = ref("");
watch(() => props.interaction, interaction => {
  variant.value = variants[interaction].find(option => "badge" in option)?.value ?? variants[interaction][0].value;
  items.value = sampleRequirements();
});
watch(variant, () => { items.value = sampleRequirements(); });

const info = computed(() => copy[props.interaction]);
// The dependencies describe their Detail level; the others their variant.
const current = computed(() => (info.value.variants as Record<string, { what: string; data: readonly string[]; tasks?: readonly string[] }>)[props.interaction === "dependencies" ? detail.value : variant.value]!);
const sections = computed(() => [...new Set(items.value.map(item => item.section))].map(name => ({ name, items: items.value.filter(item => item.section === name) })));
const blockers = computed(() => blockersByWho(items.value));

let flashTimer: ReturnType<typeof setTimeout> | undefined;
function jump(key: string) {
  document.getElementById(`proto-rq-${key}`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  flashKey.value = key;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flashKey.value = ""; }, 1400);
}
/** A requirement made from a typed name: it rises into its section and glows once, the keys stay where they were typed. */
function flash(key: string) {
  flashKey.value = key;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flashKey.value = ""; }, 1400);
}
const reset = () => { items.value = sampleRequirements(); };
</script>

<template>
  <div class="proto-page" :data-proto-interaction="interaction">
    <header class="proto-intro">
      <p class="proto-eyebrow">Prototyp Atlas 5.3 · jen ve vývoji, nic se neukládá</p>
      <h2>{{ info.title }}</h2>
      <p class="st-muted">{{ info.lead }}</p>
      <div class="proto-controls">
        <OptionPills v-model="detail" :options="details" label="Detail" />
        <OptionPills v-if="variants[interaction].length > 1" v-model="variant" :options="[...variants[interaction]]" label="Varianta" />
        <label class="proto-switch"><Switch v-model="editable" />Úpravy</label>
        <label class="proto-switch"><Switch v-model="dark" />Tmavý vzhled</label>
        <button type="button" class="md-btn proto-reset" @click="reset"><AtlasIcon name="refresh-cw" :size="14" />Obnovit ukázku</button>
      </div>
    </header>

    <div class="proto-layout">
      <article class="proto-paper" aria-label="Ukázková stránka nasazení">
        <p class="proto-page-title">Nemocnice Horní Lhota — zakázka 2026</p>
        <section v-for="section in sections" :key="section.name" class="proto-section">
          <h3>{{ section.name }}</h3>
          <TransitionGroup name="proto-row" tag="div" class="proto-rows">
            <ProtoRequirementRow v-for="item in section.items" :key="item.key" :item="item" :items="items" :editable="editable" :today="today"
              :interaction="interaction" :variant="variant" :detail="detail" :flash="flashKey === item.key" @change="items = $event" @jump="jump" @created="flash" />
          </TransitionGroup>
        </section>

        <section v-if="interaction === 'blocker'" class="proto-summary" aria-label="Souhrn: kdo blokuje">
          <h3><AtlasIcon name="octagon-x" :size="16" />Kdo blokuje <span>{{ blockers.reduce((sum, group) => sum + group.items.length, 0) }}</span></h3>
          <p v-if="!blockers.length" class="st-muted">Nic není blokováno.</p>
          <ul v-else>
            <li v-for="group in blockers" :key="group.who">
              <strong>{{ group.who || 'Neuvedeno' }}</strong>
              <span v-for="item in group.items" :key="item.key"><button type="button" class="proto-summary-link" @click="jump(item.key)">{{ item.title }}</button>
                <small v-if="item.blocker?.since"> od {{ item.blocker.since.split('-').reverse().map(Number).join('. ') }}</small></span>
            </li>
          </ul>
        </section>
      </article>

      <aside class="proto-notes" aria-label="Popis varianty">
        <section>
          <h3>Jak to funguje</h3>
          <p>{{ current.what }}</p>
        </section>
        <section>
          <h3>Vyzkoušejte</h3>
          <ol><li v-for="task in current.tasks ?? info.tasks" :key="task">{{ task }}</li></ol>
        </section>
        <section>
          <h3>Data a migrace</h3>
          <ul><li v-for="line in current.data" :key="line">{{ line }}</li></ul>
        </section>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.proto-page { container: proto-page / inline-size; display: grid; gap: 20px; min-width: 0; }
.proto-intro h2 { margin: 2px 0 4px; }
.proto-intro p { margin: 0; }
.proto-eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .02em; color: var(--accent-ink, var(--accent)); }
.proto-controls { display: flex; flex-wrap: wrap; align-items: end; gap: 12px 20px; margin-top: 14px; }
.proto-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; }
.proto-reset { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px; border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer; }
.proto-reset:focus-visible, .proto-summary-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-reset:active { scale: var(--atlas-press); }
.proto-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem); gap: 20px; align-items: start; }
.proto-paper { min-width: 0; padding: 20px 28px 28px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper, var(--bg)); }
.proto-page-title { margin: 0 0 8px; font-size: 1.5rem; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
.proto-section h3 { margin: 18px 0 6px; font-size: 1.125rem; }
.proto-rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.proto-notes { display: grid; gap: 14px; position: sticky; top: 12px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg-2, var(--bg)); font-size: 13.5px; }
.proto-notes h3 { margin: 0 0 4px; font-size: 13px; }
.proto-notes p, .proto-notes ul, .proto-notes ol { margin: 0; padding-left: 0; }
.proto-notes ul, .proto-notes ol { padding-left: 18px; display: grid; gap: 4px; }
.proto-summary { margin-top: 22px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; }
.proto-summary h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 14px; color: color-mix(in srgb, var(--rq-tone-blocked) 85%, var(--text)); }
.proto-summary h3 span { font-weight: 400; color: var(--text-dim, var(--muted)); }
.proto-summary ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; font-size: 13.5px; }
.proto-summary li { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.proto-summary li strong { min-width: 9rem; }
.proto-summary-link { padding: 0; border: 0; background: none; color: var(--accent-ink, var(--accent)); font: inherit; cursor: pointer; }
.proto-row-enter-active { transition: opacity var(--atlas-motion-slow) var(--atlas-ease-out), translate var(--atlas-motion-slow) var(--atlas-ease-out); }
.proto-row-enter-from { opacity: 0; translate: 0 var(--atlas-rise); }
@container proto-page (max-width: 900px) { .proto-layout { grid-template-columns: minmax(0, 1fr); } .proto-notes { position: static; } }
@container proto-page (max-width: 560px) { .proto-paper { padding: 14px 14px 20px; } }
</style>

<style>
/* The prototype's popovers are the app's (ui/popover, portaled), with the requirement panels' fields (requirements.css) inside. */
.proto-popover input.md-input {
  box-sizing: border-box; width: 100%; min-height: 32px; padding: 0 10px; font: inherit; font-size: 13px;
  border: 1px solid var(--input-line, var(--line)); border-radius: var(--atlas-radius-md, 8px); background: var(--surface, #fff); color: var(--text); caret-color: var(--text);
  transition: border-color var(--atlas-motion-fast) var(--atlas-ease-out), box-shadow var(--atlas-motion-fast) var(--atlas-ease-out);
}
.proto-popover input.md-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-popover .md-btn, .proto-popover .md-btn-primary { min-height: 32px; padding: 0 12px; border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer; }
.proto-popover .md-btn:focus-visible, .proto-popover .md-btn-primary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.proto-popover .md-btn:active, .proto-popover .md-btn-primary:active { scale: var(--atlas-press); }
</style>
