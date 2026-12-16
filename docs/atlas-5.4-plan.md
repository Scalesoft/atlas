# Atlas 5.4 — roadmapa (hotovo, připraveno k vydání)

Stav: **hotovo 2026-12-13** na větvi `claude/atlas-5-4-306e26`: § 1 (kroky 1–9), § 2, § 4 (P1–P8) a § 5 (F0–F4 a graf na uzlech);
odchylky v § 3. Vlastník 2026-12-13: **žádné dluhy do 5.5** — vše, co plán odsouval („Do 5.5“, „Později“, zkratky v kódu a známé
limity), je hotové v 5.4 (§ 6). Před vydáním automatické kontroly (celá sada, e2e v Podmanu, upgrade dat z 5.3.7), kontrola
konzistence UI a UX a proklikání vlastníkem; do develop a main až po něm.

Kódové jméno: **Woven Wolfberry** (kustovnice, goji). Značka: `wolfberry` — větvička s bobulemi a motivem diagramu
(prototyp v session `codename-54`, větev `claude/atlas-5-4-mark-8d944f`).

Obsah verze:

1. **Editor diagramů** (§ 1) — hlavní téma (rozhodnutí vlastníka 2026-12-04).
2. **Vedení čar** (§ 2) — lepší trasy spojnic na tabulích a v diagramech Mermaid (přidáno 2026-12-04).
3. **Zdroj stránky a Markdown** (§ 4) — spolehlivější zápis a čtení, komponenty upravitelné ve zdroji (přidáno 2026-12-08).
4. **Jedna synchronizace** (§ 5) — souběžné psaní se slučuje po znacích i v blocích a poznámkách na tabuli, kontakt ve stránce
   živě (přidáno 2026-12-09).

## 1. Editor diagramů

### Dnešní stav (blok Diagram, Mermaid)

- Zdroj je holá textarea, náhled pod ní; při chybě zůstane poslední platný náhled.
- Chyba je surový výstup parseru Mermaid („Parse error on line 5 … Expecting 'AMP', 'COLON', … got 'PS'“): bez místa ve zdroji,
  bez lidského vysvětlení.
- Vložení textu snadno zdvojí zdroj (na snímku vlastníka se za `class D,F,M` přilepilo `Diagram (Mermaid):` a celý zdroj znovu).

### Cíl

Psát kód zůstává hlavní cestou a nic se v něm neomezuje. Kolem něj:

- zvýraznění syntaxe, chyba přímo na řádku s českým vysvětlením a návrhem opravy,
- doplňování (typy diagramů, id uzlů, šipky), náhled vedle zdroje, klik v náhledu skočí na řádek,
- ochrana proti zdvojení při vložení,
- lehká přímá manipulace („tahátka“): co jde zapsat zpět do zdroje (popisky, nové hrany a uzly, pořadí). Rozsah určí analýza.

### Mermaid a tabule: odděleně (rozhodnutí vlastníka 2026-12-04)

**Všechny typy diagramů Mermaid zůstávají** (sekvenční, třídy, stavy, ER, Gantt, mindmap, timeline, git, pie, …) a nic z nich
se neomezuje. Zvýraznění, chyby na řádku, doplňování a živý náhled platí pro všechny typy; jen tahátka (krok 6) jsou pro
vývojový diagram.

Podklad: [diagrams-5.4-analysis.md](diagrams-5.4-analysis.md). Mermaid (text v dokumentu, deset typů, automatické rozvržení)
a tabule (polohy, živé objekty) zůstávají dva systémy; převod diagramu na tabuli se nedělá (ani Později). Na tabuli je
diagram plnohodnotný uzel (`block`): vedou k němu spojnice, patří do skupin a rámů, a editor se tomu přizpůsobí (§ 4.7
analýzy). Bez migrace dat a beze změny serveru.

### Rozsah 5.4 (analýza § 5, ≈ 15–18 dní)

