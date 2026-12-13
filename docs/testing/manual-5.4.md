# Atlas 5.4 Woven Wolfberry — ruční proklikání před vydáním

Checklist vlastníka pro proklikání 5.4 před skutečným vydáním. Automatické testy (CI, `tests/full.ps1`, `tests/upgrade/upgrade-podman.ps1`)
běží zvlášť; tady je, co má vidět člověk. Každý krok je **co udělat → co čekat**. Co nesedí, zapište pod krok (snímek, šířka, prohlížeč).

Podklady: popis verze [`release-notes/5.4.0.md`](../../src/Atlas.Web/release-notes/5.4.0.md), [CHANGELOG](../../CHANGELOG.md) (`## 5.4`),
plán [atlas-5.4-plan.md](../atlas-5.4-plan.md).

## 0. Příprava

- [ ] Místní instance běží ze zdrojů v režimu Development (server `dotnet run`, Vite na 5173) nad kopií dat. → `GET /api/setup/status`
      hlásí právě testovaný build 5.4 (ne 5.3.x a ne starší commit), staré dev servery jsou zastavené.
- [ ] Přihlášení „Přihlásit jako vývojář“ v hlavním okně a **druhým účtem** `tester@example.test` (Writer) v anonymním okně jiného prohlížeče (nebo jiném profilu).
      → Obě okna vidí prostor **„Atlas 5.4 – proklikání“**.
- [ ] Prohlížeč na 100 % lupy, světlý motiv; tmavý a „Omezit animace“ se zkoušejí v § 9.

### Co má obsahovat seed „Atlas 5.4 – proklikání“ (pro impl-54)

Prostor s oběma účty jako pisateli: vývojář a existující účet `tester@example.test` (role Writer, v UI „Upravuje“) pro přihlášení v druhém okně; nic firemního.
Stránky (všechny publikované, živé úpravy zapnuté):

1. **Diagramy – vývojový:** malý vývojový diagram s rozhodnutím (`A[Požadavek] --> B{Schváleno?}`, `B -->|ano| C[Nasazení]`), s popiskem
   `caption="Postup"`; druhý s `layout=elk curve=step`.
2. **Diagramy – sekvenční, stavový, třídy:** po jednom malém diagramu (3 účastníci a 4 zprávy s blokem `alt`; 4 stavy s `[*]`; 4 třídy
   s dědičností a kompozicí).
3. **Diagramy – ostatní typy:** Gantt, koláč (5 výsečí), ER, myšlenková mapa, časová osa, git, journey (každý malý).
4. **Diagramy – velké:** vývojový diagram se 400 uzly, sekvenční 80 účastníků / 500 zpráv, diagram tříd se 100 třídami.
5. **Diagramy – starý tvar:** diagram uložený jako v 5.3 (zdroj v atributu `data`, ne v textu uzlu) a odstavec ve starém textovém tvaru
   „Postup / Diagram (Mermaid): / zdroj“ s prázdným řádkem ve zdroji.
6. **Zdroj stránky:** stránka s blokem kódu, který uvnitř obsahuje ```` ``` ```` (vložený Markdown), s textem `&lt;yyyy&gt;`, `==rovnítka==`
   a `$x$`, odstavcem s úkolem YouTrack a emoji, grafem kreslícím z tabulky na stránce, obsahem dokumentu a nadpisem s odkazem na stránku.
7. **Kontakty:** stránka se dvěma kontakty z adresáře (jeden z nich i na druhé stránce prostoru) a stránka „Kontakt – koncept“, kde je
   třetí kontakt jen v neuložené pracovní verzi (pro kontrolu, že ho čtenář nevidí).
8. **Tabulky:** stránka se širokou tabulkou (8 sloupců) a s dokumentací API (OpenAPI blok s popisem obsahujícím tabulku).
9. **Tabule „Čáry“:** 12 karet ve třech řadách, 15 lomených spojnic, z toho dvě, které se musí křížit, jedna oblá spojnice s popiskem,
   rám s dlouhým názvem (40 znaků) a skupina.
10. **Tabule „Bloky“:** blok s diagramem, blok s grafem, informační box a blok kódu, poznámka, text a tvar s textem.
11. **Tabule „Hustá“:** 450 prvků (karty a spojnice) pro výkon.
12. **Stránka pro MCP:** prázdná stránka „MCP zápis“ a tabule „MCP tabule“ s jedním blokem a jednou poznámkou.

Token MCP seed nepřipravuje: vlastník si ho vydá sám na začátku § 7.

## 1. Co je nového (úvodní obrazovka)

- [ ] Účet, který naposledy viděl 5.3, se přihlásí. → Úvodní obrazovka „Atlas 5.4 Woven Wolfberry“: značka (větvička kustovnice, krokový
      výkres), jedna věta a pět karet; první karta (Diagram v náhledu) je dvojnásobně široká, karty vyplní dvě řady beze zbytku.
- [ ] Sledujte dema. → **Mermaid:** tažení z bodu rozhodnutí přidá uzel „Úprava“, ve zdroji přibude řádek, Jana dopíše `|ne|`, šipka se
      změní na tečkovanou a ve zdroji na `-.->`. **Sekvenční:** zpráva se natáhne a stane se z ní čárkovaná odpověď. **Čáry:** karta se
      táhne, spojnice se plynule přetrasují a v křížení mají přeskok. **Zdroj:** po ```` ``` ```` nabídka, Enter vloží kostru diagramu,
      přepnutí na Dokument ukáže kresbu.
