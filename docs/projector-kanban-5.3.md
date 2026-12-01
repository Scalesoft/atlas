# Projector 5.3 — Kanban požadavků: návrh a prototyp

Stav: **v produktu (5.3)**, podle rozhodnutí vlastníka z 2026-11-30 (§ 5); jak je postavený a co se od návrhu liší, říká § 7. Prototyp nahradil
příklad galerie `#/gallery/requirements-kanban`.
Navazuje na prototyp závislostí a blokací ([projector-interactions-5.3.md](projector-interactions-5.3.md)) a používá jeho řádek požadavku
a řádek „Blokováno“.

Vlastníkovo zadání: přidat do 5.3 režim Kanban pro požadavky. Bez složitostí, pěkný a rychlý na ovládání, přepínatelný jako
S / M / Bez požadavků, složený z komponent, které už máme, a s pěkným přeskládáním.

## 1. Z čeho se vychází (5.2.2)

| Co | Kde | Pro Kanban |
|---|---|---|
| Detail NONE · S · M | Posuvník v hlavičce přehledu požadavků (`OverviewLevelSlider`, úrovně `requirementLevels` v `requirementViewMode.ts`), jeden stav na stránku v tomto prohlížeči (`overviewLevel`) | Kanban je čtvrtý krok téhož posuvníku, stejné místo, stejné ukládání |
| NONE | Dekorace editoru skryjí sekce požadavků, zůstane přehled | Úroveň K skryje sekce stejně a místo nich ukáže tabuli |
| Stav požadavku | Atribut nadpisu `state`; zápis `setHeadingState` (`requirementHeadingView.ts`) | Přesun karty volá totéž |
| Vlastní stav | „Vlastní…“ v nabídce stavu: atribut nadpisu `stateLabel` (např. „k ověření“) nad stavem, ke kterému se počítá; nad „neřešeno“ se z něj stane „rozpracováno“, výchozí stav slovo smaže (plán 3.4 § 4) | Slovo v užívání dostane vlastní sloupec hned za svým stavem (§ 2) |
| Nabídka stavu | `RequirementStateMenu`: řádky stavů, u „čeká na vstup“ otázka „Na koho čekáme?“ (`PartyInput`, adresář nebo text), „Vlastní…“ | Klávesnicová cesta karty, otázka po přetažení do „Čeká na vstup“, jediná cesta přesunu na úzké ploše |
| Blokace | Dnes stav + důvod v historii; prototyp 5.3 navrhuje řádek „Blokováno: kdo — co · od kdy“ (`BlockerLine`) | Otázka po přetažení do „Blokováno“ |
| Čipy nadpisu | `rq-chips`: strana s druhem (od / pro / kdo), termín, čeká na prerekvizity, kdo blokuje | Karta je ukazuje v kompaktní podobě |
| Tóny stavů | `--rq-tone-*` (`requirements.css`), společné všem pohledům | Rámy sloupců a ikony karet |
| Panel stránky | `WorkspaceSidePanel` (dok) — vše „vedle stránky“ ([ux-concepts](ux-concepts.md)) | Klik na kartu otevře požadavek v doku |
| Přepínač pohledu | `OptionPills` (segmented, s počty v `badge`) — kanonický přepínač pohledu ([ux-concepts](ux-concepts.md)) | Přepínač sloupců na úzké ploše |
| Oznámení se Zpět | `useToast` (`undo`) | Přesun karty do sloupce, který není vidět |
| Tabule nasazení | Vlastní tabule **jedné** stránky nasazení: karty produktů a služeb (`composeDeploymentBoard.ts`), otevírá se ze stránky | Kanban není tabule ani blok; tabule nasazení zůstává, jak je |
| Přehled nasazení | Pohled napříč nasazeními | Kanban nedostane: Kanban napříč nasazeními nedává smysl |

## 2. Návrh

![Kanban 1920 px](prototypes/projector-kanban/k2-kanban-1920.png)

- **Přepínač.** Posuvník Detail má čtyři kroky: **Bez · S · M · K**. K = Kanban. Klávesa K na posuvníku, šipky a klik na písmeno jako
  dnes. Volba se ukládá stejně jako dnešní úroveň (na stránku, v prohlížeči) a nikdy nemění obsah stránky. Seskupení (viz níže) je jen
  u K, ve stejné hlavičce přehledu.
- **Sloupce = stavy:** **Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo.** Čeká na vstup je plánované čekání na dodávku od
  někoho; Blokováno je neplánovaná překážka s důvodem, která zastaví i závislé požadavky. Obojí zůstává. **Netýká se** je sbalené pod
  tabulí (počet, rozbalit). Rám sloupce nese tón stavu, nadpis ikonu stavu, název a počet. **Sloupce jednoho pruhu jsou stejně vysoké**
  (řádek mřížky se roztáhne podle nejdelšího sloupce), takže tabule nepůsobí rozházeně.