1. Ochrana vložení a detekce dvou diagramů (§ 4.3).
2. Chyby na řádku česky s návrhem opravy (§ 4.2).
3. Monaco ze sdíleného `./source`, zvýraznění, sdílená historie, vzdálené změny bez skoku kurzoru; textarea na telefonu (§ 4.1, § 4.4).
4. Doplňování (§ 4.4).
5. Inline SVG pro čtení i editaci (shadow root, sanitizace, tisk, měření tabule), náhled vedle zdroje, klik → řádek (§ 4.5).
6. Tahátka pro vývojový diagram: přejmenovat, spojit, „+“, směr (§ 4.6).
7. Diagram jako uzel tabule: stabilní rámeček, ukazatel v klidu patří tabuli, panel zdroje jako overlay mimo zoom plátna (§ 4.7).
8. Popisek diagramu v Markdownu (vlastník 2026-12-04: do 5.4): dnes se diagram s popiskem zapíše jako text
   „popisek / Diagram (Mermaid): / zdroj“ a zpátky se z něj diagram nestane, takže ho úprava přes MCP rozbije. Popisek
   jako volba na řádku ```` ```mermaid ```` v dialektu editoru i serveru (`EditorMarkdownWriter.cs`, `MarkdownToRich.cs:732`),
   starý textový tvar se při čtení dál rozpozná; bez migrace.
9. Testy, galerie, rozhodnutí editoru a `content-modules.md`.

Rozhodnuto 2026-12-04: **Monaco**, které už máme (sdílený chunk se Zdrojem stránky a OpenAPI), žádný druhý editor kódu.
Vlastník chce, aby editor působil **rozumně hezky živě**: náhled se mění za psaní plynule (prolnutí, bez bliknutí a skoku
výšky), chyba se objeví a zmizí s animací u řádku, nic neskáče; jen tokeny z `motion.css` a omezený pohyb podle AGENTS.md.

Rozhodnuto 2026-12-04: tahátka jen pro vývojový diagram (přejmenovat, spojit, „+“, směr). Diagram se kreslí jako inline SVG
v editaci i pro čtenáře (označitelný text, Ctrl+F, čtečky, ostré písmo). Na tabuli se diagram chová **stejně jako graf**
(`chart`, oba jsou `block` s rozložením „fill“): v klidu je to obrázek, který se chytá a táhne celý, bez reakce na najetí;
klik → řádek a tahátka jen v editaci bloku.

## 2. Vedení čar

### Tabule dnes

Spojnice „lomená“ (výchozí) už obchází karty: A* po mřížce obrysů karet s penalizací za ohyb, zaoblené rohy
(`src/Atlas.Web/src/boards/boardRoute.ts`, `routeElbow`). „Oblá“ a „rovná“ jsou Vue Flow `getBezierPath`/`getStraightPath` a
karty neobchází. Každá spojnice se hledá sama, bez ohledu na ostatní: rozestup mají jen souběžné spojnice mezi týmiž dvěma
prvky (`parallelOffsets`); jiné čáry se mohou překrývat ve stejném koridoru a křížit se víc, než je nutné. Popisek je vždy
v polovině čáry, bez ohledu na kolize. Obcházet se počítá nejvýš 60 karet v okolí (`cardsNear`).

### Prototyp už existuje (2026-12-03, větev `claude/great-darwin-54fa2e`, do develop nesloučený)

Galerie „Prototyp: Vedení spojnic“ (`src/Atlas.Web/src/components/dev/ConnectorRoutingExample.vue`), tabule sama zatím beze
změny:

- `routeElbow` s volbou `avoid` (už položené trasy): cena za souběh (`overlap`) a za křížení (`cross`), pruhy `lane`
  vedle cizích úseků — přesně **překrývání a křížení**, které vlastníka trápí nejvíc.
- `sideOffsets`: konce na stejné straně karty se rozprostřou v pořadí, kam vedou, aby se hned na výstupu nekřížily.
- `boardRouteManual.ts`: ruční úprava lomené čáry jako v PowerPointu/Visiu (úseky se posouvají kolmo, dvojklik dělí,
  srovnané úseky se slijí, konce se při posunu karty napojí pravoúhle).
- Body napojení (strana a čtvrtiny, rohy), rozvětvení se společným kmenem (`follow`) a popisek posuvný po čáře.

### Rozsah 5.4 (vlastník 2026-12-04: nejvíc trápí **překrývání a křížení**)

1. Prototyp zapojit do tabule: `avoid` a `sideOffsets` pro všechny lomené spojnice, pořadí trasování stabilní
   (aby čáry při tažení nepřeskakovaly mezi pruhy), přepočet jen spojnic dotčených změnou; 450 prvků plynule.
2. **Přeskok** (malý oblouček) tam, kde se dvě čáry přesto kříží — v prototypu není.
3. Ruční úprava úseků, body napojení, rozvětvení a posuvný popisek: data (`PropsJson` spojnice: vnitřní body, bod
   napojení, poloha popisku; nepovinná, bez nich dnešní chování → bez migrace), uložení v dávce, MCP `atlas_edit_board`.
   Potvrzeno vlastníkem 2026-12-04: celý prototyp jde do 5.4.

Později: obcházení karet i pro oblou čáru, popisek mimo karty a jiné popisky.

### Mermaid

Atlas dnes pevně nastavuje `layout: 'dagre'` a `curve: 'basis'` (`src/Atlas.Markdown/src/plugins/diagrams/runtime.ts`), aby
uložené diagramy vypadaly stejně; direktivy `%%{…}%%` a front matter jsou kvůli bezpečnosti zakázané. Mermaid 12.3 už má
v balíku rozvržení **ELK** (líný chunk `elk-*.mjs`, žádná nová závislost), které vede čáry přehledněji a s menším
počtem křížení. Rozhodnuto (vlastník 2026-12-04, ELK ano): volba diagramu „Rozvržení: Klasické / Přehledné (ELK)“ a „Čáry: oblé / pravoúhlé / rovné“
v panelu editoru, uložená jako nepovinná pole v `data` (bez pole = dnešní vzhled, takže žádná migrace; validátor serveru
a manifest schématu je přijmou). Platí jen pro typy, které rozvržení podporují (vývojový diagram, stavy, …, ověřit);
ostatní typy se nemění.

## 3. Stav implementace (2026-12-04)

Postaveno vše z § 1 (kroky 1–9) a § 2 (body 1–3 pro tabule, ELK a čáry pro Mermaid). Kontroly: jednotkové testy editoru
(diagram, Markdown dialekt, zdroj), serverové testy dialektu a validátoru, korpus verdiktů schématu (nový diagram s `layout` a
`curve`), testy tabulí (202), vue-tsc, kontrakty editoru a rozpočty balíku (beze změny, všechny prošly); tři nezávislé recenze
subagenty (správnost a bezpečnost, UX a pohyb, návrh) a jejich nálezy opravené; ověření headless Chromiem (1440, 1920, 390 px,
omezený pohyb, tabule).
Třetí kolo (2026-12-05): nezávislé recenze návrhu, inženýrství a bezpečnosti nad celou větví, nálezy opravené; celá sada
(`tests/full.ps1` s e2e v Podmanu, 6/6 dávek), kontrakty editoru a rozpočty balíku na sestaveném dist.
Další kola (2026-12-05/06): tři kola po pěti pohledech (uživatel v prohlížeči, přístupnost, data a spolupráce, výkon,
bezpečnost), vždy noví recenzenti nad opraveným kódem; potvrzené nálezy opravené s testy.

Odchylky od analýzy a plánu:

- **Sanitizace kresby** vlastním allowlistem v `drawing.ts`, ne DOMPurify (není přímou závislostí editoru): povolený je i
  `foreignObject` s malou podmnožinou HTML, protože ho Mermaid u některých typů (journey) používá i bez HTML popisků; `<a>` zůstává
  (uzel s odkazem by jinak zmizel), jeho `href` jen jako `#…`. Styly bez escapů, `@import`, `url()` mimo kresbu a `image-set()`.
  Mermaid sám vykresluje do skrytého prvku v dokumentu ještě před sanitizací, takže CSS autora (např. `classDef … fill:url(https://…)`)
  může při renderu jednou stáhnout obrázek jako dosud; izolovat i fázi renderu je samostatné rozhodnutí.
