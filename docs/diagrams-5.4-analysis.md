# Diagramy v 5.4 — Mermaid a tabule (analýza)

Stav: **analýza, 2026-12-04**. Nic se nemění; podklad k rozhodnutí v [atlas-5.4-plan.md § 1](atlas-5.4-plan.md).

**Doporučení v jedné větě:** Mermaid a tabule nechat jako dva systémy s různým účelem (text v dokumentu × prostorová
pracovní plocha živých objektů), jejich styčný bod už existuje (diagram jako blok na tabuli), a celou 5.4 dát do
lepšího editoru Mermaid: Monaco ze sdíleného `./source`, chyby na řádku česky, ochrana vložení, doplňování,
klik v náhledu → řádek a malá sada „tahátek“ jen pro vývojový diagram.

**Rozhodnutí vlastníka (2026-12-04):**

- Mermaid a tabule zůstávají **samostatné**; převod diagramu na tabuli se nedělá (ani Později).
- Editor zdroje je **Monaco** (sdílený chunk `./source`).
- Diagram se kreslí jako **inline SVG** — v editaci i pro čtenáře (§ 4.5).
- Na tabuli je diagram **uzel** jako graf nebo kontakt: vedou k němu spojnice, patří do skupin a rámů. Editor se
  tomu musí přizpůsobit, ne naopak (§ 4.7).

---

## 1. Dnešní stav

### 1.1 Diagram (Mermaid) v editoru

| Oblast | Jak to je | Kde |
|---|---|---|
| Data (do 5.3; od 5.4 je zdroj text uzlu, viz plán 5.4) | Uzel `diagram`, atribut `data = { version: 1, source, caption }`; zdroj ≤ 20 000 znaků, popisek ≤ 500. Zakázané `%%{…}`, front matter `---` a cokoli jako HTML (`</?[a-z!]`). | `src/Atlas.Markdown/src/plugins/diagrams/index.ts` (`normalizeDiagram`), server `src/Atlas.Markdown.Sync/Schema/StructuredValidators.cs` (`Diagram`, `DiagramUnsafe`) |
| Markdown | ```` ```mermaid ```` blok. **Diagram s popiskem nemá Markdown tvar**: zapíše se jako text „popisek\nDiagram (Mermaid):\nzdroj“ a zpátky se z něj diagram nestane. | `index.ts` (`markdown`, `text`), `src/Atlas.Server/Platform/Content/EditorMarkdownWriter.cs:897`, `MarkdownToRich.cs:707` (čtení), `:732` (argumenty za ```` ```mermaid ```` se zahazují s varováním) |
| Vykreslení | Líně načtený `mermaid` 12.3 (`createMarkdownModuleLoader`), `securityLevel: 'strict'`, `layout: 'dagre'`, `look: 'classic'`, barvy z tokenů tématu (`diagramTheme`). Výsledné SVG jde do `<img src="data:image/svg+xml…">` (`naturalSizeSvg`). Rendery jsou serializované (`rendering`), debounce 200 ms. | `plugins/diagrams/runtime.ts` |
| Úpravy | Výběrová lišta → panel pod diagramem: holá `<textarea>` + popisek, každá klávesa zapíše uzel (`history: 'typing'`), Esc zavře, Ctrl+Z/Y jde do historie dokumentu. Při chybě zůstává poslední platný náhled a pod ním surový text výjimky Mermaid. Rozhodnutí č. 7 „Živý textový zdroj“ (bez Použít/Zrušit). | `runtime.ts` (`save`, `keyboard`, `paint`), `docs/markdown/decision-editor-component-ui.md:20`, `:62` |
| Spolupráce | Stránka je Yjs dokument; `data` je **jeden atribut uzlu**, tedy celá hodnota, poslední zápis vyhrává. Dva lidé píšící do jednoho zdroje si přepisují celé zdroje (ne po znacích). Vzdálená změna přepíše `textarea.value` (skok kurzoru). | `runtime.ts` (`update`) |
| Historie | Verze stránky (PageHistory); zdroj je text, takže se dá číst i porovnat. | — |
| Hledání | Textová projekce `"Diagram (Mermaid):\n" + source` (+ popisek) — popisky uzlů jsou dohledatelné. | `index.ts` (`text`) |
| Export | PDF a export obsahu jdou přes stránku; `prepare()` čeká na render (PDF dostane obrázek), Markdown dostane ```` ```mermaid ```` (bez popisku). Záloha = databáze. | `docs/markdown/content-modules.md:331` |
| AI / MCP | AI píše ```` ```mermaid ```` přímo do textu stránky (`atlas_get_syntax` → `MarkdownSyntaxReference.cs:151`), čte ho z `atlas_get_page`. Server kontroluje jen bezpečnost, ne syntaxi Mermaid — chybný diagram zjistí až čtenář. | `src/Atlas.Server/Features/Mcp/Tools/SyntaxTools.cs` |
| Import | Wiki import (```` ```mermaid ````, neplatný zůstane kódem s nálezem `diagram-invalid`), soubor `.mmd`/`.mermaid`. | `Features/ContentImport/Domain/WikiPageConversion.cs:432`, `ImportFindings.cs:40`, `content-modules.md:138` |

### 1.2 Tabule

| Oblast | Jak to je | Kde |
|---|---|---|
| Data | Tabulka `Board` + řádky `BoardItem` (druh, x/y/šířka/výška, z, text, barva, `PropsJson`, konce spojnice, rodič). Druhy: `note, text, shape (rect/rounded/ellipse/diamond), frame, group, page, block, object, connector, links`. | `src/Atlas.Server/Features/Boards/Domain/BoardItem.cs`, `BoardItemKinds.cs`, `BoardProps.cs`, web `src/Atlas.Web/src/boards/boardApi.ts` |
| Vykreslení a úpravy | Vue Flow v řízeném režimu; přímá manipulace (tažení, velikost, spojnice elbow/curved/straight, skupiny, rámy, přichytávání). Každé gesto = jedna dávka změn. | `src/Atlas.Web/src/boards/boardFlow.ts`, `components/boards/BoardCanvas.vue` |
| Spolupráce | Ne Yjs: dávky `ApplyBoardBatch` s pořadovým číslem, živý kanál `BoardLiveChannel`, verze po prvcích, přítomnost přes heartbeat. | `Features/Boards/Commands/ApplyBoardBatch*.cs`, `BoardLiveChannel.cs` |
| Historie | Log operací `BoardOperation` slouží k dohnání (`/boards/{id}/operations?after=`); uživatelská historie verzí tabule není, jen undo/redo v sezení. | `Domain/BoardOperation.cs`, `boards/boardModel.ts` |
| Hledání | `BoardItem.SearchText` → `BoardSearchDocument` (název A, texty B, max 100 000 znaků). | `Domain/BoardSearch.cs` |
| Export | Tabule nejsou v exportu obsahu ani v PDF (žádný odkaz z `Features/ContentExport`, `Features/PagePdfExports`); jen záloha databáze. | — |
| AI / MCP | `atlas_get_board` (JSON prvků) a `atlas_edit_board` (1–200 změn v dávce, souřadnice počítá AI). | `Features/Boards/BoardMcpTools.cs` |
| Import | Žádný. | — |
| Tabule ve stránce | Živá tabule se do stránky nevkládá; stránka na ni odkazuje (odkaz s ikonou tabule), stránka může mít „svou“ tabuli (`Board.Purpose = "projector.board"`). | `Domain/Board.cs:11`, `plugins/pages` |

### 1.3 Kde se už dotýkají

- **Diagram Mermaid je na tabuli prvek `block`**: `BoardBlock.vue` kreslí uzel editoru jeho vlastním pluginem (jeden
  editor pro čtení i psaní), modul `diagrams.insert` je v nabídce tabule, výchozí velikost 420 × 260 a „fill“
  (`src/Atlas.Web/src/boards/boardFlow.ts:60`, `:71`, `editorBlocks.test.ts:67`). Proto `BoardBlock.test.ts:12`
  přednačítá `mermaid`. Hledání bloku čte jeho Markdown (`BoardProps.SearchText` → ```` ```mermaid ````).