- **Vlastní stavy: sloupec mají tři nejčastější slova** (rozhodnutí 11). Slovo z „Vlastní…“ dostane sloupec hned za stavem, ke kterému
  se počítá („Rozpracováno → K ověření → Hotovo“), jen když patří mezi tři slova s nejvíc požadavky na stránce (při shodě to, které
  stránka zmiňuje dřív). Sloupec má tón svého stavu, čárkovaný rám a tužku místo ikony stavu; v průběhu se počítá jako jeho stav.
  Přetažení do něj zapíše stav i slovo, přetažení do sloupce stavu slovo smaže (jako nabídka stavu). **Ostatní slova zůstávají kartou ve
  sloupci svého stavu s čipem slova** (tužka a slovo, např. „u dodavatele“). Slova se porovnávají bez ohledu na velikost písmen.
  Prázdný sloupec slova nevzniká; poslední karta, která z něj odejde, ho zavře (rychlé přidání v něm v prototypu není).
- **Sloupce slov ustupují místu první.** Nevejdou-li se všechny vedle pěti sloupců stavů, ukáže se jich jen tolik, kolik místo
  unese (nejčastější první), a karty ostatních nesou čip slova. Teprve když se nevejde ani pět stavů, přejde Kanban na jeden sloupec.
  Na 1440 px s otevřeným panelem stránky (tabule 918 px) je tedy pět sloupců a slova jako čipy, bez panelu (1318 px) dva sloupce
  slov, na 1920 px (1798 px) všechny tři.
- **Pruhy = sekce stránky** (výchozí): každý modul nasazení je pruh se stejnými sloupci. „Seskupit“ nabízí i podle strany a bez
  seskupení.
- **Karta** = nadpis požadavku, kompaktně: **název přes celou šířku karty**, pod ním řádek čipů, který začíná ikonou stavu (to je čip
  stavu: otevře nabídku stavů) a stranou s druhem na jednom řádku (jméno strany se zkrátí, ikona nikdy nezůstane sama), dál vlastní stav
  bez sloupce, termín (po termínu červeně, „po 27. 11.“), „čeká na N“ nebo „blokuje <kdo>“, a bez seskupení podle sekcí tiše sekce
  stránky. **Karta nese svůj stav** (rozhodnutí 14, varianta Barevná): Čeká na vstup, Rozpracováno, Hotovo a Blokováno jsou
  plné karty s přechodem v barvě stavu, světlem v rohu a září pod kartou, s bílým nadpisem a bílými čipy; Hotovo je svěže zelené.
  Neřešeno zůstává neutrální. **Ikona stavu je velká v pozadí karty** (vpravo dole, natočená, průsvitná; po najetí se pootočí a
  zvětší). Ikona v řádku čipů zůstává ovládáním (nabídka
  stavů, klávesnice, dotyk); ta v pozadí je jen obraz. Pořadí ve sloupci = pořadí
  ve stránce (a „Řadit“ přehledu).
- **Náhled požadavku** po najetí na název karty nebo při fokusu klávesnicí (`ui/tooltip`, prodleva 450 ms, ne na dotyku, ne během
  tažení): stav a vlastní stav, sekce, název, **poznámky pod nadpisem**, strana, termín se zbývajícími dny („za 4 dny“, „3 dny po
  termínu“), kdo a proč blokuje a od kdy, na čem závisí a co čeká na něj (každé se stavem) a klávesy. Karta bez šipky s tónem stavu
  shora, otevře se jako nabídka (`atlas-menu-in` podle strany, `--atlas-motion-surface`) a řádky vystoupají postupně (`.atlas-stagger`).
  Jen čtení; klik na název otevře totéž v panelu stránky. Jde o nové použití tooltipu (bohatý obsah místo popisku ikony): při
  zavedení do produktu dostane řádek v `docs/ux-concepts.md`.
  ![Náhled požadavku](prototypes/projector-kanban/k15-nahled-pozadavku.png)
  ![Náhled blokovaného požadavku](prototypes/projector-kanban/k15b-nahled-blokovano.png)
- **Přesun mění jen stav** (a u sloupce slova i slovo). Tažením mezi sloupci, klávesou Alt+←/→, nebo nabídkou stavu na ikoně. Pořadí
  nadpisů ve stránce se nemění, přesun mezi sekcemi Kanban nedělá.