- **Kresba se parsuje jako HTML**, ne XML: Mermaid serializuje SVG jako HTML (`&nbsp;`, `xlink:href` bez deklarace).
- **Dva slepené diagramy** se hlásí jen když Mermaid zdroj odmítne: uzel smí být pojmenovaný `timeline` nebo `pie`.
- **Popisek se zpětným apostrofem** se píše na plot z vlnovek (```` ~~~mermaid caption="a `b`" ````); textový tvar zbývá jen pro
  popisek s koncem řádku. **Starý textový tvar** („popisek / Diagram (Mermaid): / zdroj“) se čte jako diagram jen na nejvyšší úrovni
  (ne v citaci či seznamu) a jeho zdroj končí tam, kde by skončil odstavec — stejně v editoru i na serveru. Odstavec, který tak
  začíná, ale je to próza, se stane diagramem se zdrojem z té prózy (text se neztratí, Mermaid ohlásí chybu).
- **Široký editor místo panelu pod diagramem** (vlastník 2026-12-04 po prvním náhledu: panel pod diagramem nezapadal do Atlasu,
  plýtval místem a zdroj ani náhled neměly dost prostoru). Úprava je modální dialog přes šířku okna jako zdroj OpenAPI: zdroj vlevo,
  náhled vpravo přes celou výšku, vzhled jako ikonové volby v hlavičce, popisek a chyba v patičce; na telefonu celá obrazovka
  s náhledem nad zdrojem. Totéž na tabuli (dialog je mimo zoom plátna), takže ukotvený panel tabule odpadl. Rozhodnutí editoru č. 7
  se tím mění (živý zápis zůstává, panel pod diagramem ne).
- **Textarea** zůstává na dotyku (`pointer: coarse`) a do načtení Monaca, ne podle šířky panelu.
- **Čáry** (`curve`) platí pro vývojový diagram; rozvržení ELK pro vývojový, stavový, třídní, ER a diagram požadavků.
- **Výkon tabule s ~20 diagramy** (inline SVG proti `img`) změřen nebyl; § 2 změřil trasování 450 prvků (otevření ≈ 50 ms, snímek
  tažení ≈ 1,5 ms, puštění ≈ 14 ms) v Node, ne v prohlížeči.