- Na tabuli je to plnohodnotný uzel: spojnice (`connector`, `FromItemId`/`ToItemId`) se váží na celý blok, ne na uzly
  uvnitř diagramu; blok může být ve skupině nebo rámu a má velikost, kterou mu dala tabule (layout „fill“,
  `boardBlockLayouts.css:79–83` roztahuje `img` přes `object-fit: contain`).
- Zlepšení editoru Mermaid tedy dostane i tabule, ale se dvěma podmínkami z § 4.7 (vnější rámeček bloku se nemění,
  editor kódu na zvětšeném/zmenšeném plátně).
- Runtime už počítá s tabulí: sledování tématu ignoruje posun/zoom plátna (`themeMutation` v `runtime.ts`).

---

## 2. Vztah: kdo co umí

| Druh | Mermaid | Tabule |
|---|---|---|
| Vývojový diagram / proces | ✔ automatické rozvržení | ✔ ručně (tvary + spojnice) |
| Sekvenční, třídy, stavy, ER, Gantt, mindmap, timeline, git, pie… | ✔ | ✘ (nemá sémantiku ani rozvržení) |
| Volné rozložení, lepicí lístky, rámy, skupiny | ✘ | ✔ |
| Živé karty stránek, kontaktů, objektů, požadavků, YouTrack | ✘ | ✔ |
| Odvozené seznamy (lidé, čeká na, výskyty) | ✘ | ✔ |

**Co dává Mermaid a tabule ne:** zdroj je text — diffuje se ve verzích, AI ho napíše i přečte bez souřadnic,
přenáší se (GitHub, GitLab, Obsidian, import wiki), žije uvnitř dokumentu (verze, PDF, hledání, citace),
rozvržení je zadarmo a deset typů diagramů.

**Co dává tabule a Mermaid ne:** polohy a velikosti, přímá manipulace, bohaté a živé komponenty (objekty, stránky),
skupiny/rámy, spolupráce po prvcích, komentáře k prvkům.

Překryv je jen **vývojový diagram** — a i tam se liší účel: v Mermaid „popisuji proces v textu“, na tabuli
„skládám a přemisťuji věci, o kterých mluvíme“.

---

## 3. Varianty

| | Co | Cena (dny 1 vývojáře, hrubě) | Migrace dat (AGENTS.md) | Hodnocení |
|---|---|---|---|---|
| **A** | Odděleně, jen lepší editor Mermaid (§ 4) | 15–18 | žádná; `data` zůstává `{version:1, source, caption}` | **doporučeno pro 5.4** |
| **B1** | Mermaid jako uzel na tabuli | 0 — už existuje (`block`) | žádná | hotovo |
| **B2** | „Rozložit na tabuli“: jednosměrný převod vývojového diagramu na tvary a spojnice | 3–5 | žádná (uživatelská akce zakládá nové prvky) | **zamítnuto vlastníkem** |
| **C** | Obousměrně: vizuální úpravy zapisují zpět do zdroje | 15–25 a trvalé okrajové případy | žádná | jen podmnožina — viz § 4.6 |
| **D** | Jeden společný model diagramu | měsíce | celoobsahová konverze → úloha na pozadí s dávkami, čtení obou tvarů (`docs/background-jobs.md`) | ne |

**B2 v detailu** (zamítnuto, ponecháno pro záznam). Jen `flowchart`/`graph`. Rozvržení vzít z Mermaid samotného (bez nové závislosti): vykreslit
mimo obraz jako dnes a přečíst z SVG polohy uzlů (`<g class="node" transform=…>` + `getBBox`) a body hran;
tvar podle závorek (`[ ]` rect, `( )` rounded, `(( ))` ellipse, `{ }` diamond), hrana → `connector` s textem.
Limity: dávka má 1–200 změn (`atlas_edit_board`; Mermaid povoluje 500 hran), podgrafy → rámy, styly `classDef` se
ztratí. Po převodu žádná vazba zpět. Hodnota je skutečná („začal jsem textem, teď chci volně přeskládat“), ale
není to bolest, kterou vlastník popsal.