- **Otázky při přesunu** (stejné jako v nabídce stavu): do **Blokováno** se karta zeptá „Kdo a proč blokuje …?“ (řádek Blokováno z
  prototypu 5.3, jméno z adresáře nebo text, důvod, od kdy); do **Čeká na vstup** „Na koho čekáme?“. Otázka se otevře u karty v novém
  sloupci, Enter uloží, **Esc přesun vrátí** (karta odjede zpět).
  ![Přesun do Blokováno](prototypes/projector-kanban/k4-presun-do-blokovano.png)
  ![Přesun do Čeká na vstup](prototypes/projector-kanban/k5-presun-do-ceka-na-vstup.png)
- **Klávesnice:** Tab na kartu, ↑/↓ v rámci sloupce, ←/→ na nejbližší kartu sousedního sloupce, Alt+←/→ přesune kartu (i do sloupce
  slova), Enter (klik na název) otevře požadavek v panelu stránky, ikona stavu otevře nabídku stavů (tam i V U H B, jako na čipu stavu
  nadpisu — v prototypu ne).
- **Rychlé přidání:** „+ Požadavek“ na konci sloupce (kromě Blokováno a sloupců slov): napsat název, Enter; pole zůstane pro další, Esc
  ho zavře. Nový nadpis má stav sloupce a vznikne na konci sekce pruhu (bez seskupení podle sekcí: poslední sekce stránky). Do Čeká na
  vstup se na stranu neptá.
  ![Rychlé přidání](prototypes/projector-kanban/k10-rychle-pridani.png)
- **Detail karty v panelu stránky.** Klik na název otevře požadavek v doku jako nadpis, který je ve stránce (stav, strana, závislosti,
  blokace, poznámky), s „Ukázat ve stránce (M)“. Žádný nový dialog.
- **Průběh vedle názvu stránky:** „3 z 16 hotovo · 19 %“ s proužkem rozděleným podle stavů (jako pruh souhrnu, „netýká se“ se
  nepočítá, vlastní stav jako svůj stav). Ukazuje se na všech úrovních.
- **Šířka na K:** celá pracovní plocha (`.workspace-content`), ne měřítko čtení textu (`--atlas-page-max`). V prototypu stage opouští
  sloupec galerie.

### Úzká plocha: jeden sloupec

Když se vedle sebe nevejde ani pět sloupců stavů (menší okno s panelem stránky, telefon), Kanban se **nezalamuje a nic nesbaluje**:
ukáže **vždy právě jeden sloupec** a nad ním přepínač sloupců s počty (`OptionPills` segmented, jeden Tab, šipky vybírají). Pod
přepínačem je název vybraného sloupce; na telefonu nesou záložky jen ikonu a počet (název čte čtečka). Výchozí sloupec je Rozpracováno.
V každém pruhu (sekci) se ukazuje tentýž sloupec.

- **Hranice** je šířka, kterou sloupce potřebují: 10,5 rem na sloupec a mezery, tedy pět sloupců od 904 px plochy a každý sloupec slova
  o 184 px víc. Pod 904 px je jeden sloupec; nad tím rozhoduje šířka jen o tom, kolik sloupců slov se ukáže (výš). Šířka tabule se
  měří (ResizeObserver na kořeni), protože počet sloupců závisí na slovech. V přepínači jednoho sloupce jsou i sloupce slov (nejvýš tři).
- **Přesun** je čip stavu na kartě: nabídka stavu, vybrat jiný stav. Karta odletí do záložky svého nového sloupce a zmenší se do ní,
  počet na záložce poskočí a chvíli svítí, toast řekne „„SSL certifikát pro domény portálu“ je ve sloupci Hotovo.“ se **Zpět**. Tažení
  je jen na široké tabuli.
- **Přesun, který se ptá** (Alt+→ do Blokováno, nabídka „blokováno“): přepínač se přepne na cílový sloupec a karta se zeptá tam; bez
  odpovědi by nebylo kde se zeptat.
- **Změna od ostatních** do skrytého sloupce: karta stejně odletí do záložky, počet poskočí, bez toastu (cizí změna nemá Zpět).

![Jeden sloupec s dokem](prototypes/projector-kanban/k14a-uzky-jeden-sloupec.png)
![Nabídka stavu na kartě](prototypes/projector-kanban/k14b-uzky-cip-stavu.png)
![Přesun do Hotovo: karta odlétá do záložky, toast se Zpět](prototypes/projector-kanban/k14c-uzky-presun-do-hotovo.png)
![Telefon 390 px](prototypes/projector-kanban/k9-telefon-390.png)

### Přeskládání a pohyb