- [ ] Zapněte „Omezit animace“ (nebo systémové omezení pohybu) a otevřete „Co je nového“ znovu. → Dema stojí na svém hotovém obrázku, nic
      se nehýbe.
- [ ] Úvodní obrazovka v angličtině (jazyk účtu English). → Anglické texty karet i dem (Request, Approved?, Deploy…).
- [ ] Na 390 px. → Karty pod sebou, demo Mermaid bez zdrojového sloupce (jen kresba), nic nepřetéká.

## 2. Editor diagramů

Stránka „Diagramy – vývojový“.

- [ ] Dvojklik na diagram (nebo Enter na vybraném bloku, nebo „Otevřít diagram“ v rohu). → Široký dialog přes šířku okna vyroste z .98,
      zdroj vlevo, náhled vpravo, nahoře lišta s názvem, vzhledem a „Hotovo“; bez patičky.
- [ ] Ve zdroji napište nový řádek `  C -->` a mezeru. → Napovídání nabídne uzly ze zdroje i s popisky; po `B` a mezeře nabídne šipky
      (nejčastější první); po `D[` nabídne tvary; Enter za holým id jen ukončí řádek.
- [ ] Napište chybu (`A[text (závorka)]`). → Vlnovka u řádku a česká věta pod zdrojem s návrhem opravy; po opravě věta zmizí, náhled
      se prolne bez bliknutí a skoku výšky.
- [ ] Vložte (Ctrl+V) celý zkopírovaný diagram přes zdroj. → Zdroj se nahradí, nepřilepí podruhé; Ctrl+Z vrátí původní.
- [ ] Klik na uzel v náhledu. → Uzel je vybraný, lišta uzlu (přejmenovat, tvar, spojit, smazat), body na čtyřech stranách; zdroj skočí na řádek.
- [ ] Táhněte z bodu uzlu do volného místa. → Cíle mají čárkovaný obrys, řádek pod náhledem říká, co se spojí; po puštění vznikne nový uzel
      s polem názvu přímo na něm; napište název, Enter. → Ve zdroji nový řádek; Ctrl+Z ho vrátí jedním krokem.
- [ ] Klik na šipku. → Zvýrazní se po celé délce, lišta: popisek, typ, čára (plná, tečkovaná, tlustá), obrátit, přesunout začátek/konec,
      smazat. Přepněte na tečkovanou. → Ve zdroji `-.->`.
- [ ] Táhněte úchyt konce vybrané šipky na jiný uzel. → Šipka vede k němu; původní uzel zůstal ve zdroji i s popiskem.
- [ ] Jen klávesnicí: Tab do kresby, F2 přejmenuje, Delete smaže, Esc zruší výběr, z lišty šipky „Přesunout konec jinam“ (Tab vybírá cíl,
      Enter potvrdí). → Vše jde bez myši, fokus je vždy vidět; po Ctrl+Z a Ctrl+Shift+Z zůstává klávesnice v kresbě.