**C — proč ne celé.** Mermaid nemá polohy; rozvržení počítá dagre/ELK. Posun uzlu myší se do zdroje zapsat nedá
(leda jako komentář `%% pos`, který Mermaid ignoruje — tím bychom psali vlastní renderer = D). Co jde zapsat zpět
bez ztrát: přejmenování popisku, nová hrana, nový uzel, směr (LR/TD), pořadí řádků. Mazání uzlu je riskantní
(řetězy `A --> B --> C`, `A & B --> C`, podgrafy, `class`/`style` řádky). Proto jen tato podmnožina, jen pro
vývojový diagram, jako přírůstek do textu (§ 4.6), ne jako druhý zdroj pravdy.

**D — proč ne.** Sekvence, ER, Gantt atd. se na plátno s polohami nepřevedou a živé objekty tabule nemají v
Mermaid tvar. Společný model by byl nadmnožinou obou s vlastním rendererem a převodem všech diagramů všech
stránek (úloha na pozadí, kód čte oba tvary celé vydání, jednorázový převod mizí až v dalším vydání). Ztratili
bychom přesně to, proč Mermaid chceme: text, který AI a git berou bez překladu.

---

## 4. Lepší editor Mermaid (varianta A)

### 4.1 Editor kódu: Monaco ze sdíleného `./source`

- `@atlas/markdown/source` už je přesně ta hranice: `mountSourceEditor(host, { language, setup, modelScope, onChange, onEscape })`
  a editor umí `setDiagnostics([{ line, column, message, severity }])` (vlnovka + F8) a `revealLine(line)`
  (`src/Atlas.Markdown/src/source/index.ts`). OpenAPI ukazuje vzor: jazykové služby v líném chunku
  `plugins/openapi/monacoSetup.ts`, načtení přes `sourceEditorLoader.ts`.
- Monaco chunk (~811 KB gzip, `bundle-budget.test.mjs` `sourceEditor`) je **sdílený se Zdrojem stránky a OpenAPI** —
  kdo je otevřel, má ho v cache. Doplňování, hover a markery už jsou v `source/monaco/slim.ts`, takže
  `sourceEditor` se nezvětší. Nový je jen malý chunk `plugins/diagrams/monacoSetup.ts` (Monarch tokenizer, completion
  provider, mapování chyb; odhad 5–10 KB), který zvedne souhrnný rozpočet `monaco` — zvednutí se zapíše do commitu.
- Úpravy `./source`: přidat jazyk (`SourceLanguage` + přípona `mmd` v `source/monaco/editor.ts`, nebo `plaintext`
  a jazyk registrovaný v `setup`), volbu pro **sdílenou historii** (Ctrl+Z/Y → `editor.commands.undo/redo` dokumentu,
  rozhodnutí č. 7) a zápis vzdálené změny **bez skoku kurzoru** (dnešní `setValue` maže undo a kurzor; stačí
  minimální edit modelu). Eager vstup `./source` musí zůstat pod 2 KiB gzip.
- **CodeMirror 6** (~150 KB gzip) by byl lehčí, ale byl by to druhý editor kódu vedle Monaco — `docs/ux-concepts.md`
  zakazuje druhý mechanismus pro tentýž koncept. Nedoporučuji.
- **Telefon**: Monaco na dotyku je slabé; při `pointer: coarse` / úzkém panelu nechat dnešní textareu (se stejnou
  ochranou vložení a chybovou hláškou pod polem).
- Kontrakty: plugin sahá na Monaco jen přes `mountSourceEditor(…, { setup })` (`tests/contracts/architecture.mjs:85`);
  `monacoSetup.ts` se importuje jen z `runtime.ts` (už líný), nikdy z `index.ts`. Přednačtení (`prefetchSourceEditor`)
  na hover/focus tlačítka zdroje v liště, nikdy při načtení stránky.
- UX zůstává podle rozhodnutí č. 7: panel pod diagramem, živý zápis, Esc skryje, žádný modální dialog
  (výjimka dialogu platí jen pro OpenAPI, `decision-editor-component-ui.md:21`).

### 4.2 Chyby na řádku, česky

- Před renderem `mermaid.parse(source)`. Parsery jison (flowchart, sequence, class, state, ER, gantt, C4, block…)
  dávají `error.hash` s `loc.first_line/first_column/last_column`, `token` a `expected` (ověřeno v
  `node_modules/mermaid/dist/chunks/mermaid.core/*` — `first_line`). Parsery langium (pie, gitGraph, packet,
  architecture, radar, treemap…) mají řádek a sloupec v `lexerErrors/parserErrors`. `UnknownDiagramError` = první
  řádek není známý typ.