- **M/S ↔ K:** každý požadavek odjede ze svého řádku na místo své karty (FLIP přes `data-kb-key`: měří se před změnou, po ní se karta
  posune z původního místa, `travelTiming` a `--atlas-ease-travel`). Řádek a karta se velikostí liší příliš, aby se text škáloval, proto
  jen posun a při velké změně velikosti krátké prolnutí. Rámy sloupců a nadpisy sekcí se rozplynou dovnitř. Omezený pohyb: jen prolnutí.
  ![Okamžik přechodu z M do K](prototypes/projector-kanban/k3-prechod-m-na-k.png)
- **Změna stavu** (tažení, Alt+šipka, nabídka) posune kartu do nového sloupce stejným pohybem; ostatní karty se plynule srovnají. Nová
  karta (rychlé přidání) vystoupá a rozsvítí se. Pohyb přerušený další změnou pokračuje z místa, kde je.
- **Přebarvení cestou:** karta, která mění stav, přechází ze staré barvy do nové během své cesty do nového sloupce (pozadí, rámeček i
  barva nadpisu, do Blokováno tedy zčervená a nadpis zbělá), a ikona v pozadí se po příletu otočí na místo. Karta rozdaná z balíčku AI
  se přebarví po dopadu. Omezený pohyb: barvy se jen prolnou, ikona se netočí.
  ![Přebarvení cestou do Blokováno](prototypes/projector-kanban/k16-prebarveni.png)
- **Drobný pohyb všude, kde něco reaguje:** počty ve sloupcích a u pruhů se při změně přetočí (staré číslo odjede nahoru, nové
  přijede zdola, vzdálenost `--atlas-rise`); během tažení všechny sloupce pruhu, kam karta smí, dostanou čárkovaný obrys v tónu svého
  stavu a ten pod ukazatelem se rozsvítí; najetí na kartu zbarví okraj tónem stavu a ikona stavu se natočí (karta sama se nehýbe), název
  zbarví do akcentu. Vše jen tokeny `motion.css`; omezený pohyb nechá jen prolnutí.
- Žádné vodorovné posouvání, žádné zalomení sloupců (AGENTS.md a rozhodnutí 4).

![Tmavý vzhled](prototypes/projector-kanban/k8-tmavy-1920.png)

### Změny od AI a od ostatních

Vlastníkův požadavek: změnu, kterou udělá agent (vestavěný asistent nebo klient MCP, např. Claude, Codex), musí být na tabuli vidět
stejně jako změnu kolegy. Nic se nevymýšlí znovu; Kanban použije značky, které Atlas pro spolupráci a AI už má, a **ukazatele přesně
jako na tabulích**:

| Co je vidět | Čím (existující) | Ve scéně prototypu |
|---|---|---|
| Kdo je na stránce | `CollaboratorAvatars` v záhlaví; agent je uživatel `ai:<osoba>` se jménem „<osoba> · AI (<zdroj>)“ (`LivePageWrites`), vidět jen během zápisu | Avatar Jany Novákové a agenta „Tomáš Svoboda · AI (MCP: Claude)“ vedle názvu |
| Kde pracuje | Ukazatel se jménem `CollaborationPointer` (u agenta šipka v AI přechodu a hvězdičky ve jménu), vrstva `BoardPresence`, plynulý pohyb `pointerGlide` | Ukazatele obou nad tabulí |
| Co táhne | Jako na tabuli: obrys taženého prvku v barvě autora pod jeho ukazatelem (`BoardPresence`, `dragging`) | Jana táhne „Texty souhlasů“ do Hotovo |
| Co se právě děje | Panel stránky, záložka Aktivita: jen probíhající práce („Tomáš Svoboda přesouvá 5 karet: 2 do Hotovo, 3 do Rozpracováno“, u agenta „AI“ a `ChannelBadge`; „Jana Nováková táhne …“). Hotová práce z ní odejde | Dva řádky během scény, po ní prázdno |
| Kdo co změnil | **Na kartě nic** (rozhodnutí 13): po přesunu na kartě nezůstane jméno ani barva autora. Kanban je jiný pohled na stejnou stránku; kdo co kdy změnil, ukazuje historie stránky (verze s `IsAi`, `Channel`, `ApiToken`, `PageHistoryItem`) jako u nadpisů a textu | — |

**Hromadná změna agenta je balíček karet** (rozhodnutí 9):

1. Karty, kterých se jedno volání `projector_update_requirements` týká, se seberou do **balíčku**: kaskádovitě za sebou (každá o kus
   níž a doprava, jako kaskáda oken), s velkým počtem „5 karet“ v AI přechodu. Ukazatel agenta se jménem jede na balíčku. Místa karet ve
   sloupcích zůstanou prázdná, jen se v nich nekreslí.
