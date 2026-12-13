# Zdrojový editor stránky (Markdown s chráněnými bloky)

Stav: schválený návrh k implementaci, 26. 9. 2026. Navazuje na [detail workspace](openapi-detail-workspace.md) a [UI rozhodnutí](decision-editor-component-ui.md).

## Účel a rozhodnutí

Správce prostoru (v Atlasu space Admin + WikiAdmin) opraví špatně importovanou nebo poškozenou stránku v Markdownu. Bloky, které Markdownem neprojdou beze ztráty, jsou chráněné.

| Otázka | Rozhodnutí |
| --- | --- |
| Editor | **Stejný Monaco jako YAML zdroj OpenAPI**; žádný CodeMirror ani další editor. |
| Otevření | Přepínač **Dokument \| Zdroj** nad stránkou; chování návrhu jako YAML (Použít / Zahodit / Pokračovat, dirty guard). V Atlasu od 4.1 je to jediný přepínač dvou pohledů (viz „Přepínač v Atlasu“ níže); `MarkdownDetailWorkspace` se záložkami Dokument/Zdroj zůstává v balíčku editoru a používá ho už jen jeho galerie (`PageSourceTabsPrototype.vue`). |
| Výkon | Monaco se nikdy nenačítá při načtení stránky; jen při otevření záložky, případně prefetch na hover/focus. Skeleton bez posunu layoutu. Rozpočty velikosti v CI. |
| Základ | Živý dokument: při otevření se nejprve uloží vlastní rozpracované úpravy. |
| Dokument během návrhu | Dokud je ve Zdroji neuložený návrh, do dokumentu se nepíše. V Atlasu je dokument po dobu Zdroje skrytý (zůstává připojený) a návrat na něj se na návrh nejdřív zeptá; v galerii balíčku je záložka Dokument jen pro čtení. Cizí živá změna dokumentu rozpracovaný návrh označí `stale` a zablokuje Použít, dokud ho čtenář nesloučí s aktuální verzí (`merge`) nebo nezahodí. |
| Uložení | Hostitel nahradí stránku na serveru jako obnova z historie: nová pracovní revize + auditní událost; odmítnout při cizích neuložených živých úpravách; 409 při změně verze se zachováním návrhu. Není to undo krok (dokumentovaná výjimka z pravidla 6). |
| Ne-admini | Záložka se nezobrazí; zůstává stávající read-only Markdown náhled (`showMarkdownSource`). Monaco se jim nenačítá. |
| Granularita (MVP) | Celé top-level bloky; inline ztrátový obsah (podtržení, YouTrack odkaz…) chrání celý odstavec. Inline tokeny později. |
| Chráněné bloky | Celý blok lze smazat nebo přesunout; úprava uvnitř a duplikace (stejné id dvakrát) je chyba s diagnostikou. |
| Reimport ze ZIPu | Později. |

## Architektura

- **`@atlas/markdown/source`** (nový veřejný vstup podle vzoru `concealment`; smí ho importovat pluginy i `./vue`, core ne): tenký vstup s líným `mountSourceEditor`, headless session a typy.
  - `source/monaco/environment.ts` — jediný vlastník `MonacoEnvironment` (registr workerů s ref-countingem, řetězení hostitelského prostředí).
  - `source/monaco/editor.ts` — `mountSourceEditor(host, { language: 'yaml'|'json'|'markdown', value, ariaLabel, readonly, readOnlyMessage, modelScope, protectedBlocks, onChange, onProtectedEditRejected, onEscape, setup })` → `{ getValue, setValue, setLanguage, setDiagnostics, setReadonly, revealLine, focus, layout, destroy }`. Veřejné typy mají předponu `Source*`/`SourceEditor*` (`SourceProtectedBlock`, `SourceDiagnostic`, …); `MarkdownSourceDiagnostic` je týž typ jako `SourceDiagnostic`. Ctrl+M (macOS Ctrl+Shift+M) přepne Tab na přesun fokusu, klávesnice z editoru vždy odejde.
  - `source/protectedFence.ts` — jediná syntaxe chráněné fence (regex otevření/uzavření, id `[A-Za-z0-9_-]{1,64}`, předpona `Chráněný blok: `), kterou sdílí session i guard.
  - `source/monaco/protectedBlocks.ts` — guard na `model.pushEditOperations` (všechny uživatelské cesty úprav tudy vedou; undo/redo ne a nemusí), dekorace se zámkem, re-scan po každé změně, akce „Vybrat chráněný blok“, aria ohlášení.
  - `source/session.ts` — `createMarkdownSourceSession({ value, plugins })` → `{ text, blocks, protectedBlocks, apply(text), destroy }`. Chráněný je blok, který je ztrátový podle `codec.getMarkdownLossy(block, { ignoreIdentity: true })` (nepočítá se, co session přenáší sama: `headingId`, prezentace obrázku a odkaz na stránku, viz „Co zdroj přenáší sám“), neprojde skutečným round tripem, nebo je existující code block s jazykem `md-protected*`; plus kontrola celého textu. `apply` rozdělí text podle fencí, nahradí je původními uzly, zarovná bloky LCS (nad ~4 mil. buněk tabulky jen společný začátek a konec) a znovu použije původní JSON; `headingId` přenese i na upravený nadpis. Beze změn vrací přesně původní hodnotu.