- Z toho `setDiagnostics` (vlnovka na místě) + jedna věta pod editorem. Tabulka tokenů → česky pro ~15 nejčastějších
  (`PS` „(“, `PE` „)“, `SQS`/`SQE` „[ ]“, `DIAMOND_START` „{“, `NODE_STRING` název uzlu, `AMP` „&“, `COLON` „:“,
  `MINUS`, `ARROW`…), ostatní obecně „tady nečekám ‚X‘“. Návrhy oprav pro známé vzory:
  - text se závorkou bez uvozovek → `A["text (x)"]` (přesně chyba typu „got 'PS'“),
  - **druhý řádek s typem diagramu** (`flowchart`, `sequenceDiagram`… uprostřed zdroje) → „Zdroj obsahuje dva
    diagramy (řádek 6)“ + akce „Ponechat jen první“ — to je případ ze snímku vlastníka,
  - zakázané HTML/direktivy (`normalizeDiagram`) dnes jen tiše neuloží s hláškou; ukázat řádek. Pozor: regulár
    `</?[a-z!]` odmítne i popisek `x<y` — hláška má říct, že jde o znak `<`, ne o „HTML“.
- Poslední platný náhled zůstává (dnešní chování), jen chyba přestane být surový výpis parseru.

### 4.3 Ochrana proti zdvojení při vložení

Snímek: za `class D,F,M` se vložilo `Diagram (Mermaid):` a celý zdroj znovu. Prefix `Diagram (Mermaid):` je
textová projekce bloku (`text` v `index.ts`; stejný tvar píše `EditorMarkdownWriter` pro diagram s popiskem) —
nejspíš zkopírovaný blok šel do schránky jako prostý text (neověřeno, kudy přesně). Pravidla vložení do zdroje:

1. Odstranit úvodní `[popisek\n]Diagram (Mermaid):\n` a obal ```` ```mermaid … ``` ````.
2. Začíná-li vložený text typem diagramu a zdroj už nějaký má (nebo je vložený text shodný se zdrojem) →
   **nahradit, ne připojit**, a říct to („Vložený diagram nahradil zdroj — Ctrl+Z vrátí“).
3. Jinak vložit normálně. Pravidlo 2 drží i kontrola v § 4.2 pro případ, kdy zdvojení přijde jinudy.

### 4.4 Zvýraznění a doplňování

- Monarch tokenizer: klíčová slova typů a směrů, šipky (`-->`, `-.->`, `==>`, `->>`, `-->>`, `--x`, `o--o`…), řetězce,
  `%%` komentáře, `classDef/class/style/subgraph/end`, `participant/actor/loop/alt/else/opt/par/note`.
- Doplňování: 1. řádek → typy diagramů (se šablonami ze `starters` v `index.ts`); dál id uzlů už ve zdroji
  (lehký vlastní rozbor řádků, stejný jako pro § 4.5), šipky, klíčová slova daného typu, `participant` jména v sekvenci.
- Bez worker procesu (Markdown ho také nemá), vše v hlavním vlákně — zdroj je ≤ 20 000 znaků.

### 4.5 Náhled vedle zdroje a klik → řádek

- Panel jako dvousloupcová mřížka, když má blok místo (container query na kořeni bloku, ne viewport; AGENTS.md),
  jinak pod sebou. Náhled je týž `visual`, který blok už kreslí — žádné druhé vykreslení.
- Klik na uzel/hranu → `revealLine`. Dnes je náhled `<img>` (SVG v obrázku nemá DOM), proto přechod na inline SVG.

**Inline SVG i pro čtenáře (rozhodnuto).** Jedna cesta vykreslení pro oba režimy je jednodušší než obrázek pro
čtenáře a SVG pro editaci. Čtenář získá: označitelný a kopírovatelný text popisků, Ctrl+F najde popisek v diagramu,
čtečka obrazovky přečte popisky (a `accTitle`/`accDescr` Mermaid), ostré písmo při zvětšení, zvýraznění uzlu a jeho
hran při najetí. Tisk/PDF se zjednoduší: `prepare()` už nečeká na dekódování obrázku (`decodedImage`).
Co je potřeba ohlídat:

- **Izolace CSS oběma směry**: Mermaid vkládá `<style>` a třídy `.node`, `.label`, `.edgePath`; styly stránky a tabule
  by do SVG pronikly a naopak. Vložit SVG do **shadow root** bloku — izolace bez přejmenování, id se navíc nepotkají;
  Ctrl+F i čtečky shadow DOM procházejí (ověřit ve Firefoxu).
- **Bezpečnost**: obrázek nespustí nic, DOM ano. Mermaid `strict` + `htmlLabels: false` + `securityLevel` v `secure`
  už sanitizuje; před vložením projít výstup ještě jednou DOMPurify (Mermaid ho přibaluje), profil SVG, bez
  `foreignObject`, odkazů a událostí.
- **Velikost**: `naturalSizeSvg` zůstává; na tabuli `width/height: 100%` + `preserveAspectRatio="xMidYMid meet"` místo
  `object-fit` v `boardBlockLayouts.css:81`.
- **Výkon tabule**: hodně diagramů s mnoha prvky v DOM při posunu/zoomu. Změřit na tabuli s ~20 diagramy proti
  dnešnímu `img`; kdyby to bylo znát, mimo editaci na tabuli dát kořeni `content-visibility`/rasterizaci až při
  oddálení (BoardBlock už má náhledovou dlaždici pro přehled, `BoardBlock.vue:68`).
- Cena navíc proti „inline jen v editaci“: ~1 den (shadow root, CSS tabule, tisk, měření).

- Mapování: uzly mají v SVG id typu `…-flowchart-A-0` / `data-id`, hrany `L_A_B_0`; řádek se najde vlastním
  rozborem zdroje (první definice `A`, řádek s hranou `A … B`). Jistě pro flowchart, state, class, ER; sekvence podle
  textu zprávy; ostatní typy bez kliku (nic se nerozbije, jen nereaguje).

### 4.6 „Tahátka“ — nejlevnější věrohodná sada (vývojový, stavový, tříd, sekvenční diagram)

Každé gesto je **jeden textový edit zdroje** (jeden krok historie), ne druhý model:

| Gesto v náhledu | Zápis do zdroje |
|---|---|
| Dvojklik na popisek uzlu/hrany (i na čáru hrany bez popisku) → pole přímo nad ním | `A[staré]` → `A[nové]`, `-->|staré|` → `-->|nové|` (uvozovky, když text obsahuje závorky); prázdný popisek hrany ho odebere |
| Táhnout z bodu na straně uzlu na jiný uzel | nový řádek `A --> B` |
| Táhnout z bodu do volného místa / klik na bod | nový řádek `A --> N1[Nový]` a rovnou přejmenování; klik na bod ze strany, odkud diagram přichází, `N1[Nový] --> A` |
| Lišta vybrané hrany: typ a čára | odkaz hrany přepsaný na `-->`, `---`, `<-->` / `-.->`, `==>`… (popisek v `|…|`) |
| Lišta vybrané hrany: smazat, Delete | řádek se rozdělí, kde odkaz byl (`A --> B --> C` bez B → C je `A --> B` a `C`); hranu `A & B --> C` jen ve zdroji; čísla v `linkStyle` se posunou |
| Lišta vybraného uzlu: tvar | závorky definice (`A[text]` → `A{text}`, `A([text])`…), popisek zůstane, jak byl zapsán; uzel `A@{ … }` jen ve zdroji |
| Lišta vybraného uzlu: smazat, Delete | všechny jeho hrany (jako výše), pak řádky, které jmenují jen jeho (definice, `style`, `click`; ze seznamu `class` vypadne); uzel ve skupině `&` jen ve zdroji |
| Sekvenční diagram: tažení z bodu pod účastníkem k jinému | nový řádek `A->>B: Zpráva` nad první zprávou pod místem puštění (jinak na konec) a rovnou úprava textu |
| Sekvenční diagram: lišta zprávy | šipka přepsaná (`->>`, `-->>`, `-x`, `-)`…), odesílatel a příjemce prohozeni, řádek o jeden výš nebo níž (ne mezi úvodní deklarace), řádek smazán |
| Sekvenční diagram: lišta účastníka, `+` vedle něj | alias nebo `participant` ↔ `actor` v jeho poslední deklaraci; chybějící deklarace (i těch před ním) na konec úvodních, aby pořadí zůstalo; nový `participant P3 as Nový` za ním; smazání s jeho zprávami, poznámkami a aktivacemi (poznámka nad víc účastníky jen ve zdroji) |
| Vybraná hrana, vztah, zpráva: úchyty na koncích (tažení), nebo „Přesunout začátek/konec jinam“ v liště (Tab a šipky vybírají cíl, Enter, klik) | konec se v řádku nahradí jiným uzlem, odkaz a popisek zůstanou; uzel, který hrana opustila, zůstane na řádku nad ní se svým textem a tvarem, kdyby ho jinak zdroj už nejmenoval; `A & B --> C` a řetěz `A --> B --> C` jen ve zdroji. Zpráva: `keepingOrder` + `withinLifetimes`, zpráva s `+`/`-` ani s `create`/`destroy` se nepřepíná; stejný účastník na obou koncích je zpráva sama sobě |
| Lišta hrany, vztahu: obrátit směr | uzly (i s tvarem a textem) si vymění místa, odkaz a popisek zůstanou; stavový přechod z/do `[*]` se neobrací; vztah nese četnosti ke své třídě |
| Lišta uzlu: „Spojit s dalším…“ (z klávesnice) | jako tažení z bodu: nový řádek `A --> B`, u stavu a třídy rovnou otevřený popisek |
| Stavový diagram (`stateDiagram-v2`): lišta stavu, `+`, body | text stavu `state "Text" as Id` (nebo jediný `Id : text`); nový stav `state "Nový" as N6` + `A --> N6`; smazání s přechody, poznámkami, `class` a `style` (stavy, které přechody spojovaly, zůstanou jako holý řádek); `:::třída` stojí u svého stavu při obrácení i přesunu; `[*]` se pozná podle druhu uzlu, ne podle jména; začátek jen začíná, konec jen končí; popisek přechodu `: text`; složený stav, fork/volba, `;` a starý `stateDiagram` jen ve zdroji |
| Diagram tříd: lišta třídy, `+`, body | popisek `class Id["Text"]` (deklarace se přidá za první zmínku); nová třída `class N5["Nová"]` + `A --> N5`; smazání s relacemi, tělem, členy (ne členy jiné třídy téhož jména), anotací, poznámkou (třídy spojené relacemi zůstanou jako `class X`); poslední třída se nemaže; poznámka `note for` a `style` třídu, která v diagramu není, nevytváří; třída s generikem jen ve zdroji |
| Diagram tříd: lišta vztahu | druh přepíše jen odkaz: kosočtverec (kompozice `*--`, agregace `o--`) stojí u první třídy, šipka a trojúhelník (`--|>`, `-->`, `..>`, `..|>`) zůstane na straně, kde byla, jinak u druhé; vztah označený na obou koncích nemá jeden druh |
| Jiné typy: dvojklik na text | text, který je ve zdroji právě jednou jako popisek, se přepíše na místě; jméno, které se opakuje (účastník, třída), jen ve zdroji |
| Přepínač směru LR/TD v hlavičce panelu | první řádek `flowchart LR` ↔ `flowchart TD` |
| Alt+↑/↓ v kódu | přesun řádků (už v Monaco: `linesOperations`) |

Mimo 5.4: přesun uzlu myší (nemá kam se zapsat), přejmenování opakovaného jména a tahátka pro další typy než vývojový, stavový, tříd a sekvenční (ostatní zůstávají u úpravy textu). Zprávy sekvenčního diagramu se k řádkům přiřazují pořadím (`[data-et=message]` kreslí Mermaid v pořadí zdroje); nesedí-li počet nebo zdroj obsahuje, co čtení nezná, nenabídnou se.

Pravidla, která gesta sekvenčního diagramu drží (a `sequence.mermaid.test.ts` ověřuje proti Mermaidu na zdrojích s `box`, `create`/`destroy`, aktivacemi, bloky, komentáři a entitami): pořadí účastníků podle prvního výskytu zůstane, a když by ho úprava změnila, deklaruje se co nejméně účastníků v úvodu; zpráva s `+`/`-` nebo zpráva hned za `create`/`destroy` se neobrací, neposouvá ani nemaže; nikdo nedostane zprávu před svým `create` ani po `destroy`; `box` neztratí členy. Každé gesto hledá svou část ve zdroji, jak je v tu chvíli (uzel a účastník podle id, šipka a zpráva podle obsahu), takže přepsání textu vedle ani úprava kolegy nezpůsobí zápis na jiné místo.

Všechny tři grafové typy (vývojový, stavový, tříd) sdílí jeden druh tahátek (`graphHandles.ts` s adaptérem na typ: `handles.ts`, `stateHandles.ts`, `classHandles.ts`) a jedno gesto tažení či výběru z klávesnice v `overlay.ts` (`gesture.drag`, `gesture.pick`), které používá i sekvenční diagram. Každý typ má lehký čtecí modul (`flowchart.ts`, `state.ts`, `classDiagram.ts`, `sequence.ts`), který zdroj nezpracovává, jen říká, kde co stojí; co nečte, označí `uncertain` a nic, co závisí na pořadí či počtu, se pak nenabídne. Čtení a každé gesto drží proti Mermaidovu vlastnímu modelu (`db.getData()` v jsdom bez rozložení) `state.mermaid.test.ts` a `classDiagram.mermaid.test.ts` na zdrojích se složenými stavy, poznámkami, `[*]`, fork/volbou, generiky, členy, anotacemi, jmennými prostory, četnostmi a popisky.

Jak se nakreslená čára přiřadí řádku: stavový přechod nese `edge<n>`, kde Mermaid počítá každý přechod i každou poznámku v pořadí dokumentu (vnořené stavy na místě); vztah tříd nese `id_<od>_<do>_<n>` s pořadím vztahu; vývojový `L_<od>_<do>_<n>`. Čáry se nabídnou jen když kresba obsahuje právě ty, které zdroj čte (jinak by číslo mohlo jmenovat jinou čáru). Úchyt čáry je ale číslo čáry v pořadí zdroje (`edge:<n>`), které se při přesunu konce, obrácení ani změně popisku nemění, takže po zápisu se vybere táž čára; a protože číslo může po cizí změně jmenovat jinou, hledá se čára při každém gestu znovu podle konců, popisku a druhu odkazu (`edgeNow`), a otevřené pole názvu čáry, která ve zdroji zmizela nebo patří jinému typu, se zavře bez zápisu.
Úchyty podle AGENTS.md: hover nesmí hýbat cílem, místo pro úchyty rezervované, fokus viditelný, celé gesto i
z klávesnice (Tab na uzel, Enter = přejmenovat, `+`).

Jednotný vzhled typů (`drawing.ts`: `boxRadius`, `themeCss`, `roundBoxes`): Mermaid kreslí uzel vývojového diagramu, stav a entitu bez atributů jako `rect` (zaoblí ho `themeCSS`), třídu a entitu s atributy jako cesty rough.js, čtvercové a ve třídě obtažené dvakrát (pravidlo `.node path` obtáhne i výplň), proto vypadaly tmavší a těžší. Obdélníkové cesty (`M x y L x y L x y L x y`, osově zarovnané; jakákoli křivka, šestiúhelník či kruh stavu zůstane) se po vykreslení nahradí `rect.basic.label-container`, takže hover, výběr a cíl tažení (`.label-container:not(g)`) platí stejně a roh je jeden (8). Řádky entity (čtvercové) se ořežou `clipPath` na zaoblený rámeček. Stavový diagram si roh 5 nastavuje sám přísnějším selektorem, proto `themeCSS` (Mermaid ho přidává až za styly diagramu) používá `.node rect.basic.label-container`. Pozadí popisku vztahu je všude `edgeLabelBackground` s poloviční průhledností jako u vývojového diagramu (třída a stav ho barvily `mainBkg`/`labelBackgroundColor`), `rowOdd`/`rowEven` jsou barva hlavičky (Mermaid je zesvětlí do bílé), název třídy má `font-weight: 600 !important` (Mermaid ho píše inline `bolder`) a kroužky ER (`fill: white`) mají barvu papíru. Ověřeno v prohlížeči, ve světlém i tmavém motivu: vypočtené styly rámečku (výplň, čára 1 px, `rx` 8) jsou ve vývojovém, stavovém, tříd i ER shodné (`drawing.test.ts`, `diagrams.test.ts`).

### 4.7 Diagram jako uzel tabule

Diagram na tabuli je prvek `block`, ke kterému vedou spojnice a který je ve skupinách a rámech. Z toho plyne:

- **Vnější rámeček bloku patří tabuli.** Poloha, velikost a body napojení spojnic se řídí prvkem tabule, nikdy
  obsahem: změna zdroje překreslí diagram uvnitř stejného rámečku („fill“, `preserveAspectRatio`), nezmění
  šířku/výšku prvku, a spojnice tedy neposkočí. Na stránce se blok dál přizpůsobuje diagramu (dnešní chování).
- **Ukazatel v klidu patří tabuli.** `BoardBlock` dává ukazatel ovládacím prvkům uvnitř bloku a textu ne, aby šel
  blok chytit a táhnout (`BoardBlock.vue`, popis komponenty). Inline SVG proto na tabuli v klidu ukazatel nebere
  (`pointer-events: none` na kořeni SVG): uzly diagramu nejsou body napojení, tažení bloku i tažení spojnice z jeho
  okraje funguje jako dnes. Klik → řádek a tahátka jsou jen v editaci (dvojklik/Enter na bloku, jak už tabule umí).
- **Monaco na plátně se zoomem.** Panel zdroje je dnes uvnitř uzlu, tedy pod `transform: scale()` plátna Vue Flow;
  Monaco v transformovaném kontejneru počítá polohu kurzoru a výběru chybně. Na tabuli proto panel zdroje otevřít
  jako ukotvený overlay v měřítku obrazovky u bloku (`registerMarkdownOverlay`, stejně jako popovery editoru), ne
  uvnitř uzlu; v ukotveném panelu je i náhled vedle zdroje. Ověřit prototypem jako první krok bodu 3 v § 5.
- **Tahátka nejsou spojnice tabule.** Spojení dvou uzlů *uvnitř* diagramu píše `A --> B` do zdroje; spojnice tabule
  vede k bloku jako celku. V editaci bloku tabule svoje úchyty spojnic skryje, aby se gesta nepletla.
- **Testy tabule**: `BoardBlock.test.ts` a příklad tabule v galerii (`dev/BoardEditorExample`) pokrýt blokem
  s diagramem a spojnicí, který přežije změnu zdroje beze změny geometrie prvku.

### 4.8 Výkon tabule s ~20 diagramy a vedení spojnic (měřeno 2026-12-13)

Vývojová instance ze zdrojů (Vite bez sestavení, Development), Chromium bez okna 1920 × 1080, tabule s 20 bloky diagramu
(vývojový 8/14/24 kroků, sekvenční 4 × 12 zpráv, tříd 6, stavový 8, ER 5; každý 420 × 260), 20 poznámkami a 30 spojnicemi
(lomené, oblé, rovné). Přizpůsobení oknu dává 50 %, takže se kreslí všech 20 diagramů (pod 40 % zůstávají dlaždicí s názvem).
Dlouhé úlohy (> 50 ms) z `PerformanceObserver`:

| Krok | CPU 1× | CPU 4× | CPU 4×, stejná tabule bez diagramů |
|---|---|---|---|
| Otevření (karty na obrazovce) | 354 ms | 2,4 s | 2,1 s |
| První vykreslení 20 diagramů | 0,45 s dlouhých úloh (nejdelší 105 ms) | 10–17 s (nejdelší 1,4–2,4 s) | — |
| Posun kolečkem (60 kroků) | žádná | 0,46 s (nejdelší 159 ms) | 0,29 s |
| Přiblížení Ctrl+kolečkem (40 kroků) | žádná | 0,12 s | žádná |
| Tažení bloku (40 kroků) | žádná | 0,5–1,4 s, p95 snímku 50–67 ms | 0,3 s, p95 33 ms |

- Pomalé je jen **první vykreslení** diagramů (Mermaid na hlavním vlákně); to řeší vykreslovací worker diagramů, ne tabule.
- **Tažení:** každý diagram si přečte motiv znovu, když se změní třída kteréhokoli předka (`runtime.ts`, `themeObserver`),
  a tabule při každém tažení přidávala a ubírala `.board-canvas.is-dragging`. Jedno tažení tak dvakrát přepočítalo styly všech
  20 kreseb (43 přepočtů po 200–860 prvcích, 26 400 prvků). Stav gesta je teď atribut (`data-dragging`, `data-connecting`,
  `data-panning`, `data-refocused`): 5 přepočtů, 3 900 prvků. Zbytek rozdílu proti tabuli bez diagramů je malování a skládání
  vrstev inline SVG (při 4× CPU ≈ 1 s na 40 snímků tažení proti 0,4 s); vlastní vrstva pro každý diagram (`will-change`)
  ho zmenšila jen napůl, nespolehlivě a za cenu rozmazaného textu při přiblížení, proto se nepoužívá. Při 1× CPU je každý
  snímek posunu, přiblížení i tažení pod 16,7 ms.
- **Otevření tabule s 20 diagramy** (po vykreslování v rámci, Chromium new headless, medián 3 otevření): každý blok měl svůj editor jen
  pro čtení a všech 20 se připojilo v jedné úloze. Teď si blok o editor řekne, až je u pohledu (`blockMounting.ts`): jeden za snímek
  (víc, dokud stačí 8 ms), bloky v pohledu dřív, vzdálené až když se přiblíží; do té doby drží místo dlaždice a editor se pak prolne.
  Pravidlo jednoho editoru zůstává (`oneEditor.test.ts`). Vrstva tahátek diagramu navíc četla `getAnimations` pro každé tahátko každé
  nové kresby (280 přepočtů stylů); teď jednou a jen když je co uklidit. 1× CPU: karty 1,48 → 0,64 s, 20 kreseb 4,2 → 2,8 s, dlouhé
  úlohy 656 → 89 ms (nejdelší 446 → 83 ms). 4× CPU: karty 5,7 → 3,3 s, kresby 21 → 12 s, dlouhé úlohy 14 → 8,5 s (nejdelší 4,7 →
  0,5 s). Editor jen pro čtení navíc četl při každé změně svého DOM výběr stránky (prosemirror-view změny bere jen
  u editovatelného, `hasFocusAndSelection` čte výběr u needitovatelného vždy) a každé čtení rozvrhlo tabuli: blok v klidu teď změny
  svého DOM nesleduje (plugin `atlasBoardRestObserver` v `BoardBlock.vue` odpojí `MutationObserver` pohledu, dokud není zapisovatelný;
  výběr chodí dál přes jeho `selectionchange`). Při 4× CPU (A/B v jednom sezení): dlouhé úlohy 7,2 → 6,0 s, kresby 11,6 → 10,6 s,
  čtení výběru po změnách 1,8 s → 0. Zbývá jedno čtení výběru při vzniku každého editoru (konstruktor `EditorView`, ≈ 25 ms za
  blok při 4×, po jednom za snímek). Blok, který čeká na editor, jde dopředu, jakmile se ocitne přímo v pohledu (druhý
  `IntersectionObserver` bez okraje), ne až když přejde okraj 200 px.
- **Vedení spojnic** (Node, deska 240 karet a 312 spojnic z `boardRouting.test.ts`, medián 7 běhů): všechny lomené otevření
  25 ms, snímek tažení 0,6 ms, puštění 7 ms; všechny oblé s popisky 15 ms / 0,7 ms / 4 ms; rovné 3 ms / 0,5 ms / 1,5 ms.
  Rozpočet snímku zůstává 8 ms (`ROUTE_BUDGET`).
- **Tažení a puštění velkého výběru** (Hustá tabule s popisky: 6 rámů, 558 prvků, 40 vybraných karet taženo daleko a puštěno; Chromium
  new headless, 1× a 4× CPU). Přepočet popisků po puštění stál dlouhé úlohy: profil puštění ukázal, že směrovač spotřeboval 642 ms,
  z toho `placeLabel` 231 ms (skoro vše `runsThrough`: každý popisek zkoušel každou blízkou čáru), kreslení oblých čar 109 ms
  (`curveRoute`), a popisky byly mimo rozpočet snímku. Teď: `runsThrough` nejdřív porovná obdélník čáry (a obdélníky čar u popisku),
  popisek se klade bez ohledu na ostatní čáry ve snímku tažení a po puštění v rámci rozpočtu průchodu (jedna čára vždy, zbytek
  v dalších průchodech: `pending()` hlásí i je). Směrovač po puštění 257 ms (popisky 19 ms, `runsThrough` 6 ms, oblé čáry 11 ms),
  dlouhé úlohy při puštění 128–239 ms → 73 ms při prvním puštění a pak žádná při 1× i 4× CPU; snímek tažení 4,7 → 3,1 ms
  (lomené) a 10,4 → 4,0 ms (oblé) v Node, desky 240 karet a 312 čar s popisky: puštění celkem 76 → 36 ms, nejdelší volání 28 → 17 ms.
- **Tažení 40 karet na husté tabuli** (558 prvků, 6 rámů; hlavní vlákno z časové osy Chromia, úlohy nad 8 ms, 4 otevření po 60 pohybech;
  starý kód = stav před těmito změnami, měřeno střídavě v jednom sezení). Profil snímků tažení ukázal, že směrovač spotřeboval
  asi 60 % snímku (`route` 2162 ms za 56 pohybů): spojnice mezi dvěma tažené karty se hledaly mřížkou, jako by se hnuly samy. Teď
  se spojnice, jejíž oba konce se pohnuly o totéž (stejné strany), v tažení jen posune i s popiskem (`carry` v `boardRouting.ts`) a
  okolo karet se vede až po puštění; `route` 2162 → 549 ms. Druhá věc byla při stisku: zvýraznění sousedů (jeden atribut plátna, jehož
  pravidla se týkají každé karty, čáry a popisku) se při stisku vypínalo a přepočet stylů celé tabule (3 770 prvků) trval 40–50 ms
  (hit test prvního pohybu ho vynutil, úloha 100 ms); zvýraznění teď během tažení zůstane, jaké bylo při stisku. 1× CPU: žádná
  úloha nad 50 ms před ani po (nejdelší 34–39 ms, start 11–15 ms; dřívější „≈ 100 ms“ měřil pozorovatel dlouhých úloh, který do
  tažení počítal i najetí kurzoru a puštění); 4× CPU: úloh nad 50 ms 22/11/12/11 → 13/7/6/12, nejdelší 219–522 → 191–206 ms (to je
  tentýž snímek přepočtený na 4×, ne výkyv). Zbytek snímku je hlavně přepočet stylů a malování ~800 pohybujících se prvků.
- „Popisek mimo karty a jiné popisky“ (plán § 2, Později) znamená jedno: popisek se klade podél čáry tak, aby nezakrýval
  karty ani popisky dříve vedených spojnic (`placeLabel` v `boardRouting.ts`, desetiny délky čáry od poloviny); ručně
  posunutý popisek (`labelAt`) zůstává, kde je. Analýza ani plán jiný druh popisků (např. popisky u konců) neuvádějí.

---

## 5. Doporučení pro 5.4 a Později

**5.4 (nejmenší verze, která řeší popsanou bolest):**

1. Ochrana vložení + detekce dvou diagramů (§ 4.3) — 0,5 d, funguje i s dnešní textareou, může jít první.
2. Chyby na řádku česky (§ 4.2) — 1,5–2 d.
3. Monaco inline v panelu, zvýraznění, sdílená historie, vzdálené změny bez skoku, textarea na telefonu (§ 4.1, § 4.4) — 3–4 d.
4. Doplňování (§ 4.4) — 1–1,5 d.
5. Inline SVG pro čtení i editaci (shadow root, sanitizace, tisk, měření tabule), náhled vedle zdroje a
   klik → řádek (§ 4.5) — 2,5 d.
6. Tahátka pro vývojový diagram: přejmenovat, spojit, „+“, směr (§ 4.6) — 3–4 d.
7. Diagram jako uzel tabule: stabilní rámeček, ukazatel v klidu, panel zdroje jako overlay mimo zoom plátna (§ 4.7) — 1,5 d.
8. Testy, příklad v galerii (`ComponentGallery.vue`), aktualizace řádku „Diagram“ v
   `decision-editor-component-ui.md:62` a `content-modules.md:300` — 2 d.

Celkem **≈ 15–18 dní**. Bez migrace dat, beze změny serveru (validátor i Markdown zůstávají).

**Později:**

- Popisek diagramu v Markdownu (dnes se diagram s popiskem v Markdownu/MCP rozpadne na text) — např. volba za
  ```` ```mermaid ````; změna dialektu editoru i serveru (`MarkdownToRich.cs:732`), bez migrace.
- ~~Souběžné psaní do jednoho zdroje po znacích~~: hotovo v 5.4 (rozhodnutí vlastníka 2026-12-09, zdroj je text uzlu; `docs/atlas-5.4-plan.md`).
- Kontrola syntaxe Mermaid při zápisu přes MCP (server nemá JS parser; jen bezpečnostní kontrola).
- Tahátka pro další typy (sekvence: pořadí zpráv; stavy).

## 6. Otevřené otázky pro vlastníka

Rozhodnuto: Monaco, inline SVG v obou režimech, žádný převod na tabuli (viz začátek dokumentu). Zbývá:

1. ~~**Rozsah tahátek**~~ — rozhodnuto: přejmenovat / spojit / „+“ / směr jen pro vývojový diagram stačí.
2. ~~**Popisek diagramu v Markdownu**~~ — rozhodnuto: do 5.4 (plán § 1, krok 8).
3. ~~**Čtenář na tabuli**~~ — rozhodnuto: diagram se na tabuli chová jako graf (v klidu obrázek, interakce jen v editaci).
4. ELK — rozhodnuto: ano, jako volba diagramu (plán § 2).