2. Změna dopadne (jedna aktualizace): ostatní karty se srovnají, místa nových karet se otevřou.
3. Balíček s počtem a ukazatelem **doletí** k cílovým sloupcům (do jejich středu).
4. **Rozdá** karty od vrchní na jejich místa; počet klesá („4 karty“ … „1 karta“). **Do osmi karet po jedné** s rozestupem 40 ms
   (stagger seznamů); **od devíti karet dostane každý cílový sloupec svou skupinu naráz** (sloupec v pruhu, skupiny 40 ms po sobě)
   (rozhodnutí 12). Míří-li karty do více sloupců (a pruhů), balíček se rozletí do všech. Na kartě po dopadu nic nezůstane; ukazatel
   agenta se přesune k poslední kartě a se zápisem zmizí.
5. Na úzké ploše se karta, jejíž sloupec není vidět, rozdá do jeho záložky (zmenší se do ní, počet poskočí).

Omezený pohyb: karty zmizí, objeví se na nových místech postupně, počet „5 karet“ se na chvíli ukáže a zmizí; žádný let.

![Balíček s počtem a ukazatelem agenta, Jana táhne kartu](prototypes/projector-kanban/k11-ai-balicek.png)
![Balíček letí](prototypes/projector-kanban/k11b-ai-let.png)
![Rozdáno do sloupců](prototypes/projector-kanban/k11c-ai-rozdava.png)
![Velký balíček: deset karet, každý sloupec svou skupinu naráz](prototypes/projector-kanban/k11d-ai-velky-balicek.png)
![Omezený pohyb](prototypes/projector-kanban/k12-ai-omezeny-pohyb.png)
![Po scéně: na kartách nic, Aktivita prázdná](prototypes/projector-kanban/k13-ai-po-scene.png)

- **Souběžná změna člověka** přijde svou cestou a hraje se hned; balíček měří cíl každé karty až v okamžiku, kdy ji rozdává, takže
  ho cizí přesun nerozhodí.
- Velký balíček (desítky karet) zůstane jedním balíčkem s jedním počtem a rozdává se po skupinách na sloupec; v prototypu to ukazuje
  „Velký balíček (10 karet)“: čtyři do Hotovo a šest do Rozpracováno ve třech pruzích, tedy šest skupin.

**Jak to sedí na skutečnou vrstvu spolupráce:**

1. **Zápis agenta.** MCP (`projector_update_requirements`, `projector_update_requirement`, `projector_move_requirement`) i asistent zapisují
   do živé stránky přes `LivePageWrites`: agent se ukáže v awareness Yjs jako `ai:<osoba>` se jménem „… · AI (MCP: <token>)“ nebo
   „… · AI (Asistent)“, aktualizace přijde od klienta jeho přítomnosti a po zápisu je jeho kurzor tam, kde psal. Server už to dělá pro
   každou stránku; Kanban nic nového na serveru nepotřebuje.
2. **Které karty se pohnuly.** Kanban porovná atributy nadpisů (`state`, `stateLabel`) před vzdálenou transakcí a po ní (cizí změnu už
   Projector rozpozná: `isRemote` v `projector/remoteChange.ts`, meta synchronizace Yjs). Jedna transakce s více kartami = jeden balíček;
   ukazatel a jméno na balíčku jsou z awareness klienta aktualizace (jako `live/agentReveal.ts` pro text agenta), jen dokud letí.
3. **Ukazatele.** V uživatelském rozhraní jsou to ukazatele jako na tabuli (`BoardPresence`, `CollaborationPointer`, `pointerGlide`),
   tažení nese obrys karty s ukazatelem a jménem. Protože každý čtenář má jinou úroveň a šířku, posílá prohlížeč na úrovni K v awareness
   polohu vztaženou ke kartě a sloupci (nadpis, sloupec, poměr v kartě), ne pixely stránky. To je detail implementace webu, žádný nový
   pojem v rozhraní ani na serveru.
4. **Historie.** Revize nese autora (osobu za agentem), `IsAi`, kanál a token; historie stránky a „Co se změnilo“ je už ukazují.
   Historie požadavku (`requirementHistory.ts`) dál zapisuje řádky změn stavu. Kanban autora změny nezobrazuje ani nesleduje; ukazuje
   jen živou přítomnost.

## 3. Varianty a rozhodnutí