- **OpenAPI:** `plugins/openapi/monacoSetup.ts` je líný setup chunk (schéma, `configureMonacoYaml`, JSON mód a registrace workerů přes `setup`); `plugins/openapi/sourceEditorLoader.ts` je v eager vstupu pluginu a nese veřejné `mountOpenApiSourceEditor` a `prefetchOpenApiSourceEditor(): boolean` (jako `prefetchSourceEditor`, `false` při Save-Data). `modelScope` obou stran je konstanta `OPENAPI_MODEL_SCOPE` (`plugins/openapi/modelScope.ts`). Jazyk YAML/JSON přepíná `setLanguage` podle přípony souboru.
- **`./vue`:** `MarkdownSourcePanel.vue` + `useMarkdownSourceDraft({ value, plugins, readonly, save })` → `{ text, dirty, stale, busy, diagnostics, apply, discard, reload, merge }`; `save` je hostitelský endpoint, nikdy živý controller. `MarkdownDetailWorkspace` dostane volitelný `label`.

### Přepínač v Atlasu (4.1)

`DocumentEditor.vue` má jeden přepínač `.source-switch` (skupina dvou tlačítek s `aria-pressed`, posuvný palec ze `segmentedThumb.ts` jako ostatní segmentové přepínače) a pod ním dva pohledy: `.document-pane` (`v-show`, editor zůstává připojený, takže přepnutí nemění jeho instanci, výběr ani historii undo) a `.source-pane` (`v-if`, `MarkdownSourcePanel`). Žádná hlavička, titulek ani „Zavřít“: přepínač stojí na místě a stav „otevřená plocha se záložkou Dokument“ neexistuje.

- **Zdroj:** hostitel nejdřív odešle vlastní rozpracované úpravy (`openPageSource` v `App.vue`), pak `openSource()`. Kurzor přejde do Monaca, jakmile je připojené (panel ho bere od záložky i od stisknutého tlačítka přepínače, nikdy z pole, kam čtenář mezitím odešel).
- **Dokument** (klik, Enter/mezerník na tlačítku, nebo Esc ve Zdroji): čistý zdroj se zavře hned, rozpracovaný se zeptá `MarkdownDraftConfirmation` (Pokračovat v úpravách / Zahodit / Použít a zavřít). Kurzor se vrátí do textu dokumentu tam, kde byl. Esc v Monacu nejdřív slouží Monacu (zavře hledání, návrhy, zruší výběr nebo další kurzory); teprve když nemá co zavřít, ohlásí ho panel událostí `escape` (`onEscape` v `mountSourceEditor`). Monaco totiž u každého Esc volá `preventDefault`, takže zvenčí to rozlišit nejde. Esc v dialogu patří dialogu.
- **Návrh nezmizí bez dotazu:** odchod ze stránky, obnova z historie a zamknutí stránky se ptají přes `resolveSourceDraft()` (Pokračovat / Zahodit, bez Použít). Výjimka: ztráta práva nebo selhání editoru zdroj zavře hned, protože návrh už uložit nelze.
- **Výška:** `.source-pane` sahá od svého začátku ke spodnímu okraji okna (na telefonu k liště stránky `PageMobileBar`) s odstupem 16 px, nejméně 320 px. Hlavička stránky nad ním nemá pevnou výšku a sloupec stránky se neroztahuje, proto se začátek panelu měří (`fitSource`: při zobrazení a při změně velikosti okna); žádná konstanta odhadující výšku hlavičky. Stránka se při přepnutí neposouvá.
- **Pohyb:** palec přepínače klouže (`useSegmentedThumb`), zobrazený pohled najede třídou `atlas-view-enter`; při omezeném pohybu se palec nekreslí a pohled se jen krátce prolne bez posunu (tokeny `motion.css`).

### Panel a návrh (fáze 4, implementováno)