- **Vedení čar:** přeskoky a rozprostření konců jen u lomených spojnic; oblá a rovná dál jen `parallelOffsets`; nově nakreslená
  spojnice končí uprostřed strany (bod napojení se volí při přetažení konce); výběr bodu napojení z klávesnice není (zůstává L / Shift+L).
  Galerijní prototyp „Vedení spojnic“ po zapojení do tabule odpadl (byla to kopie gest mimo skutečnou komponentu a ukazoval
  i gesta, která tabule nemá); spojnice ukazuje galerie „Tabule“.
- **Plugin diagramů má verzi schématu 3** (bez přesunu dat): karta se starým buildem by při psaní zahodila `layout` a `curve`,
  proto dostane SCHEMA_MISMATCH a načte se znovu. Tabule takovou pojistku nemají (bloky tabule se během nasazení mohou
  starou kartou o volby připravit).
- **ELK nejvýš 200 čar:** větší diagram se kreslí klasicky a editor to řekne; volba zůstává uložená.
- **Co by Mermaid stáhl během kreslení** (obrázek tvaru `@{ img }`, `url()`, `image-set()` i zapsané escapy) se ze zdroje pro
  vykreslení odstraní; dokument drží zdroj, jak byl napsán. Úplná izolace fáze vykreslení (iframe s CSP) zůstává samostatným
  rozhodnutím.
- **Trasování tabule po snímcích:** ustálený průchod má rozpočet 8 ms; hustá tabule se dotrasuje v dalších snímcích (stejné čáry
  jako jeden průchod). Na řídké tabuli se nic nemění.
- **Souběžné psaní dvou lidí v jednom diagramu se slučuje po znacích (vlastník 2026-12-09).** Zdroj diagramu je text uzlu
  (`content: 'text*'`, v Yjs `Y.XmlText`), ne pole atributu `data`; plugin `diagrams` má verzi 4. Popisek a vzhled zůstávají v `data`
  (mezi sebou poslední zápis), se zdrojem se neperou. Úprava zdroje se zapisuje jako několik nejmenších změn textu, každá vlastní
  transakcí, takže gesto přes dva řádky nesmaže, co kolega mezitím napsal mezi ně. Bezpečnostní pravidlo zdroje (bez HTML, `%%{`,
  front matter, nejvýš 20 000 znaků) kontroluje validátor dat s textem uzlu (`textField` v manifestu): editor při otevření, server
  při uložení i u každé živé změny. Starý tvar čte kód dál; převádí ho oprava při čtení (`repairLegacyDocument`,
  `LegacyDocumentRepair`), úloha `pages.diagram-source` (pracovní a publikované verze) a server při otevření živého dokumentu
  s neuloženými úpravami (`LiveContentUpgrade`); editor do živého dokumentu starý zdroj jako text nevkládá, aby se nezdvojil.
  Tabule Yjs nemá: diagram na ní má stejný tvar, ale mezi dvěma lidmi dál vyhrává poslední zápis položky.
- **API ve stránce (vlastník 2026-12-07):** tabulky v popisech Scalaru mačkaly sloupce (pevné rozvržení tabulky a `word-break`
  ze stylů Scalaru); rám dostává `customCss` jen pro tabulky v jeho Markdownu (`scalarView.ts`), vlastní rozvržení Scalaru zůstává.
- **Velký diagram se posouvá ve svém bloku (vlastník 2026-12-11).** Kresba je v bloku vysoká nejvýš 640 px a nezmenší se pod polovinu
  přirozené šířky, aby zůstala čitelná; co se nevejde, posouvá se vodorovně i svisle uvnitř bloku (`drawing.css`). Stránka sama
  vodorovný posuvník nikdy nedostane.

## 4. Zdroj stránky a Markdown

Podklad: [markdown/analysis-source-5.4.md](markdown/analysis-source-5.4.md) (podnět: zamčený blok kódu na stránce „Záloha
databází“, opraveno v `f1c1e36ea`). Rozhodnuto (vlastník 2026-12-08): **P1–P6 do 5.4**, P7 (jemnější ochrana v seznamech
a tabulkách) a P8 (OpenAPI a skrytý obsah v dialektu) do 5.5; 2026-12-13 i P7 a P8 do 5.4 (§ 6).

Princip: zdroj je obyčejný Markdown a každá komponenta má čitelný tvar, který jde upravit jako text; chráněný blok jen tam,
kde to jinak nejde. Test shody generovaný z manifestu schématu to vynucuje i pro nové komponenty. Bez migrace dat: mění se
jen zápis a čtení Markdownu (zdroj, MCP, export, vyhledávání).