| Otázka | Varianty | Rozhodnutí |
|---|---|---|
| Kde je přepínač | **A:** čtvrtý krok posuvníku Detail (Bez · S · M · K). **B:** OptionPills „Dokument · Kanban“ vedle posuvníku | **A** (vlastník) |
| Pořadí sloupců | Blokováno první / mezi Čeká na vstup a Rozpracováno / na konci | **Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo** (vlastník) |
| Vlastní stavy | Ve sloupci svého stavu s čipem slova / vlastní sloupec za svým stavem / mimo Kanban | **Tři nejčastější slova mají sloupec za svým stavem, ostatní čip** (vlastník); sloupce slov ustupují místu první |
| Pruhy (swimlanes) | Bez / podle sekcí stránky / podle strany | **Podle sekcí jako výchozí** (vlastník), ostatní v „Seskupit“ |
| Úzká plocha | Zalomit sloupce / sbalit Hotovo / jeden sloupec s přepínačem / vodorovné posouvání | **Jeden sloupec s přepínačem** (vlastník); posouvání zakazuje AGENTS.md |
| Detail karty | Panel stránky (dok) / rozbalení karty na místě / popover | Panel stránky: jediné místo „vedle stránky“, stejný obsah jako nadpis |
| Hromadná změna AI | Po jedné kartě / naráz / balíček | **Balíček, který doletí a rozdá**: do osmi karet po jedné, od devíti po skupinách na sloupec (vlastník) |
| Barvy karet | Jemná / Sytá / Plná / S leskem / Barevná | **Barevná** (vlastník) |
| Autor změny na kartě | Jméno a barva na chvíli / nic | **Nic**: jen živá přítomnost, kdo co změnil ukazuje historie stránky (vlastník) |

![Bez seskupení](prototypes/projector-kanban/k7-bez-seskupeni-1920.png)

## 4. Data, editor, server

Rozhodnutí z 2026-11-30 (1–14) na tom nic nemění: tři sloupce slov, rozdávání po skupinách ani karta bez autora nepotřebují nic v
datech, editoru ani na serveru.

- **Datový model: beze změny.** Kanban čte nadpisy požadavků (to, co dnes sbírá `collect` přehledu požadavků) a přesun zapíše stav
  nadpisu `setHeadingState` (ten už bere i `stateLabel`, tedy i sloupec slova). Rychlé přidání vloží nadpis požadavku jako dnešní
  „/Požadavek“. Žádná migrace, žádný nový blok.
- **Web (Atlas.Web, `projector/`):** úroveň `kanban` v `requirementLevels`; `requirementViewMode` ji pro dokument bere jako NONE (sekce
  skryté dekoracemi, nic se v dokumentu nemění); karta přehledu na úrovni K vykreslí tabuli (komponenta Kanbanu nad položkami přehledu,
  karta = čipy z `rq-chips`, nabídka `RequirementStateMenu` s „Vlastní…“). Posuvník potřebuje víc místa pro čtyři kroky (prototyp: 12rem
  místo 9,5rem) a nový popisek `t.levels.kanban` („K · kanban“). Volba „Seskupit“ (výchozí podle sekcí) a vybraný sloupec úzké plochy
  patří do `RequirementViewPrefs` vedle Řadit, Stav a Kdo. Poloha ukazatele vztažená ke kartě je nové pole awareness, jen v prohlížeči.
- **Editor (`@atlas/markdown`): nic.** Nový uzel, schéma ani manifest nejsou potřeba; čtecí pohled stránky (bez editoru) dostane totéž
  přes `readCard` přehledu.
- **Server a MCP: nic.** Index Projectoru zná stavy i `stateLabel`; nástroje `projector_update_requirement(s)` dál mění stav. Pole
  awareness projde serverem beze změny (awareness je pro server neprůhledná).
- **Blokace:** otázka „kdo blokuje“ předpokládá řádek Blokováno z návrhu 5.3 (rozhodnutí R1–R7 v
  [projector-interactions-5.3.md](projector-interactions-5.3.md)). Bez něj by se ptala jen na důvod, jako dnešní „Blokuje…“.

## 5. Rozhodnutí vlastníka 2026-11-30

1. **Přepínač:** K jako čtvrtý krok posuvníku Detail (Bez · S · M · K). Schváleno.
2. **Pořadí sloupců:** Neřešeno → Čeká na vstup → **Blokováno** → Rozpracováno → Hotovo. Netýká se zůstává sbalené. Oba stavy zůstávají:
   Čeká na vstup = plánované čekání na dodávku od někoho; Blokováno = neplánovaná překážka s důvodem, která zastaví i závislé požadavky.
3. **Výchozí seskupení: podle sekcí** stránky (pruh na modul). Ostatní seskupení volitelně.
4. **Úzká plocha** (dok otevřený, malé okno, telefon): **žádné zalamování, žádné sbalování Hotovo.** Vždy právě jeden sloupec s
   přepínačem sloupců s počty. Přesun tam = čip stavu karty a jiný stav; karta odletí, záložka cílového sloupce poskočí a svítí, toast
   se Zpět. Tažení zůstává pro širokou tabuli.