- `useMarkdownSourceDraft(options)` vrací navíc `baseText`, `protectedBlocks`, `status` (`closed`/`loading`/`ready`/`error`), `notice` (`{ kind, detail? }`, slova doplní panel), `canApply`, `readonly`, `revision`, `open()` a `close()`. Eager je jen tenká reaktivní skořápka; chování (`vue/sourceDraft.ts`), vstup `./source`, session i Monaco se načtou až v `open()` (zároveň se spustí `prefetchSourceEditor()`). `close()` session zničí a přeruší běžící uložení; při zániku scope se zavře sám. `MarkdownSourcePanel` je async komponenta (při selhání stažení chunku ukáže `role=alert` na místě; nové vykreslení načítání zopakuje); drobná `MarkdownDraftConfirmation` je eager, protože se musí ukázat hned — eager rozpočet `./vue` zůstal beze změny limitu. `value`, `plugins` a `readonly` jsou ref/getter.
- `save(value, text, { signal, base })` (`base`: stránka, ze které text vznikl, 5.4) vrací `void | { ok: true } | { ok: false, reason: 'conflict' | 'live-edits' | 'error', message? }`; vyhozená chyba se `status: 409` je konflikt. Úspěch: uložená hodnota se stane novým základem (text se znovu vygeneruje, editor začne novou historii); pozdější příchod téže stránky od hostitele nic nemění. Konflikt: návrh zůstává, `stale`, Použít zablokováno do „Sloučit s aktuální verzí“ nebo „Načíst aktuální verzi“ (hostitel mezitím aktualizuje `value`). Cizí živé úpravy: návrh zůstává, `stale`, Použít lze zopakovat. Chyba: zpráva, návrh zůstává. Atlas (5.4, P6): přepnutím z dokumentu do zdroje server sám uloží čtenářovy živé úpravy a zvýší verzi; když novější verze obsahuje přesně `base`, uloží Atlas zdroj znovu na ní (nikomu nic nepřepíše), jinak je to konflikt. Odmítnutí 409 server zapisuje do logu (kód a trasa), aby šlo „neuložilo se“ dohledat.
- Změna základu: čistý návrh ji převezme (debounce 250 ms), rozpracovaný se označí `stale` („Stránka se mezitím změnila“). Dokud je fokus v editoru, čistý návrh se nepřegeneruje (nerozbije kurzor, scroll ani undo čtenáře): převezme změnu po odchodu z editoru, a začne-li čtenář psát na starém základu, návrh se hned označí `stale`. Během ukládání se Zahodit ignoruje. Reload/Zahodit znovu generují z aktuální hodnoty; panel před zahozením rozpracovaného návrhu žádá potvrzení.
- Sloučení zastaralého návrhu (5.4): `merge()` vytvoří relaci z aktuální hodnoty a `session.mergeDraft(základ, návrh)` sloučí po řádcích tři texty (diff3: základ návrhu, návrh, aktuální text; základ obnovené zálohy je její vlastní). Část, kterou změnila jen jedna strana, převezme tu změnu; stejnou změnu obou stran jednou; část změněnou oběma různě zapíše jako kolizi mezi `<<<<<<< Váš návrh`, `=======` a `>>>>>>> Aktuální verze` s chybou na řádku `<<<<<<<`. Chráněný blok, který základ drží stejně jako aktuální stránka, dostane id nové relace (každá relace je losuje znovu). Návrh pak stojí na aktuální stránce (`merged`, s kolizemi `merge-conflicts`) a `apply` odmítne text, dokud v něm zůstane značka `<<<<<<<` nebo `>>>>>>>` s těmito popisky (značku, kterou stránka sama obsahuje, třeba ukázku v bloku kódu, nepočítá). Po odmítnutí 409 se nesloučí nic, dokud nedorazí aktuální verze: sloučení se stejnou stránkou by jen zrušilo blokaci a Použít by přepsalo verzi, která vyhrála. Značky jsou v jazyce rozhraní, takže po přepnutí jazyka je `apply` nepozná; osamělé `=======` po smazání obou značek udělá z řádku nad ním nadpis. LCS je ta, kterou relace zarovnává bloky (`MAX_ALIGNMENT_CELLS`): nad ní se změněný střed jedné strany počítá jako přepsaný celý, takže se kolize nanejvýš rozšíří.
- Diagnostiky z `session.apply` jsou značky v Monacu i seznam pod editorem (klik = přechod na řádek); chyby blokují uložení, varování ne.
- Blok kódu (5.4): neuzavřený blok, který by pohltil zbytek stránky, je chyba na jeho prvním řádku; řádek ```` ```jazyk ```` uvnitř bloku se stejným nebo kratším ohraničením je chyba na tom řádku (blok neuzavře a další holé ```` ``` ```` ho ukončí předčasně). Oprava je v hlášce: uzavřít blok, nebo ukázku s ohraničením ohraničit delším. Writer obojí nikdy nenapíše (kód s ohraničením dostane delší), takže jde vždy o úpravu ve zdroji. Varování by se po uložení ztratilo s novým textem, proto chyby.
- `MarkdownSourcePanel :draft` (volitelně `ariaLabel`, výchozí „Zdroj stránky“; události `applied` a `escape`, Esc, který Monaco samo nevyužilo): jediný zpožděný stav `role=status` panelu (po 300 ms „Připravuje se zdroj stránky…“, pak „Načítá se editor zdroje…“, `aria-busy`), mezitím skeleton s textem, který uvnitř `aria-busy` zůstává tichý, a Monaco s chráněnými bloky; oprávnění změněná během načítání se po připojení znovu použijí, nahrazený `draft` editor připojí znovu; Použít až po připojení editoru. Selhání Monaca → `role=alert` se „Zkusit znovu“ a čitelný `<pre>`; selhání session → alert se „Zkusit znovu“. Readonly: editor jen pro čtení, bez Použít/Zahodit. Během ukládání je editor jen pro čtení. Panel importuje pouze malý vstup `./source`; Monaco i session jsou za `import()`.
- Galerie: příběh `page-source` hostí `PageSourceTabsPrototype.vue` (Dokument/Zdroj, falešné uložení: úspěch, 409, cizí úpravy, chyba; odebrání oprávnění; téma). e2e `tests/e2e/page-source.spec.ts`.
- Vzhled (5.4): editor zdroje se nemá poznat jako cizí komponenta. Monaco dostane téma `atlas-source`, které `monaco/editor.ts` sestaví z barev hostitele (`--paper`, `--text`, `--text-dim`, `--line`, `--accent`: pozadí, okraj, čísla řádků, aktuální řádek, výběr, kurzor, posuvník, našeptávač); barvy syntaxe zůstávají Monaca. Téma sleduje přepnutí světlého a tmavého režimu za běhu. Písmo je hostitelovo `--font-mono` 13/20 px s odsazením 12 px; skeleton (`skeleton.ts`) je vysázený stejně (čísla řádků, okraj, zalamování), takže Monaco se do něj jen prolne (`--md-motion-base`) a nic se neposune.
- Lišta panelu: jeden řádek stavu (`role=status`: načítání, ukládání, uloženo, jen pro čtení, „Neuložené změny“) a Zahodit změny / Použít nahoře; výstrahy (konflikt, změna stránky, chyba) jsou karta nad textem. Hostitel smí lištu vykreslit sám slotem `toolbar` (`MarkdownSourceToolbar`); Atlas ji tak dává do řádku přepínače Dokument | Zdroj (stav vlevo, akce vpravo, tlačítka Atlasu) a kartu zdroje staví do sloupce nadpisu stránky. Načítání delší než 300 ms ukáže proužek u horního okraje.
- Záloha rozepsaného návrhu (5.4): volba `backup` (`MarkdownSourceBackupStore`: `load`/`save`) drží neuložený text přes pád prohlížeče nebo zavřenou kartu. Rozepsaný návrh se zapíše 400 ms po poslední změně, při `close()` a při `pagehide`. `Použít` a `Zahodit` zálohu smažou. Další `open()` ji nabídne (`backup`: čas a `current`). Záloha z téže verze stránky se obnoví jako běžný návrh. Záloha ze starší verze se obnoví jako zastaralý návrh (`changed`), který nejde použít, aby nepřepsal cizí změny, dokud se nesloučí s aktuální verzí; do té doby si v záloze drží svůj původní základ. Dokud čtenář o nabídnuté záloze nerozhodne, psaní ji nepřepíše. Atlas ji drží v localStorage prohlížeče podle účtu a stránky (`editor/pageSourceBackup.ts`, načítá se až s editorem); ruční odhlášení zálohy smaže (`forgetPageSourceBackups`), relace ukončená serverem je ponechá.
- Napovídání (5.4, `source/markdownCompletion.ts`, v líném chunku Monaca, bez workeru): po ohraničení ```` ``` ```` nabídne prázdný blok kódu (první, takže Enter hned za ohraničením udělá blok s kurzorem uvnitř), komponenty Atlasu ve tvaru, jaký píše writer (`a-table`, `a-chart`, `a-contact`, `a-overview`, `a-toc`, `a-openapi`, `mermaid`) a běžné jazyky; po `> [` pět druhů informačního boxu a skrytý obsah `[!a-concealed]`; po `[[` stránky hostitele (volba `pages` = `MarkdownPageSource`, v Atlasu `createPageSource`) a vloží `[název](adresa)`. Nový odkaz je obyčejný odkaz; odkazem na stránku zůstává jen ten, který stránka už měla (viz „Co zdroj přenáší sám“). Ručně napsané `[[Název]]` (5.4) Použít převede jako zápis přes MCP: jediná stránka toho názvu (bez ohledu na velikost písmen), kterou smí čtenář odkázat, se stane odkazem na stránku; víc stránek nebo žádná nechá text s upozorněním na řádku. Escapovaná závorka (`\[\[`) a kód zůstávají textem (`pageTitleLinks`, volba `pages` u `useMarkdownSourceDraft`). Ctrl+Mezerník na začátku řádku nabídne začátky bloků (nadpis, seznamy, úkol, časová odrážka s dnešním datem, tabulka, citace, box, kód, vzorec, čára, komponenty). Uvnitř bloku kódu nenabízí nic, ani pro jeho uzavírací ohraničení. Slova seznamu jsou ve slovníku `markdownStrings.source.completion`.


Formát chráněného bloku (sloupec 0, prázdný řádek před a za):

````
```md-protected b3
Chráněný blok: Graf „Tržby 2025“
```
````

Chráněná položka nebo buňka (5.4, P7): seznam (odrážky, číslovaný, úkoly, časová odrážka) nebo tabulka, jejíž ostatní položky či buňky jsou text, chrání jen tu položku nebo buňku, která Markdownem neprojde. Na jejím místě stojí značka, zbytek seznamu nebo tabulky se upravuje jako text:

```
- první položka
- ⟦md-protected b7 Položka seznamu „podtržená“⟧
- [x] ⟦md-protected b8 Úkol „hotovo“⟧
| ⟦md-protected b9 Buňka „jedna“⟧ | x |
```

- Značka je text odstavce položky nebo buňky; `apply` za ni vrátí původní položku nebo buňku beze změny (i stav úkolu). Položku se značkou lze smazat (s řádkem) nebo přesunout v rámci seznamu i do jiného seznamu stejného druhu; buňku v rámci tabulky.
- Chyba na řádku, Použít se neprovede: změněná značka, tatáž značka dvakrát, značka mimo celou položku nebo buňku seznamu či tabulky nejvyšší úrovně, úkol přesunutý do odrážek.
- Položka je text, když se seznam jen s ní přečte zpět jako ona; buňka, když se zpět přečtou její bloky. Celý seznam nebo tabulka zůstane chráněný blok, když textem není žádná jeho položka, nebo když se ani se značkami nepřečte zpět (třeba tabulka bez řádku záhlaví).
- Guard Monaca chrání jen úsek značky (`startColumn`, `endColumn` v `MarkdownSourceProtectedRange`); odrážka položky a ostatní buňky řádku se upravují. Ctrl+Shift+B na značce vybere značku. Zastaralý návrh (`mergeDraft`) pozná značku podle jejího textu bez id.

### Co zdroj přenáší sám (doplněk 11. 11. 2026)

Ochrana je výjimka: měření nad skutečnou wiki (352 stránek, 11 068 bloků) ukázalo, že většinu zamčených běžných bloků (seznamy kroků se snímky, odstavce a tabulky s adresami) zamykaly čtyři věci, které text beze ztráty unese. Blok s nimi je proto upravitelný:

| Co | Jak |
| --- | --- |
| Prezentace obrázku (šířka, zarovnání, ořez, popisek) | V textu je `![alt](adresa)`. Obrázek s adresou, kterou stránka už obsahuje, dostane při `apply` prezentaci toho původního; nová adresa je nový obrázek s výchozí prezentací. Dva obrázky se stejnou adresou a různou prezentací zůstávají chráněné. |
| Odkaz na stránku (`pageReference`) | V textu je `[název](adresa)`. Odkaz se stejnou adresou i názvem je při `apply` zase odkazem na stránku; s jiným textem je to obyčejný odkaz. |
| Text, který jen vypadá jako adresa | Zdroj čte doslovně: holá adresa nebo doména je text, odkaz se píše `<adresa>` nebo `[text](adresa)`. Stejně čte Markdown server (`MarkdownToRich`). |
| Víc mezer za sebou uvnitř řádku | Zůstávají, jak jsou napsané. |

| Seznamy stejného druhu hned za sebou | Mezi nimi je řádek `<!-- -->`; bez něj by je Markdown přečetl jako jeden seznam. Řádek lze i napsat nebo smazat. Jinde než samostatně mezi dvěma seznamy je to obyčejný text. |
| Tabulka, kterou GFM neunese (spojené buňky, víc bloků v buňce) | Píše se jako ```` ```a-table ```` a o ochraně rozhoduje skutečný round trip. |
| Rozvržení bloku (5.4): zarovnání odstavce a nadpisu, šířky sloupců, barva buňky, výška řádku, zarovnání buňky jiné než sloupce | Nese ho identita bloku, jako adresa nese prezentaci obrázku: blok se stejným textem kdekoli na stránce (přesunutý, zkopírovaný) má rozvržení toho původního, upravený blok na svém místě rozvržení toho místa (po pozicích, jako id buněk) a tabulka, na kterou odkazuje graf, rozvržení podle svého `{#id}`. Zarovnání sloupce napsané v textu (`:---:`) má přednost. Dva bloky se stejným textem a jiným rozvržením se nepřenášejí: ten s rozvržením zůstane chráněný. |
| Vnořený číslovaný seznam, který nezačíná od 1 | Oba writery ho po odstavci položky oddělí prázdným řádkem (CommonMark nechá odstavec přerušit jen seznam od 1). |

Přenáší se jen to, co text na stránce určuje jednoznačně: adresa obrázku ve dvou velikostech, nebo odkaz, který je jinde na stránce obyčejným odkazem se stejnou adresou i textem, se nepřenáší (blok, který by tím ztratil, zůstane chráněný). Odkaz s vlastním popiskem (`"tip"`) zůstává odkazem. Mezery se drží jen uvnitř řádku: text bloku začíná a končí bez nich, jak ho čte editor dokumentu.

Dál se neliší blok kódu s jazykem `""` od bloku bez jazyka a seznam, jehož uložená těsnost (`tight`) neodpovídá obsahu, se ukáže tak, jak ho Markdown přečte.

### Nadpis se jmenuje v textu (doplněk 11. 11. 2026)

Nadpis, který nese víc než text, se ve zdroji píše se svým ID, jak ho píše server (`RequirementHeadingMarkdown.cs`, port v `src/Atlas.Web/src/projector/requirementHeadingMarkdown.ts`, shodu hlídá `tests/fixtures/content/requirement-heading-lines.json`):

```
### Certifikát {#portal.cert state=waiting_for_input kind=inbound party="Jan Novák" system=NIA stateLabel="čeká na IT"}
## Starý název {#novy-nazev}
```

- Požadavek: `state` (planned, in_progress, waiting_for_input, done, blocked, not_applicable), `kind` (inbound, outbound; internal se nepíše), `party`, `partyContact`, `system`, `from`, `stateLabel`. Hodnota s mezerou, uvozovkou, složenou závorkou nebo zpětným lomítkem je v uvozovkách. Stejný zápis píše editor i do uloženého Markdownu, jak to dělá server. Změna `state=` je tentýž zápis atributu jako ze stavové nabídky; nic dalšího nabídka neukládá.
- Nadpis s aliasy bez stavu píše `{#id}` jen zdroj; aliasy se vrátí nadpisu se stejným ID.
- Identita je ID, ne místo: přesunutý oddíl si nese stav, stranu i aliasy; smazaný nadpis nic nepředá; nový nadpis bez `{…}` je obyčejný; `{state=planned}` bez ID je nový požadavek. Pojmenovaný je nadpis, kterému čtení dalo ID z jeho bloku (ID smí být kterýkoli token bloku). Obyčejný nadpis (jen `headingId`) se píše jako dřív a ID si drží podle místa, ale nikdy nepřevezme ID pojmenovaného nadpisu.
- `{#id}` bez dalšího u existujícího požadavku znamená „tento nadpis, jak byl“ (jako `RichMarkdownMerge` na serveru): stav i ostatní atributy zůstávají. Udělat z požadavku obyčejný nadpis jde v editoru dokumentu.
- Změní-li se `state=` a vlastní název stavu (`stateLabel`) zůstane, jak byl, název se smaže, jako ve stavové nabídce a v MCP; nově napsaný název zůstane.
- Chyby na řádku, Použít se neprovede: ID, které na stránce není; stejné ID dvakrát; neznámý atribut, stav nebo druh; `partyContact` bez `party`; řádek nadpisu, kterému zmizel blok, zatímco nadpis zůstal (požadavek by zanikl: vraťte `{#id …}`, nebo smažte celý nadpis).
- Požadavek bez trvalého ID (dočasné `v3-h2` nebo žádné) se ve zdroji nejmenuje, proto zůstává chráněný.
- Název končící `#` se píše s `\#`, jinak by ho Markdown četl jako uzavření nadpisu (oba writery).
- Blok čte jen zdroj stránky: vložený nebo importovaný Markdown a text asistenta v editoru dokumentu ho nechávají textem, jako dřív. Čtečku přináší plugin požadavků Atlasu; samotný balík ji nemá, nadpis s aliasy v něm proto zůstává chráněný.

### Chráněný blok ukazuje celý text (doplněk 11. 11. 2026)

Pod popiskem je ve fenci celý text bloku tak, jak ho píše Markdown writer (každá položka, buňka, adresa odkazu, text komponenty): dá se číst i hledat (Ctrl+F), ale nikdy se nečte zpět; `apply` vrací původní uzel a jakoukoli změnu uvnitř hlásí jako chybu na daném řádku. Řádek textu, který by začínal fencí, se ukáže s vlnovkami (`~~~`), aby blok nemohl uzavřít. `MarkdownSourceBlock.text` a `MarkdownSourceProtectedRange.text` nesou tento text, `endLine` už není `startLine + 2`.

Chráněné zůstává (měření po úpravách: 108 bloků mimo staré bloky požadavků, na 57 z 352 stránek; po P7 a P8 viz „Měření 5.4“ níže):

- nadpis s aliasy uvnitř citace, informačního boxu nebo seznamu (zápis `{#id}` platí jen pro nadpis nejvyšší úrovně) a řádek závislostí pod požadavkem (odkazy `atlas://…` s vlastním tvarem);
- přehled požadavků: oba writery ho píší jako vypočtený řádek „Stav nasazení: …“, který se nečte zpět (```` ```a-overview ```` mají jen ostatní druhy přehledu);
- tabulka bez řádku záhlaví nebo se záhlavím v těle: writery pro ni volí GFM, které to neunese;
- položka seznamu nebo buňka tabulky, která Markdownem neprojde, jako značka uvnitř jinak upravitelného seznamu či tabulky (P7);
- komponenty bez zápisu, který by se četl zpět (příloha, graf s tabulkou mimo stránku), podtržení;
- text s mezerou na začátku nebo konci bloku a adresa, kterou čtení přepíše (znaky mimo ASCII v odkazu).

### Měření 5.4 (13. 12. 2026)

Snímek skutečné wiki z 2. 11. 2026 (384 stránek, 12 986 bloků), zdroj s obsahovými pluginy Atlasu bez pluginu požadavků (staré bloky požadavků, 2 047, a přehledy požadavků, 39, jsou proto chráněné v obou měřeních a nepočítají se). Před P7, P8 a přenosem rozvržení: 165 chráněných bloků na 66 stránkách. Po nich: 124 bloků a 9 chráněných položek či buněk na 61 stránkách.

| Chráněné | Před | Po | Proč zůstává |
| --- | --- | --- | --- |
| odstavec | 70 | 70 | mezera na začátku nebo konci bloku (text z PDF), odkaz na stránku, který je jinde obyčejným odkazem |
| tabulka | 47 | 12 | první řádek nejsou buňky záhlaví; ostatní chránila hlavně id, která v nich nechal smazaný graf (teď je nese identita), v jedné zůstala chráněná jen buňka |
| obrázek | 32 | 32 | tatáž adresa ve dvou velikostech |
| seznam | 11 | 9 + 8 položek | položka s nejednoznačným odkazem nebo s prázdným odstavcem a vnořeným seznamem |
| OpenAPI, skrytý obsah | 4 | 1 | skrytý obsah s mezerou na začátku odstavce |
| nadpis | 1 | 0 | zarovnání nese identita |
| buňka tabulky | – | 1 | |

### Markdown dialekt editoru (doplněk 28. 9. 2026)

Zdroj píše stejný Markdown jako editor ve všech cestách (načtení hodnoty, `insertContent`, vložení, `apply`) a až na doslovné čtení (výše) ho stejně i čte, pokud schéma obsahuje cílový uzel nebo značku. Tyto bloky proto nejsou chráněné a upravují se jako text:

| Zápis | Výsledek |
| --- | --- |
| `#### Nadpis` | Nadpis úrovně 4. `#####` a `######` se převedou na úroveň 4 s varováním. |
| `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!CAUTION]` + citovaný obsah | Informační box `note` / `tip` / `warning` / `important` / `caution`; všech pět se zobrazí zpět beze změny. Ostatní typy Obsidianu se mapují jako při vložení; sbalitelný `> [!tip]- Název` vytvoří nadpis nad informačním boxem (o úroveň pod nadpisem před ním; sbaluje se každý nadpis). Obyčejná citace zůstává citací. |
| `==text==` | Zvýraznění; ne v inline kódu, cíli odkazu, autolinku ani holé URL (ani ve zdroji, kde holá URL zůstává textem). |
| ```` ```mermaid ```` | Diagram (plugin `diagrams`); popisek je volba na řádku: ```` ```mermaid caption="…" ````. |
| `$$` … `$$`, ```` ```math ````, `$…$` | Blok / řádková matematika (plugin `math`). Výraz, který tyto zápisy nepřenesou beze změny, zůstává chráněný. |
| ```` ```a-openapi ```` | Specifikace OpenAPI (5.4, plugin `openapi`): hlavička `filename`, `mode`, `uploadedBy`, řádek `---` a pod ním specifikace beze změny; upravuje se jako text. Specifikace s `\r` nebo NUL (Markdown konce řádků sjednotí) zůstává chráněná. Její řádky (i za prefixem citace nebo seznamu) se do limitu textu stránky (1 MB) nepočítají, má vlastní (512 KiB) a počítá se do limitu JSON; stejně počítá zápis přes MCP a API (`Rules.TextLength`, `savePage.ts textLength`). Úryvky hledání ji ukazují jako název souboru a zdroj, bez nahrávajícího. Text pro AI nese dál jen souhrn a oddíly operací a schémat (`WriteForModel`). Hledání ji indexuje jednou a v rozsahu jako dřív: tělo vyhledávacího dokumentu počítá kód (`SearchText.Body`, 5.4; příkaz SQL ho dostane jako parametr), z ohraničení v něm zůstane jen název souboru a zdroje specifikací stránky následují za textem, nejvýše 300 000 znaků. Existující instalace dostane nové tělo přestavbou vyhledávání (úloha `search.documents-rebuild` v Úlohách), kterou zařadí migrace 2026121310 tam, kde aktuální revize nese ohraničení `a-openapi`; obnova zálohy ji zařadí vždy. Změřeno (12. 2026, syntetická data): 10 000 stránek s pracovní i publikovanou revizí, 1 % se specifikací 300 KB, za 59 s v 200 dávkách po 50 stránkách, dávka v mediánu 0,23 s, nejvýš 0,65 s; dávka 50 stránek se specifikací 1 MB v obou revizích 9 s. |
| `> [!a-concealed] {reveal=button reconcealAfterMs=5000 completeAtPercent=null}` + citovaný obsah | Skrytý obsah (5.4, plugin `concealed`); nastavení jen s hodnotami jinými než výchozí (`scratch`, `1500`, `70`), bez nich jen `> [!a-concealed]`. Neplatné nastavení nebo neznámý `[!a-…]` je chyba na řádku. Odkaz na heslo a příloha uvnitř zůstávají tokenem (vlastník 2026-12-08). Model existující skrytý obsah ze stránky nečte (`atlas_get_page`, asistent, AI shrnutí změn): projekce ho ukazuje jako značku `⟦c:N⟧`, jako ho vynechává index AI; napsat ho může. Úryvky hledání (i `atlas_search`) skrytý text ukazují jako před 5.4, bez značky a nastavení. |

Text, který dialekt jen připomíná, se escapuje (5.4, oba writery stejně, `core/markdownText.ts` a `EditorMarkdownWriter`): `&` entity se píše `&amp;` (`&amp;lt;yyyy&amp;gt;`), `==`, které by otevřelo zvýraznění, jako `\==` (ne ve slově, které začíná `https://`, `ftp://` nebo `www.`; to čtení nechává textem), a `$`, které by otevřelo vzorec, jako `\$`. Escapuje se jen to, co by se jinak přečetlo jako značka: `a == b` nebo `$ 5` zůstanou, jak jsou, a bez zvýraznění či matematiky ve schématu se nic z toho neescapuje. Mezera na okraji tučného textu, kurzívy, přeškrtnutí nebo zvýraznění se píše vně značky (`** a**` Markdown není); u tučného textu a kurzívy tuto neviditelnou změnu kontrola round tripu nebere jako rozdíl, takže blok zůstane upravitelný. Zvýrazněná nebo přeškrtnutá mezera je vidět, proto takový blok zůstává chráněný. Řádek ve vzorci `$$`, který začíná jako ohraničení (`~~~` je v TeXu mezera), se píše do ```` ```math ````. Dřívější blok kódu s jazykem `mermaid` nebo `math` by se po zpětném načtení změnil, proto ho chrání kontrola round tripu jako celý blok (`round-trip`). Wiki.js třídy, wiki odkazy, poznámky pod čarou a další zápisy cizích wiki platí dál jen pro vložení a přetažení souboru. Text `:secret{` se píše `\:secret{` (jinak by se četl jako odkaz na heslo, nebo ho čtení odmítlo); text jako `:secret(` direktivou není a MCP ho čte i píše jako text. Podtržítko zůstává bez escapu jen mezi dvěma písmeny nebo číslicemi (`snake_case`); vedle dalšího podtržítka se escapuje také (`___` je `\_\_\_`), jinak by se zbylé podtržítko spárovalo s dalším v odstavci jako kurzíva. Server čte `==` uvnitř holé adresy jako text, stejně jako editor: adresu, doménu i e-mail pozná podle stejných vzorů, jaké používá linkify editoru (`src/Atlas.Markdown/schema/linkify-patterns.json`, generuje je `src/schema/linkify.test.ts` i s případy, na kterých se server kontroluje, `BareLinksTests`).

### Smlouva Markdownu a test shody (5.4)

Každý uzel a značka schématu má deklarovaný tvar v Markdownu (`src/schema/markdownForms.ts`): `standard` (CommonMark, GFM, nepředponové zápisy dialektu), `dialect` (```` ```a-… ````, `[…](a-…:…)`, `::secret{…}`) nebo `token` (zatím bez tvaru, který se čte zpět; zdroj ho ukáže jako chráněný blok). Test `src/schema/conformance.test.ts` (běží s testy editoru, tedy v CI):

- selže pro uzel nebo značku bez deklarace a pro deklaraci, kterou schéma nemá; vzorky bere z `web-document.json`, který podle `manifest.test.ts` obsahuje každý uzel, takže nová komponenta je v testu sama;
- každý uzel a značku dá do odstavce, nadpisu, odrážky, číslovaného seznamu, úkolu, citace, informačního boxu a buňky tabulky a k tomu záludné texty (entity, `==`, `$`, ohraničení, `:secret{`, …) samotné i tučně; `standard` a `dialect` musí zůstat upravitelné, `token` chráněný, a nezměněný text vrací tutéž stránku;
- co zdroj ještě chrání, ač by nemusel, je v `PENDING` s důvodem a balíkem; test selže i tehdy, když se položka opraví a v seznamu zůstane, takže seznam jen ubývá;
- každý upravitelný vzorek opravdu upraví: slovo vedle komponenty změní a výsledek porovná přesně (upravený blok se čte z Markdownu, nevrací se z uložené stránky); blok navíc přidá za odstavec jako kopii, která se čte z Markdownu a musí být tímtéž blokem; blokové komponenty zkouší i v položce seznamu a v citaci;
- generuje korpus `tests/fixtures/content/conformance.json` (dokument na řádek, všech osm kontextů). Na serveru z něj `EditorMarkdownWriterParityTests` píše `expected/conformance.json` a webový test vzorových souborů ověří, že editor píše bajtově stejný Markdown; `MarkdownConformanceTests` pošle každý vzorek cestou MCP (projekce s `⟦c:N⟧` a sloučení zpět): blok musí být v projekci textem, ne jednou neprůhlednou značkou, a úprava slova změní jen to slovo. Co server ještě ukazuje neprůhledně, má jeho vlastní seznam `Pending`, který se také jen zmenšuje.

Obsah dokumentu je blok ```` ```a-toc ```` s klíči `title`, `minLevel` a `maxLevel` (5.4, P5; oba writery stejně, `MarkdownDialect.TocMarkdown`); seznam nadpisů se dál počítá ze stránky. Ve zdroji jde upravit název a úrovně; chybný klíč nebo úroveň mimo 1–6 je chyba na řádku bloku. Zdroj čte to, co uživatel napsal, přísně: neznámá nebo neplatná komponenta ```` ```a-… ```` je chyba, ne blok kódu, který by komponentu při uložení nahradil (úseky, na které uživatel nesáhl, se berou z toho, co zdroj přečetl při otevření). Server čte ```` ```a-toc ```` také (MCP, API; `MarkdownDialect.ReadToc`).

Řádkové komponenty, které se píší jako odkaz nebo znak (odkaz na stránku, úkol YouTrack, emoji), zdroj při čtení vrací podle identity (5.4, P4). Znak emoji se hledá jako celý znak (👍 není začátek 👍🏽, 🇨 není začátek 🇨🇿), nikdy v kódu, a jen když ho stránka nemá jinde jako obyčejný text (pak by nešlo říct, který z nich napsaný znak je): zjistí, jak se každý řádkový uzel stránky zapíše a přečte, a odkaz se stejnou adresou a textem, nebo znak emoji v textu, je zase tím uzlem. Odstavec s nimi je proto upravitelný; odkaz s jiným textem je obyčejný odkaz. Nová řádková komponenta, která se zapíše jako jeden odkaz nebo symbol, se tak vrací sama; deklaruje se jako `standard` a test shody to ověří.

Po změně zápisu nebo schématu: `ATLAS_UPDATE_SCHEMA=1 pnpm --filter @atlas/markdown exec vitest run --configLoader runner src/schema/conformance.test.ts`, pak `ATLAS_UPDATE_GOLDEN=1 dotnet test tests/Atlas.Server.Tests --filter EditorMarkdownWriterParityTests`.

## Fáze

| Fáze | Obsah | Dny |
| --- | --- | --- |
| 0 | Spike + regresní harness guardu (psaní, IME, paste, drop, cut, multi-cursor, přesun řádků, replace-all, undo/redo) | 0,5 |
| 1 | `./source` entry, sdílené prostředí a editor, převedení OpenAPI, architecture contract, exporty; OpenAPI e2e | 1,5 |
| 2 | Headless session, fixture z reálných importovaných stránek | 3–3,5 |
| 3 | Chráněné bloky v Monacu | 2–2,5 |
| 4 | Panel + draft composable, `label`, galerie `PageSourceTabsPrototype.vue` (fake save, 409, odebrání práv) — hotovo | 2 |
| 5 | e2e Chromium/WebKit, NVDA/VoiceOver, dokumentace, bundle check | 1,5–2 |
| Atlas | Endpoint, audit, oprávnění, 409, reload kolaborace | 3–4 |

Rizika: závislost guardu na připnutém Monacu 0.52.2 (test všech cest úprav), IME ve WebKitu, replace-all zasahující blok se v MVP odmítne celý, stránky s mnoha inline ztrátovými značkami budou z velké části chráněné.

## Načítání na vyžádání (doplněk)

- Jediný líný chunk `src/source/monaco/editor.ts` přes cachovaný `import()` v `src/source/index.ts`; seznam přibalených Monaco funkcí v jednom souboru (`slim.ts`): find, folding, clipboard, contextmenu, linesOperations, multicursor, wordOperations, bracketMatching, cursorUndo, indentation, format, toggleTabFocusMode (Ctrl+M, žádná past klávesnice), hover, message/readOnlyMessage, gotoError, suggest. Tokenizéry Markdown/YAML registrovat přímo (bez `*.contribution.js`, aby nevznikl druhý fetch).
- JSON jazyk + worker, `monaco-yaml` a OpenAPI schéma v líném OpenAPI setup chunku (`plugins/openapi/monacoSetup.ts`); Markdown nepotřebuje worker (vypnout word-based suggestions a quickSuggestions; detekce odkazů ani zvýraznění výskytů se nepřibalují).
- Veřejné typy `./source` nesmí obsahovat Monaco typy; `createMarkdownSourceSession` je async.
- `prefetchSourceEditor()` jen na hover/focus prvků vedoucích ke zdroji (tlačítko úpravy zdroje OpenAPI, tlačítko „Zdroj“ přepínače Atlasu, `tab-intent` z `MarkdownDetailWorkspace` v galerii balíčku); no-op při `saveData`; nikdy při startu stránky ani v idle.
- Čekání: okamžitě read-only `<pre>` se skutečným textem a stejnými metrikami písma jako Monaco (bez posunu layoutu), `aria-busy`, status „Načítá se editor zdroje…“ po ~300 ms (jen když hostitel nehlásí načítání sám přes `aria-busy`), Použít až po načtení; chyba → `role=alert` se „Zkusit znovu“, `<pre>` zůstává.
- Kontrakt v `tests/contracts/architecture.mjs`: z žádného vite entry se po statických importech nedostat na `monaco-editor`/`monaco-yaml`. e2e síťové testy: žádný `sourceEditor-*`/worker request při načtení stránky, otevření workspace v režimu dokumentu ani na záložce API.
- Odhad knihovny po doplnění: 11,5–13,5 dne (+3–4 dny Atlas).