1. **P1 Writer bez pastí:** escapování `==`, `$`, `&entita;`; mezery mimo formátování; editor i server.
2. **P2 Diagnostiky zdroje:** blok kódu do konce stránky, řádek ```` ```jazyk ```` uvnitř kódu.
3. **P3 Smlouva a test shody:** tvar Markdownu každého uzlu a značky v manifestu, korpus generovaný editorem, serverový test.
4. **P4 Řádkové komponenty ve zdroji:** odstavec s řádkovou komponentou zůstane upravitelný.
5. **P5 Lehká editace komponent:** graf propojený s tabulkou, obsah dokumentu, YouTrack, emoji, příloha.
6. **P6 Uložení ze zdroje:** závod s živými úpravami, pravdivá hláška v logu, záznam odmítnutí 409.

Otevřené otázky analýzy § 7 (2–4) mají do rozhodnutí vlastníka bezpečné výchozí odpovědi zapsané v analýze („Rozhodnutí“):
spec dialektu se nevrací celý, závazný je test; lehká editace = klíče komponenty; P6 podle domněnky bez znění hlášky.

Stav (2026-12-08), vše s testem napřed a recenzí subagentem po balíku:

- **P1** hotovo: escapování entit, `==`, `$`, `:secret{`; mezera u tučného textu a kurzívy. Z 3 682 případů chráněno 8 místo 316.
- **P2** hotovo: neuzavřený blok kódu a ```` ```jazyk ```` uvnitř kódu jsou chyby při Použít (markdown-it rozhoduje, co je blok).
- **P3** hotovo: `markdownForms.ts`, `conformance.test.ts` (každý uzel × 8 kontextů × 62 záludných textů, skutečná úprava a kopie
  bloku čtená z Markdownu, seznam čekajících jen ubývá), korpus pro server, shoda zápisu a cesta MCP (`MarkdownConformanceTests`).
  Opraveno, co test našel: odkaz na stránku v nadpisu, `:secret{` v buňce (zdroj se neotevřel), vzorec s řádkem `~~~`.
- **P4** hotovo: řádkové komponenty psané jako odkaz nebo znak (odkaz na stránku, YouTrack, emoji) se vracejí podle identity.
- **P5** hotovo kromě přílohy: obsah dokumentu jako ```` ```a-toc ```` (editor, server i čtení přes MCP), graf propojený s tabulkou
  (id buněk se vracejí podle pozice, graf zůstane propojený); zdroj čte napsané komponenty přísně. Příloha (```` ```a-attachment ````,
  analýza: „podle času“) zůstává tokenem.
- **P6** hotovo: opakované uložení na verzi s vlastními uloženými živými úpravami, 409 v logu, pravdivá hláška kontrolního uložení.

Čeká (seznamy v testech): server pro MCP ukazuje neprůhledně `==` v adrese, mezeru u tučného textu, tučné `___` a text
`:secret(` (starší rozdíly serverového čtení, nic se neztrácí); vnořený číslovaný seznam od 3 a zarovnání odstavce — vše hotovo 2026-12-13 (§ 6), seznamy čekajících jsou prázdné.

## 5. Jedna synchronizace

Podklad: [collaboration-unification-analysis.md](collaboration-unification-analysis.md). Rozhodnuto (vlastník 2026-12-09):
**F0–F4 do 5.4**, bez mezivarianty (třícestné sloučení `props.block`); F5 (kontrakt záznamů, graf na uzlech, journal V2,
trvalá fronta dávek) později. Odhad ≈ 16–22 dní.

Pravidlo: text, který se píše editorem, je v dokumentu Yjs; co člověk vybírá nebo posouvá, je záznam (dávky tabule, změny
objektů). Žádný třetí způsob slučování; třícestné sloučení textu poznámky a nahrazování celého bloku zmizí.

1. **F0 Zdroj diagramu jako text uzlu** — hotovo, sloučeno do 5.4 2026-12-09 (§ 3).
2. **F1 Druhy dokumentů** — hotovo 2026-12-10: druh je první část id dokumentu; úložiště, strážce odkazů na hesla a autorizace
   se registrují pod jeho jménem (klíčované služby) a hub je vybírá podle id (`CollaborationDocumentKind`), dokument neznámého
   druhu odmítne jako dřív neznámé id; stránkový kód pod `PageDocumentKind` beze změny chování a schématu (testy spolupráce
   stránek beze změny); limit velikosti podle dokumentu v `Atlas.Markdown.Sync` (`DocumentByteLimit`, strop `MaxDocumentBytes`).
   Co F1 nechalo na F2, F2 doplnilo: plot generací pro druh `board-item` (`BoardItemDocuments.SettleAsync` po uložení obnoví přístup
   účastníkům ukončené generace, jako `CollaborationGenerationFence` u stránky), barvy podle druhu (`ColorScope`) a limit i u stavu, který
   dodá hostitel (`LiveDocumentWriter`: naplnění, připsání i převzetí).