5. **Esc po přesunu do Blokováno vrátí přesun.** Schváleno.
6. **Rychlé přidání do Čeká na vstup** se na stranu neptá (jako prototyp).
7. **Šířka na K: celá pracovní plocha.** Schváleno.
8. **Původní rozhodnutí 8 odpadá.** „Tabule nasazení“ je vlastní tabule jedné stránky nasazení (karty produktů a služeb,
   `composeDeploymentBoard.ts`), ne pohled napříč stránkami; dokument to dřív popisoval špatně. Kanban napříč nasazeními nedává smysl;
   „Přehled nasazení“ napříč nasazeními Kanban nedostane.
9. **Hromadná změna AI:** karty se seberou do balíčku (kaskáda) s velkým počtem, balíček s ukazatelem a jménem agenta doletí k cílovým
   sloupcům a rozdá je tam; do více sloupců se rozletí. Místo „prvních osm po jedné, zbytek naráz“. Omezený pohyb: karty zmizí a objeví
   se na nových místech, počet se na chvíli ukáže.
10. **Ukazatele přesně jako na tabulích** (`BoardPresence`, `CollaborationPointer`, `pointerGlide`); tažení karty nese kartu s ukazatelem
    a jménem jako tažení prvku tabule. Žádný zvláštní pojem „ukotvení ke kartě“ v rozhraní; co k tomu potřebuje awareness na úrovni K, je
    detail implementace.

11. **Vlastní stavy:** sloupec mají jen **tři nejčastější slova** v užívání, každý hned za svým stavem, s čárkovaným rámem. Ostatní
    slova zůstávají kartou ve sloupci svého stavu s čipem slova. Na 1440 px s otevřeným dokem tabule nespadne do jednoho sloupce:
    sloupce slov ustupují místu první (jejich slova se stanou čipy), jeden sloupec přijde až pod pět sloupců stavů (ověřeno: tabule
    918 px, pět sloupců).
12. **Velké balíčky od AI:** do osmi karet se rozdávají po jedné (stagger 40 ms); od devíti karet dostane každý cílový sloupec svou
    skupinu naráz.
13. **Jméno autora na kartě: žádné.** Kanban je jen jiný pohled na stejnou stránku; kdo co kdy změnil, ukazuje historie stránky jako
    u nadpisů a textu. Zůstává jen živá přítomnost jako na tabuli: při tažení jede karta s ukazatelem a jménem toho, kdo táhne, AI
    balíček s ukazatelem agenta. Po dokončení na kartě nic nezůstane. Panel aktivity ukazuje jen probíhající práci, žádný záznam autorů.
14. **Barvy karet: Barevná** (z pěti variant prototypu, 2026-11-30). Karty Čeká na vstup, Rozpracováno, Hotovo a Blokováno jsou plné
    s přechodem přes kartu (jantar → oranžová, modrá → fialová, zelená → tyrkysová, červená → purpurová), světlem v rohu, září v barvě
    pod kartou a bílým písmem (4,5 : 1); Neřešeno zůstává neutrální. V produktu ty barvy převezme mapa tónů `--rq-tone-*`
    (requirements.css), aby je měl i přehled a stránka. Ostatní varianty zůstávají v prototypu jen pro srovnání.
    ![Srovnání barev](prototypes/projector-kanban/k17-barvy-srovnani.png)
    ![Srovnání barev, tmavý vzhled](prototypes/projector-kanban/k17-barvy-srovnani-tmavy.png)

**Otevřené:** nic.

Mimo rozsah (záměrně): ruční pořadí karet ve sloupci (pořadí je stránka), přesun mezi sekcemi tažením, WIP limity.

## 6. Prototyp

Prototyp (`prototypes/projector-kanban`) posloužil k rozhodnutím 1–14 a je z galerie pryč; snímky k1–k17 v `docs/prototypes/projector-kanban`
zůstávají jako záznam návrhu. Místo něj je v galerii příklad **„Kanban požadavků“** (`#/gallery/requirements-kanban`,
`components/dev/KanbanExample.vue`): skutečný editor se stránkou 17 požadavků (example.test) na úrovni K, tlačítka „Kolega přesune kartu“,
„AI přesune 5 karet“ a „AI přesune 10 karet“ (vzdálené transakce, jak je doručí vrstva spolupráce).

## 7. V produktu (5.3)

