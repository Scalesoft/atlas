# Atlas 5.4 — roadmapa (rozpracováno)

Stav: **otevřeno 2026-12-04**, obsah se teprve skládá. Nic se zatím nestaví.

Kódové jméno: **Woven Wolfberry** (kustovnice, goji). Značka: `wolfberry` — větvička s bobulemi a motivem diagramu
(prototyp v session `codename-54`, větev `claude/atlas-5-4-mark-8d944f`).

Obsah verze:

1. **Editor diagramů** (§ 1) — hlavní téma (rozhodnutí vlastníka 2026-12-04).
2. **Vedení čar** (§ 2) — lepší trasy spojnic na tabulích a v diagramech Mermaid (přidáno 2026-12-04).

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

## Později

- Souběžné psaní do jednoho zdroje po znacích (`Y.Text`).
- Kontrola syntaxe Mermaid při zápisu přes MCP.
- Tahátka pro další typy diagramů.