3. **F2 Dokument bloku na tabuli** — hotovo 2026-12-10: `board-item:{ItemId}:{Generation}` jako druh vedle stránky (`Features/Boards/LiveBlocks`),
   tabulky `BoardItemCollaboration` a `BoardItemCollaborationUpdate` přes mapované entity (cizí klíč na položku, smaže se s ní; zálohy je
   vynechávají, obnovený blok začne z `props.block`). `POST /boards/{id}/items/{itemId}/collaboration` otevře dokument pisateli tabule a server
   ho naplní z bloku se schématem editoru bloku (bez hesel); zámek řádku položky, ne tabule. Propsání do `props.block` jako dávka posledního
   pisatele 3 s po první neuložené úpravě a při odchodu posledního, pod zámkem dokumentu, první blok jako ho čte web. Jiná dávka, která blok
   přepíše nebo smaže, dokument ukončí; dávka z webu, osobního API nebo MCP do bloku, který někdo upravuje, je živý zápis (nejdřív zámek
   dokumentu, uložení rozepsaného, dávka, pak jedna aktualizace Yjs). Knihovna hlídá limit i u stavu od hostitele. Web: `useLiveDocument`,
   `createUnsentEdits` sdílený se stránkou, `BoardBlock` s kurzory, konec úpravy jedna dávka (krok historie), Zpět tabule vrací krok v bloku;
   vkládání a bez relace beze změny. Ověřeno ve dvou oknech (sloučení, kurzory, propsání, živý zápis zvenku).
   Barvy a limit velikosti podle druhu. Prohlížečový test dvou oken: `collaboration-board-document.spec.ts` (s F3).
4. **F3 Text poznámky a tvaru na tabuli** — hotovo 2026-12-12: text poznámky, textu a tvaru je živý dokument druhu `board-item` jako blok.
   Naplní ho první pisatel z Markdownu položky čtečkou editoru (hub, `SeedMarkdown`), server propisuje projekci Markdownu do `Text` jako
   dávku posledního pisatele (čištění jako `cleanBoardText`, nejvýš 4000 znaků). Web: `BoardTextEditor` s vazbou `live` (sdílené
   `useLiveDocument`), záskok jen pro čtení, dokud sdílený editor nedrží dokument (klávesy mezitím čekají v tabuli, `typedAhead`), konec
   úpravy jeden krok historie bez dávky (`recordText`), Zpět ještě před propsáním zapíše původní text. Třícestné sloučení (`mergeBoardText`)
   zůstává jen pro pole kontaktu, osobní poznámky a jako záloha, když se relace nepřipojí. Ověřeno ve dvou oknech se dvěma uživateli
   (sloučení, kurzory, propsání, Zpět) a prohlížečovým testem dvou oken pro poznámku i blok (`collaboration-board-document.spec.ts`,
   doplňuje chybějící test F2). Propsání píše za posledního pisatele (jako u bloku); dávka, která bloku nastaví `text`, jeho dokument ukončí.
   Doplněno týž den (vlastník „Ještě do 5.4“, dva paralelní forky a integrace):
   - **Popisky živě:** název rámu a skupiny a popisek spojnice jsou živý řádkový text stejného druhu; server je propisuje jako jeden řádek
     bez blokových značek (popisek a skupina nejvýš 200 znaků, rám jako text 4000; `BoardItemText.FromProjection` podle druhu), Enter úpravu
     ukončí, Esc nad vlastním vyprázdněním vrátí text i ve sdíleném dokumentu (ne přes kolegovo). Třícestné sloučení zůstává jen pro pole
     kontaktu, osobní poznámky a jako záloha, když se relace nepřipojí.
   - **Zápis zvenku živě:** text zapsaný zvenku (Zpět tabule, editor bez relace, osobní API, MCP) do textu, který někdo upravuje, dorazí do
     jeho dokumentu jako aktualizace Yjs (`BoardItemTextDocument`: parser Markdownu pro MCP); jen text, který server přečte jinak, než je
     napsaný (odkaz na tabuli nebo prostor, obrázek, varování čtečky), dokument ukončí jako dřív a pisatelé ho přečtou znovu editorem.
   - **Poznámka nad limitem:** psaní delší, než položka unese, zápis textu zvenku už neblokuje navždy: když v dokumentu nikdo není, zápis
     projde a dokument převezme zapsaný text; s někým v dokumentu (může text právě zkracovat) skončí 409 jako dřív.
   - **Konec úpravy čeká na server:** provider posílá úpravy po jedné a co ještě drží, s editorem zahodí, proto ukončená úprava textu i bloku
     drží relaci (sdílený editor jen pro čtení), dokud server psaní nepotvrdí (nejvýš 10 s); návrat do úpravy mezitím pokračuje v ní.
   - Mezi uložením dávky a připsáním aktualizace (pád procesu) se zápis zvenku mohl vrátit dalším úhozem; od 2026-12-13 se ukládají v jedné transakci (§ 6).