- [ ] Vzhled: Rozvržení „Přehledné (ELK)“, čáry Pravoúhlé. → Kresba se překreslí; po zavření a znovuotevření volby drží; v Markdownu
      (zdroj stránky) je ```` ```mermaid caption="Postup" layout=elk curve=step ````.
- [ ] Esc v dialogu s otevřeným napovídáním. → Zavře nejdřív napovídání; další Esc zavře dialog (odchod 160 ms), fokus je na tlačítku,
      které ho otevřelo; psaní během zavírání blok nesmaže; Esc na „Otevřít diagram“ vrátí kurzor do textu.
- [ ] Stránka „Diagramy – sekvenční, stavový, třídy“: sekvenční — tažení z bodu pod účastníkem k jinému. → Zpráva vznikne ve výšce puštění
      a otevře se její text; z lišty ji obraťte, přepněte na čárkovanou, posuňte výš přes hranici `alt`.
- [ ] Stavový: klik na stav, „+“ přidá navazující, přechod s popiskem; diagram tříd: změna typu vztahu na kompozici. → Zdroj odpovídá.
- [ ] Stránka „Diagramy – ostatní typy“: dvojklik na úkol Ganttu a výseč koláče. → Text se upraví ve zdroji; výseče mají odlišné barvy.
- [ ] Jako čtenář (druhý účet bez práva psát, nebo publikovaná verze): otevřete diagram. → Dialog jen pro čtení se zdrojem v poli a tlačítkem
      Zavřít, bez voleb vzhledu; text kresby jde označit a najít Ctrl+F.

### Velké diagramy

- [ ] Stránka „Diagramy – velké“. → Vývojový diagram se 400 uzly je na stránce čitelný (zmenšený nejvýš na polovinu), blok nejvýš 640 px
      se posouvá uvnitř; stránka sama nemá vodorovný posuvník.
- [ ] Otevřete velký diagram v dialogu. → Začíná nahoře vlevo, ne prázdnou plochou; po posunu do strany má vybraný uzel svou lištu na očích.
- [ ] Upravte řádek a počkejte. → Po pauze se kreslí (u největších až 1–3 s, přijato do 5.5), psaní ani tah se nezasekávají.
- [ ] **Tisk / PDF:** Ctrl+P stránky s velkým diagramem a s malým diagramem. → Na papíře se kresba vejde celá do šířky stránky (nejvýš
      640 px vysoko), bez posuvníku a useknutí, ostrá (vektor), text jde v PDF označit; zdroj diagramu se netiskne. Velký diagram je
      v tisku malý: posuďte, zda je ještě čitelný. Totéž přes export PDF stránky, pokud je zapnutý.

### Starý tvar a převod

- [ ] Stránka „Diagramy – starý tvar“ před spuštěním úlohy. → Oba diagramy se kreslí a jdou upravit; textový tvar se načte celý
      i s prázdnými řádky.
- [ ] Úlohy → „Převod zdroje diagramů na text“ spustit ručně. → Doběhne; druhé spuštění nic nemění; diagramy vypadají stejně.

## 3. Vedení čar na tabuli

Tabule „Čáry“.

- [ ] Otevřete tabuli. → Lomené spojnice se nepřekrývají, konce na jedné straně karty jsou rozprostřené, kde se dvě čáry kříží, má pozdější
      přeskok (oblouček).
- [ ] Táhněte kartu přes ostatní. → Její spojnice se přetrasují plynule během tažení, ostatní po puštění; nic necuká.
- [ ] Vyberte lomenou spojnici, táhněte úsek, šipkami posuňte úsek, dvojklik úsek rozdělí. → Úsek se posouvá kolmo, srovnané úseky se slijí;
      každé gesto je jeden krok Zpět.
- [ ] Přetáhněte konec spojnice na roh nebo čtvrtinu karty; posuňte popisek po čáře. → Drží po znovuotevření tabule.
- [ ] „Automatické vedení“ v liště spojnice. → Vrátí automatickou trasu.
- [ ] Oblá spojnice: tažení po vybrané čáře přidá bod, šipky ho posunou, dvojklik/Delete odebere. → Křivka vede body hladce, popisek jede
      po křivce.
- [ ] Popisek spojnice: napište delší text. → Široký jako text (nejvýš 240 px), láme se mezi slovy; Esc nad vyprázdněným popiskem text vrátí.
- [ ] Tab z karty. → Další zastávka jsou její spojnice, fokus je obrys 2 px; Delete spojnici smaže; vybraná spojnice drží svou barvu.
- [ ] Rám s dlouhým názvem. → Název na jednom řádku s trojtečkou u okraje rámu, celý v tooltipu, v barvě rámu.
- [ ] Tabule „Hustá“ (450 prvků). → Otevření bez znatelné pauzy, tažení karty plynulé.
- [ ] Tmavý motiv. → Bílá a černá spojnice jsou odlišené.

## 4. Zdroj stránky a Markdown

Stránka „Zdroj stránky“.

- [ ] Přepněte Dokument | Zdroj. → Zdroj je zaoblená karta v barvách wiki, text se ukáže hned na svém místě, editor se do něj prolne;
      Použít a Zahodit nahoře, vlevo stav.
- [ ] Najděte blok kódu s ```` ``` ```` uvnitř, `&lt;yyyy&gt;`, `==rovnítka==`, `$x$`, úkol YouTrack a emoji. → Nic z toho není
      „Chráněný blok“, vše jde upravit jako text a po Použít zůstane, jak bylo.