- **Kód:** pravidla `projector/requirementKanban.ts` (sloupce, slova, pruhy, místo, rozdávání; blokaci čte a píše jako řádek Blokováno, `requirementLines.ts`), tabule
  `projector/kanban/RequirementKanban.vue` s kartou `KanbanCard.vue`, otázkou na blokaci řádkem `RequirementBlockerLine.vue` (jako v nadpisu), náhledem `RequirementPreview.vue` a dokem
  `KanbanDock.vue` (texty ve vlastním slovníku `i18n/projector-kanban.ts`); zápis do stránky `kanban/kanbanHost.ts` (`setHeadingState`, `setHeadingParty`, `recordHeading`), ukazatele
  `kanban/kanbanPresence.ts`, šířka `kanban/workspaceBleed.ts`. Karta přehledu (`RequirementSummaryCard.vue`) na úrovni K nechá nadpis a pruh
  souhrnu, schová legendu a části a pod patičkou nakreslí tabuli. Tabule je v chunku karty (editoru): vlastní líný chunk uvnitř něj
  přeskupil eager chunky aplikace (+1,7 KiB gzip přes rozpočet). Hostitel zápisu vzniká až s tabulí, takže na S/M nic nepřidává.
  Tabule nasazení K nenabízí (na čtecí kartě stránky stojící na K posuvník K ukáže).
- **Úroveň K:** `requirementLevels` (posuvník je pro čtyři kroky širší), `hidesRequirements` bere K pro dokument jako NONE. „Seskupit“ a sloupec
  úzké plochy jsou v `RequirementViewPrefs` (`group`, `column`). Na K patička místo Řadit a Stav ukazuje
  Seskupit (Kdo zůstává); pořadí ve sloupci je stránky, nebo „Řadit“ zvolené na S/M.
- **Barvy stavů:** `--rq-solid-*` a `--solid` / `--solid-to` podle `data-tone` v `requirements.css`, odvozené z `--rq-tone-*` (v tmavém vzhledu
  hlouběji), takže karta, čip i pruh souhrnu vycházejí z jedné mapy.
- **Šířka:** karta na K sahá od okraje k okraji `.workspace-content` (uvnitř `--atlas-page-gutter`); jen její blok stránky má místo `contain: paint`
  jen `contain: style`. Ověřeno 1280–3440 px s dokem i bez něj a 390 px: bez vodorovného posunu; 1440 px bez doku pět sloupců, 1920 px s dokem
  pět a jeden sloupec slova, 1920–3440 px bez doku pět a tři.
- **Rozhodnutí otevřených bodů z revize:** náhled po najetí (`ui/tooltip`) v produktu **není**: tentýž náhled (`RequirementPreview`) otevře
  klik nebo Enter na název v doku, který je kanonickým místem „vedle stránky“; tooltip by byl nový pojem a jeho knihovna v líné tabuli
  přeskupila eager chunky. Karty „Netýká se“ se hýbou klávesnicí: Alt+→ za posledním sloupcem
  přesune do Netýká se, Alt+← z něj zpět. Otázka, jejíž karta zmizela (změna kolegy, přepnutí úrovně, odchod), se zavře a nečeká.
- **Nabídka stavu a otázky** jsou popovery editoru (karta je v dokumentu), stejné jako u čipů nadpisu.
- **Každý text je Markdown:** název karty je inline obsah nadpisu (tučné, kód, zmínka; odkaz jako text, protože název je tlačítko). Rychlé
  přidání čte napsaný text jako inline Markdown editoru. Samotný název se upravuje v nadpisu ve stránce; na kartě editor není.
- **Blokace** čte dnešní záznam „Blokováno: kdo — co“ (nejnovější řádek historie, jinak první poznámka) a otázka ho tak i zapíše
  (`recordHeading`); řádky požadavku z § 7b čtou totéž.
- **AI a kolegové:** poloha ukazatele na K je pole awareness `kanban` (karta nebo sloupec a poměr v nich), kreslí ji `BoardPresence`. Hromadnou
  změnu kohokoli jiného (víc karet v jedné aktualizaci) pozná tabule z `isRemote` a z klienta Yjs, jehož hodiny se pohnuly; jméno a barvu
  ukazatele na balíčku bere z jeho awareness.
- **Testy:** `requirementKanban.test.ts` (sloupce, slova, místo, pruhy, blokace, rozdávání), `kanban/RequirementKanban.test.ts` (přesun zapíše
  stav i slovo, Esc a Zpět, otázka po zmizení karty, úzká plocha z klávesnice, Netýká se klávesnicí), `requirementViewMode.test.ts` (K, volby
  pohledu), Playwright `projector-kanban.spec.ts` (K → přesun → stav v uloženém dokumentu).
- **Rychlé přidání** je v Neřešeno, Čeká na vstup a Rozpracováno; ne v Blokováno (ptá se proč), ve sloupci slova ani v Hotovo (datum
  hotovo zapisuje nabídka stavu).
- **Neudělané:** náhled po najetí, V U H B na ikoně stavu, přechod řádek → karta při přepnutí M ↔ K (karty jen vystoupají), průběh vedle názvu stránky (§ 2),
  tažení na dotyku, otázka „Hotovo s chybějícími prerekvizitami“ po tažení (ptá se jen nabídka stavu).