5. **F4 Kontakt ve stránce živě** — hotovo 2026-12-12: relace zobrazení `page:{id}` zná kontakty stránky (`PageObjectView`) z revize,
   kterou účastník čte: čtenáři z publikované (u živé stránky z pracovní), kontakty jen z pracovní revize dostane jen ten, kdo stránku smí
   upravovat (`IObjectView.MembershipAsync`, členové jen pro pisatele v `ViewSessions`; čtenář se o konceptu nedozví ani id), takže
   „Použito na“ i relace drží koncepty stejně. Změna kontaktu kdekoli (`ObjectChanged`) se ve stránce ukáže hned; plugin kontaktů má volbu
   `watch`, web sleduje kontakt přes relaci stránky a odpověď `POST /contacts/live` drží, dokud ho sleduje (pojistka 5 min pro odmítnutou
   relaci), místo 30 s (jinde, např. v bloku tabule, zůstává 30 s); relace sleduje nejvýš 200 kontaktů stránky jako její balík. Zkratky (odstraněné 2026-12-13, § 6):
   změna režimu publikace členy obnoví až s dalším uložením; kdo právo úprav získá, uvidí kontakty konceptu po novém připojení, kdo ho
   ztratí, přestane s dalším uložením; změna mezi načtením stránky a připojením k relaci se ukáže až s další změnou.

Každá fáze s testem napřed, recenzemi subagentů a bezpečnostním auditem; F1 nesmí změnit jediný test spolupráce stránek.
Otázky vlastníkovi (analýza § 6), rozhodnuto 2026-12-13: data grafu na uzly ano (hotovo, § 6), místní journal V2 (offline úpravy) ne.

## 6. Dluhy dorovnané v 5.4 (vlastník 2026-12-13)

Vlastník: „nenechávej nějaké dluhy do 5.5, udělej to všechno v 5.4“. Šest paralelních session (každá s testem napřed a nezávislou
recenzí), sloučeno do 5.4 2026-12-13. Data grafu na uzlech ano, **offline úpravy (místní journal V2) se nedělají** (vlastník
2026-12-13).

- **Mermaid mimo hlavní vlákno a izolace kreslení:** kreslí v sandboxovaném rámci bez `allow-same-origin` (`frame.ts`,
  `diagramFrame.html` s vlastní CSP, bajty balíku Mermaidu předá stránka ze své HTTP cache, rámec je spustí z `blob:`; CSP stránky beze
  změny). Chrome a Edge rámec spouštějí v jiném procesu: 400 uzlů nejdelší úloha 1,2–2,1 s → ~0,1 s; Firefox a WebKit ho drží
  v procesu stránky (izolace ano, plynulost jako dřív — vlastnost prohlížečů). Opakované otevření stáhne 0 B. Kde rámec nejde, kreslí
  stránka sama. Při tom nalezeno: aplikace psala rodinu `DM Sans`, registrovaná je `DM Sans Variable` — celá aplikace se kreslila
  systémovým písmem; jeden token `--atlas-font-sans` s hlídacím testem.
- **Editor diagramů:** přiblížení a „Přizpůsobit oknu“ v náhledu dialogu; tahátka i pro ER a myšlenkovou mapu; delší šipka `--->`
  si drží délku, zpráva puštěná nad blok `loop` leží před ním, „Ponechat první“ zahodí i popisek kopie; zápis přes MCP vrací varování
  `MermaidSourceCheck` (typ, dva diagramy, závorka bez uvozovek, uzel `end`) s řádkem a opravou, diagram se uloží.