- [ ] Graf z tabulky: změňte hodnotu v tabulce ve zdroji, Použít. → Graf ukáže novou hodnotu a zůstane propojený.
- [ ] Obsah dokumentu je ```` ```a-toc ````: změňte název a rozsah úrovní. → Projeví se v dokumentu.
- [ ] Na novém řádku napište ```` ``` ````. → Nabídka komponent (tabulka, graf, kontakt, přehled, obsah, diagram) a jazyků; Enter vloží
      kostru. `> [` nabídne druhy informačního boxu, `[[` stránky. Ctrl+Mezerník na začátku řádku nabídne všechny bloky.
- [ ] Nechte neuzavřený blok kódu, Použít. → Chyba u řádku říká, jak blok uzavřít; nic se neuloží.
- [ ] Rozepište zdroj, zavřete kartu, otevřete stránku a zdroj znovu. → „Obnovit návrh“.
- [ ] Rozepište zdroj, druhým účtem mezitím změňte stránku, pak Použít. → Nabídne „Sloučit s aktuální verzí“; kolize jsou v textu vyznačené
      a Použít je odmítne, dokud značky zůstanou.
- [ ] Upravte stránku v dokumentu, přepněte do zdroje a Použít. → Žádný falešný konflikt kvůli vlastním živým úpravám.

## 5. Spolupráce ve dvou oknech (vývojář + druhý účet)

- [ ] Oba otevřou dialog téhož diagramu a píšou do zdroje zároveň, i na tentýž řádek. → Nic se neztratí, kurzor kolegy se jménem sedí
      na svém znaku (i na prvním řádku, jméno pod ním); gesto v náhledu jednoho nesmaže, co druhý mezitím napsal.
- [ ] Tabule „Bloky“: oba upravují blok s diagramem / informační box zároveň. → Vidí text a kurzory druhého hned, nic se nepřepíše;
      ostatní diváci tabule uvidí výsledek do pár sekund.
- [ ] Oba píšou do téže poznámky, textu a tvaru. → Slučuje se po znacích, kurzory jsou vidět; po ukončení úpravy je to jeden krok Zpět tabule.
- [ ] Oba přejmenovávají rám, skupinu a popisek spojnice. → Řádkový text se slučuje; Enter úpravu ukončí, Esc vrátí jen vlastní vyprázdnění.
- [ ] Jeden píše do poznámky, druhý dá Zpět tabule nad touž poznámkou. → Změna dorazí do otevřeného textu jako úprava kolegy, rozepsané zůstane.
- [ ] Jeden píše na stránce, druhý ve zdroji stránky Použít (nebo obnoví verzi z historie). → Prvnímu zůstane kurzor, kde byl, a co napíše
      hned potom, se uloží (po obnovení stránky to tam je).
- [ ] Ukončete úpravu poznámky a hned zavřete kartu. → Po znovuotevření je poslední úhoz uložený.

## 6. Kontakt ve stránce živě

- [ ] Okno A má otevřenou stránku „Kontakty“, okno B změní telefon kontaktu v adresáři (nebo na druhé stránce). → V okně A se změna ukáže
      do pár sekund bez obnovení.
- [ ] Druhý účet jako čtenář otevře stránku „Kontakt – koncept“. → Kontakt jen z neuložené pracovní verze nevidí; pisatel ho vidí.

## 7. MCP do otevřené stránky a bloku

Okno A má otevřenou stránku „MCP zápis“ (v úpravě) a tabuli „MCP tabule“ s rozepsaným blokem a poznámkou.

- [ ] **Token:** Profil → Osobní API → Nový API token: název (např. „Proklikání 5.4“), rozsah **Zápis**, kanál **MCP**, krátká platnost.
      → Token se ukáže jednou; uložte ho do proměnné `ATLAS_TOKEN` (PowerShell: `$env:ATLAS_TOKEN = '<token>'`). Modul MCP musí být
      zapnutý (Administrace → Moduly a integrace).
- [ ] **Připojení:** v terminálu `claude mcp add --transport http atlas-54 http://localhost:5154/mcp --header "Authorization: Bearer $env:ATLAS_TOKEN"`
      (server na 5154, ne Vite), v Claude Code `/mcp`. → Server `atlas-54` je připojený a nabízí zápisové nástroje (`atlas_edit_board`,
      `atlas_replace_page`). Podrobně [mcp-claude-code.md](../mcp-claude-code.md). Po proklikání token v profilu zrušte a `claude mcp remove atlas-54`.

- [ ] Přes MCP `atlas_update_section` / `atlas_replace_page` zapište do „MCP zápis“ odstavec a diagram s popiskem
      (```` ```mermaid caption="Z MCP" ````). → V okně A se text objeví živě jako úprava kolegy, diagram je diagram s popiskem (ne text).
- [ ] Přes `atlas_edit_board` změňte text bloku a poznámky, které má okno A rozepsané. → Dorazí do otevřeného editoru, rozepsané zůstane.
- [ ] `atlas_edit_board` nastavte spojnici `points`, `fromAt`, `toAt`, `labelAt`. → Tabule ukáže trasu a popisek podle nich; neplatné
      hodnoty server odmítne.
- [ ] `atlas_get_syntax` pro `diagram`. → Popisuje `caption`, `layout`, `curve`.
- [ ] `atlas_get_page` stránky s obsahem dokumentu a diagramem. → Vrací ```` ```a-toc ```` a ```` ```mermaid caption=… ````.

## 8. Tabulky, API a drobnosti

- [ ] Stránka „Tabulky“ na 390 px. → Tabulka lícuje s odstavci, odemknutí úprav ji neposune, úchyty jsou v okraji vedle ní a nikdy
      nezakryjí text první buňky (klik do první buňky do ní vstoupí).
- [ ] Dokumentace API s tabulkou v popisu. → Sloupce nejsou zmačkané na pár písmen, kód se neláme, široká tabulka se posouvá ve svém rámečku.
- [ ] Zvětšený diagram, graf a obrázek. → Písmo a barvy editoru, v tmavém režimu žádný bílý dialog, „Zavřít“ vpravo nahoře i na telefonu.

## 9. Šířky, panely, motiv a pohyb

Projděte § 1–5 zkráceně (otevřít diagram, vybrat uzel, tabule „Čáry“, zdroj stránky) v každé kombinaci:

| Šířka | Postranní panel a dok otevřené | Oba zavřené | Omezit animace |
|-------|------|------|------|
| 390 px (telefon) | [ ] | [ ] | [ ] |
| 1280 px | [ ] | [ ] | [ ] |
| 1920 px | [ ] | [ ] | [ ] |
| 2560 px | [ ] | [ ] | [ ] |

Čekejte: nic nepřetéká ani nedělá vodorovný posuvník; dialog diagramu je na telefonu přes celou obrazovku s náhledem nad zdrojem;
najetí myší nic neposouvá ani nezvětšuje; fokus je vždy vidět; s omezenými animacemi nic neskáče, jen krátké prolnutí.

- [ ] Tmavý motiv: dialog diagramu, kresby všech typů (kroužky ER nejsou zářivě bílé), zdroj stránky, spojnice a popisky.

## 10. Upgrade z 5.3.7

- [ ] Kopie dat z 5.3.7 (s diagramy, tabulemi s bloky a poznámkami, kontakty a neuloženou společnou úpravou) → spustit build 5.4 nad ní.
      → Migrace proběhnou, aplikace naběhne, `/api/setup/status` hlásí 5.4.
- [ ] Úlohy. → „Převod zdroje diagramů na text“, „Převod dat grafů na buňky“ a přestavba vyhledávání se zařadí a doběhnou; diagramy vypadají jako předtím, rozepsaná stránka o úpravy nepřijde.
- [ ] Karta otevřená ještě na 5.3.7 během aktualizace. → Jednou se sama načte znovu, nic se neztratí.
- [ ] Tabule z 5.3.7: bloky, poznámky, spojnice bez ručních bodů. → Vypadají jako dřív (nové vedení čar), dají se upravovat živě.
- [ ] Automaticky: `pwsh tests/upgrade/upgrade-podman.ps1 -OldRef v5.3.7` doběhne zeleně (`artifacts/upgrade-podman/<run>/summary.json`).

## 11. Dluhy dorovnané v 5.4

Co se původně odsouvalo do 5.5 (plán § 6). Seed doplní: stránku s vývojovým diagramem se 400 uzly, tabuli „20 diagramů“, stránku
s grafem (bez vazby na tabulku), stránku s OpenAPI a skrytým obsahem a seznam s jednou položkou, kterou zdroj nezapíše jako text.

- [ ] **Písmo:** nadpis, navigace i text diagramu jsou DM Sans (ne Segoe UI): v DevTools → Computed → Rendered fonts. Záložky doku se
      při 400 px vejdou, nic není useknuté bez trojtečky.
- [ ] **Velký diagram (400 uzlů)** v Chrome/Edge: při otevření stránky i psaní v dialogu se stránka nezasekne (posun a psaní běží).
      Druhé otevření stránky v síťové záložce nestáhne balík Mermaidu znovu (z cache). Ve Firefoxu se kreslí stejně jako dřív.
- [ ] **Přiblížení náhledu:** −, procento, +, „Přizpůsobit oknu“, Ctrl+kolečko kolem ukazatele; při psaní zůstane zvolené přiblížení;
      fokus nezmizí na krajních hodnotách.
- [ ] **Tahátka ER a myšlenkové mapy:** přejmenovat entitu i vztah, přidat, spojit, obrátit, smazat; v mapě přejmenovat, přidat větev,
      tažením přesunout uzel i s větvemi; smazání uzlu s větvemi odmítne s českou poznámkou.
- [ ] **Delší šipka** `A ---> B`: změna čáry nebo popisku v náhledu délku zachová. Zpráva sekvenčního diagramu puštěná nad horní okraj
      `loop` leží před blokem.
- [ ] **MCP diagram s chybou:** `atlas_update_section` s Mermaidem s neuzavřenou závorkou v textu. → Zápis projde a vrátí upozornění
      s řádkem a návrhem opravy.
- [ ] **Graf ve dvou oknech:** A mění jednu buňku, B jinou buňku téhož grafu zároveň. → Po uložení jsou obě hodnoty. Stejná buňka:
      zůstane jedna celá hodnota (žádné `123`). Totéž v bloku grafu na tabuli.
- [ ] **Zdroj stránky P7:** seznam s jednou chráněnou položkou: ostatní položky jdou upravit jako text, chráněnou jde smazat i přesunout;
      tabulka se šířkami sloupců a barvou buňky se dá upravit a po Použít si je drží.
- [ ] **Zdroj stránky P8:** OpenAPI je ```` ```a-openapi ```` se specifikací, skrytý obsah `> [!a-concealed]`; úprava a Použít je
      zachová. Hledání slova ze specifikace najde stránku jednou, s rozumným pořadím.
- [ ] **Tabule – oblá čára:** přetáhněte kartu do cesty oblé spojnice. → Spojnice ji oblétne; bez překážky je zase hladká křivka.
      Popisky se nepřekrývají s kartami ani mezi sebou.
- [ ] **Bod napojení z klávesnice:** vyberte kartu, L, šipka na cíl, Shift+šipky. → Náhled bodu napojení se posouvá po obrysu, čtečka
      hlásí stranu; Enter spojnici vytvoří.
- [ ] **Tabule „20 diagramů“:** otevření bez zaseknutí, karty se ukážou hned a diagramy se doplní postupně (nejdřív ve výřezu);
      tažení karty plynulé.
- [ ] **Nepotvrzené změny tabule:** v DevTools nastavte síť Offline, posuňte kartu, obnovte stránku, vraťte síť. → Posun se pošle a zůstane.
      Dvě karty téže tabule: druhá nepošle dávky první, dokud je první otevřená. Po odhlášení nic z toho v prohlížeči nezůstane.
- [ ] **Stará karta a tabule:** karta otevřená před aktualizací zapíše blok diagramu. → Tabule nabídne načíst stránku znovu, volby
      diagramu (rozvržení) se neztratí.
- [ ] **Kontakt – práva za běhu:** druhému účtu dejte při otevřené stránce „Kontakt – koncept“ právo úprav. → Kontakt z konceptu se mu
      ukáže bez obnovení; po odebrání práva zmizí.
- [ ] **Dialog a posuvník:** na krátké i dlouhé stránce otevřete dialog, paletu hledání (Ctrl+K) a nabídku. → Nic se neposune do strany;
      clona ztmaví i pruh posuvníku.
- [ ] **Výkon psaní:** na velké stránce (175 kB) je psaní plynulé; otevřený požadavek (K) drží ztmavení, Esc ho plynule vrátí.
- [ ] **Obnova zálohy:** po obnově je v Úlohách přestavba vyhledávání; do jejího konce hledání nic nenajde, potom ano.