- **Zdroj stránky P7 a P8:** chrání se jen položka seznamu nebo buňka (značka `⟦md-protected …⟧`); ```` ```a-openapi ```` a
  `> [!a-concealed]` v dialektu (editor, server, MCP, `atlas_get_syntax`); zarovnání odstavce a nadpisu a atributy tabulky nese
  identita bloku; vnořený číslovaný seznam od 3; server čte `==` v adrese, mezeru u tučného, `___` a `:secret(` jako editor (holé
  odkazy podle vzorů linkify editoru, `BareLinks.cs`); `a-toc` zapisovatelný přes MCP. Tělo vyhledávání se počítá v C#
  (`SearchText.Body`, specifikace OpenAPI jednou), migrace `2026121310` zařadí přestavbu, obnova zálohy zařadí
  `search.documents-rebuild` (fulltext je do jejího konce prázdný). Skrytý obsah se modelům AI dál neukazuje.
- **Synchronizace:** dávka, která píše do drženého živého dokumentu, uloží řádek aktualizace Yjs ve stejné transakci (pád mezi uložením
  a připsáním už nic nevrátí); propsání píše za nejnovějšího autora, který tabuli smí psát; F4: změna práv i režimu publikace obnoví
  členy relace hned a změna mezi načtením a připojením dorazí (verze kontaktu v balíku stránky); nepotvrzené dávky tabule přežijí obnovení
  stránky (localStorage podle účtu a tabule, vlastnictví přes Web Locks, odhlášení je smaže); ochrana schématu bloků tabule (409
  `schema_mismatch`); kontrakt záznamů v `architecture.md` § 4.4.3.
- **Data grafu na uzlech:** plugin grafů verze 2, mřížka jako uzly `chartRow > chartCell` (hodnota v atributu buňky): souběžné úpravy
  různých buněk se sloučí, stejná buňka = poslední celá hodnota; migrace `2026121320` a úloha `pages.chart-grid` převedou revize i bloky
  tabule; obnova zálohy znovu zařadí převod grafů i diagramů.
- **Tabule:** oblá čára obchází karty, oblá a rovná mají rozprostřené konce a přeskoky; popisky mimo karty a jiné popisky; bod
  napojení z klávesnice (Shift+šipky) i pro nově kreslenou spojnici; paleta grafů z jádra editoru; tabule s 20 diagramy: stav gest jako
  data atributy, editory bloků se připojují po jednom za snímek (nejdřív ve výřezu, „jeden editor“ zůstává), editor jen pro čtení
  nečte výběr stránky (nejdelší úloha 446 → 83 ms při 1× CPU).
- **UI platforma:** pravidla `:has()` nahrazená třídami a atributy vlastníků stavu (velká stránka 41,75 → 0,60 ms stylů na změnu DOM,
  hlídací test); `html { scrollbar-gutter: stable }`, dialog se už neposouvá a jeho clona barví i vyhrazený pruh (barva se mění bez
  prolnutí — prolnutí kořene stálo 100–130 ms na snímek, zdůvodněno v kódu); ovladače tabulky nikdy nepřekryjí buňku; opravené
  zastaralé gallery a e2e specy (`responsive-*`, `ui-consistency`, `editor-surfaces`, `usability`) a co odhalily (zakázané prvky 0,5,
  písmo nabídek editoru, kurzor mimo stránku).

**Kontrola konzistence UI a UX (2026-12-13/16).** Čtyři nezávislé audity (shell, editor, tabule, statický kontrakt) bez blokujících nálezů;
přes 40 nálezů opraveno v sedmi session a sloučeno: otevření stránky nezapíše verzi, názvy stránek, tabulí, diagramů a grafů jako inline
Markdown (jedno pole), stylový kontrakt editoru v CI, písma DM Sans v lištách, jeden fokus, odchody nabídek a dialogů, Alt+F10 do lišty
bloku, šířky (Domů, dlaždice, telefon), tabule (popisek, název rámu, „píše“, dock, tah husté tabule pod 50 ms). Vědomě ponecháno:
sbalení postranního panelu animuje okraj (~1 ms rozvržení na snímek, zdůvodněno v kódu); text poznámky vidí divák až po propsání
(jako u bloků), s ukazatelem „píše“; Firefox a Safari kreslí Mermaid v procesu stránky.

Historie původního odkladu (vlastník 2026-12-11), dnes hotovo:

- **Kreslení diagramů mimo hlavní vlákno.** Po pauze v psaní kreslí Mermaid jednou na hlavním vlákně a u největších diagramů tím stránku
  zastaví na 1–3 s (vývojový diagram se 400 uzly ~2 s, diagram tříd se 100 třídami ~1,6 s, ER 60 ~1,2 s; tah ani psaní ne). Pro 5.4
  přijato. Odstraní to jen kreslení ve workeru nebo v izolovaném dokumentu, a to naráží na CSP `script-src 'self'` (worker z vlastního
  původu), na build editoru (vstup a chunk Mermaidu pro worker) a na písmo DM Sans, které izolovaný dokument nemá (měření textu musí sedět
  se stránkou). Měření a příčiny: sdílené poznámky `diagram-gesture-performance.md`.
- **CSS `:has()` v Atlas.Web.** Asi 60 pravidel `:has()` dohromady zdraží každou změnu DOM v aplikaci zhruba na 0,2 ms (bez nich 0,005 ms);
  žádné samo, nejpodezřelejší jsou `:root:has(…)`.
- **Náhled v dialogu diagramu:** „přizpůsobit oknu“ a přiblížení. Velká kresba je teď na 80 % přirozené velikosti a posouvá se.
- **Dialog se posune o 3–4 px**, když se objeví či zmizí posuvník stránky (modální dialog se středí ve viewportu bez posuvníku); chce
  rozhodnutí o `scrollbar-gutter` celé aplikace.

## Později (hotovo v 5.4, § 6)

- Kontrola syntaxe Mermaid při zápisu přes MCP.
- Tahátka pro další typy diagramů.
