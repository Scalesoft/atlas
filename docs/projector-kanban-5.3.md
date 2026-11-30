# Projector 5.3 — Kanban požadavků: návrh a prototyp

Stav: **návrh s rozhodnutími vlastníka z 2026-11-30** (§ 5). Nic z toho není v produktu; prototyp je jen ve vývojové galerii.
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
- **Vlastní stavy mají vlastní sloupce.** Každé slovo z „Vlastní…“, které má na stránce aspoň jeden požadavek, dostane sloupec hned za
  stavem, ke kterému se počítá („Rozpracováno → K ověření → Hotovo“). Sloupec má tón svého stavu, čárkovaný rám a tužku místo ikony
  stavu; v průběhu se počítá jako jeho stav. Přetažení do něj zapíše stav i slovo, přetažení do sloupce stavu slovo smaže (jako nabídka
  stavu). Slova se porovnávají bez ohledu na velikost písmen. Prázdný sloupec slova nevzniká; poslední karta, která z něj odejde, ho
  zavře (rychlé přidání v něm v prototypu není).
- **Pruhy = sekce stránky** (výchozí): každý modul nasazení je pruh se stejnými sloupci. „Seskupit“ nabízí i podle strany a bez
  seskupení.
- **Karta** = nadpis požadavku: ikona stavu (to je čip stavu: otevře nabídku stavů), název, pod ním čipy nadpisu: strana s druhem,
  termín (po termínu červeně), „čeká na N“ nebo „blokuje <kdo>“, a bez seskupení podle sekcí tiše sekce stránky. Pořadí ve sloupci =
  pořadí ve stránce (a „Řadit“ přehledu).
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

Když se všechny sloupce vedle sebe nevejdou (panel stránky otevřený, menší okno, telefon), Kanban se **nezalamuje a nic nesbaluje**:
ukáže **vždy právě jeden sloupec** a nad ním přepínač sloupců s počty (`OptionPills` segmented, jeden Tab, šipky vybírají). Pod
přepínačem je název vybraného sloupce; na telefonu nesou záložky jen ikonu a počet (název čte čtečka). Výchozí sloupec je Rozpracováno.
V každém pruhu (sekci) se ukazuje tentýž sloupec.

- **Hranice** je šířka, kterou sloupce potřebují: 10,5 rem na sloupec a mezery, tedy pět sloupců od 904 px plochy a každý sloupec slova
  o 184 px víc. Pět sloupců se vejde vedle doku na 1440 px; se sloupcem slova („K ověření“) už je tam jeden sloupec. Protože počet
  sloupců závisí na slovech, měří se šířka tabule (ResizeObserver na kořeni) místo pevného container query.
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
| Co se změnilo | Karta na chvíli v barvě autora (`userColor`, tatáž jako jeho kurzor) s jeho jménem; u agenta záře `glow()` jako u textu, který agent píše do stránky, a kanál `ChannelBadge` („přes MCP · Claude“; na úzké kartě bez jména klienta) | Pět karet agenta a Janina karta |
| Kde je to zapsané | Historie stránky: verze s `IsAi`, `Channel`, `ApiToken` (`PageHistoryItem`), v seznamu slovo „AI“ a `ChannelBadge` jako v „Co se změnilo“ (`ChangeRow`) | Záložka Historie v panelu stránky: jeden záznam za hromadné volání, jeden za Janin přesun |

**Hromadná změna agenta je balíček karet** (rozhodnutí 9):

1. Karty, kterých se jedno volání `projector_update_requirements` týká, se seberou do **balíčku**: kaskádovitě za sebou (každá o kus
   níž a doprava, jako kaskáda oken), s velkým počtem „5 karet“ v AI přechodu. Ukazatel agenta se jménem jede na balíčku. Místa karet ve
   sloupcích zůstanou prázdná, jen se v nich nekreslí.
2. Změna dopadne (jedna aktualizace): ostatní karty se srovnají, místa nových karet se otevřou.
3. Balíček s počtem a ukazatelem **doletí** k cílovým sloupcům (do jejich středu).
4. **Rozdá** karty, od vrchní, jednu za druhou na jejich místa; počet klesá („4 karty“ … „1 karta“), každá karta při dopadu dostane
   jméno a záři agenta. Míří-li karty do více sloupců (a pruhů), balíček se rozletí do všech.
5. Na úzké ploše se karta, jejíž sloupec není vidět, rozdá do jeho záložky (zmenší se do ní, počet poskočí).

Omezený pohyb: karty zmizí, objeví se na nových místech postupně, počet „5 karet“ se na chvíli ukáže a zmizí; žádný let.

![Balíček s počtem a ukazatelem agenta, Jana táhne kartu](prototypes/projector-kanban/k11-ai-balicek.png)
![Balíček letí](prototypes/projector-kanban/k11b-ai-let.png)
![Rozdáno do sloupců](prototypes/projector-kanban/k11c-ai-rozdava.png)
![Omezený pohyb](prototypes/projector-kanban/k12-ai-omezeny-pohyb.png)
![Po scéně: záznamy v Historii](prototypes/projector-kanban/k13-ai-aktivita.png)

- **Souběžná změna člověka** přijde svou cestou a hraje se hned; balíček měří cíl každé karty až v okamžiku, kdy ji rozdává, takže
  ho cizí přesun nerozhodí.
- Velký balíček (desítky karet) zůstane jedním balíčkem s jedním počtem; rozdávání po jedné kartě s rozestupem
  `--atlas-motion-fast` × 2. Zda u velkých počtů rozdávat po skupinách, ověří první implementace (§ 5, otevřené).

**Jak to sedí na skutečnou vrstvu spolupráce:**

1. **Zápis agenta.** MCP (`projector_update_requirements`, `projector_update_requirement`, `projector_move_requirement`) i asistent zapisují
   do živé stránky přes `LivePageWrites`: agent se ukáže v awareness Yjs jako `ai:<osoba>` se jménem „… · AI (MCP: <token>)“ nebo
   „… · AI (Asistent)“, aktualizace přijde od klienta jeho přítomnosti a po zápisu je jeho kurzor tam, kde psal. Server už to dělá pro
   každou stránku; Kanban nic nového na serveru nepotřebuje.
2. **Kdo změnil kterou kartu.** Kanban porovná atributy nadpisů (`state`, `stateLabel`) před vzdálenou transakcí a po ní (cizí změnu už
   Projector rozpozná: `isRemote` v `projector/remoteChange.ts`, meta synchronizace Yjs) a autora vezme z awareness podle klienta
   aktualizace, jak to dělá `live/agentReveal.ts` pro text agenta. Jedna transakce s více kartami = jeden balíček.
3. **Ukazatele.** V uživatelském rozhraní jsou to ukazatele jako na tabuli (`BoardPresence`, `CollaborationPointer`, `pointerGlide`),
   tažení nese obrys karty s ukazatelem a jménem. Protože každý čtenář má jinou úroveň a šířku, posílá prohlížeč na úrovni K v awareness
   polohu vztaženou ke kartě a sloupci (nadpis, sloupec, poměr v kartě), ne pixely stránky. To je detail implementace webu, žádný nový
   pojem v rozhraní ani na serveru.
4. **Historie.** Revize nese autora (osobu za agentem), `IsAi`, kanál a token; záložka Historie panelu stránky a „Co se změnilo“ je už
   ukazují. Historie požadavku (`requirementHistory.ts`) dál zapisuje řádky změn stavu.

## 3. Varianty a rozhodnutí

| Otázka | Varianty | Rozhodnutí |
|---|---|---|
| Kde je přepínač | **A:** čtvrtý krok posuvníku Detail (Bez · S · M · K). **B:** OptionPills „Dokument · Kanban“ vedle posuvníku | **A** (vlastník) |
| Pořadí sloupců | Blokováno první / mezi Čeká na vstup a Rozpracováno / na konci | **Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo** (vlastník) |
| Vlastní stavy | Ve sloupci svého stavu s čipem slova / vlastní sloupec za svým stavem / mimo Kanban | **Vlastní sloupec za svým stavem** (návrh; § 5, otevřené 1) |
| Pruhy (swimlanes) | Bez / podle sekcí stránky / podle strany | **Podle sekcí jako výchozí** (vlastník), ostatní v „Seskupit“ |
| Úzká plocha | Zalomit sloupce / sbalit Hotovo / jeden sloupec s přepínačem / vodorovné posouvání | **Jeden sloupec s přepínačem** (vlastník); posouvání zakazuje AGENTS.md |
| Detail karty | Panel stránky (dok) / rozbalení karty na místě / popover | Panel stránky: jediné místo „vedle stránky“, stejný obsah jako nadpis |
| Hromadná změna AI | Po jedné kartě / naráz / balíček | **Balíček, který doletí a rozdá** (vlastník) |

![Bez seskupení](prototypes/projector-kanban/k7-bez-seskupeni-1920.png)

## 4. Data, editor, server

Rozhodnutí z 2026-11-30 na tom nic nemění; vlastní stavy také ne.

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

**Otevřené:**

1. **Vlastní stavy jako sloupce** (dotaz z 2026-11-30, v prototypu): sloupec pro každé slovo v užívání, hned za jeho stavem, čárkovaný.
   Potvrdit; alternativa je nechat kartu ve sloupci jejího stavu s čipem slova (méně sloupců, ale slovo pak nejde „přetáhnout“).
   A zda omezit počet sloupců slov (např. tři nejčastější, ostatní jako čip), aby na 1440 px s dokem nebyl Kanban vždy v režimu jednoho
   sloupce.
2. **Velké balíčky:** od kolika karet rozdávat po skupinách (na sloupec naráz) místo po jedné.
3. Jak dlouho drží jméno autora na kartě (prototyp: 3,2 s, dvakrát `FEEDBACK_HOLD_MS`).

Mimo rozsah (záměrně): ruční pořadí karet ve sloupci (pořadí je stránka), přesun mezi sekcemi tažením, WIP limity.

## 6. Prototyp

V galerii (`pnpm dev` v `src/Atlas.Web`, pak `/?gallery=1#/gallery/projector53-kanban`, „Prototyp 5.3: Kanban požadavků“). Ukázková
stránka se 17 požadavky ve třech sekcích (example.test), dva s vlastním stavem „k ověření“; nic se neukládá, žádné volání serveru.
Přepínače Úpravy, Panel stránky (zapne úzkou plochu na 1440 px), Tmavý vzhled, Obnovit ukázku a **„Scéna: AI přesouvá požadavky“**
(agent jedním voláním označí dva požadavky jako hotové a tři přesune do Rozpracováno, kolegyně mezitím přetáhne jeden sama; omezený pohyb
přepíná galerie nahoře). Kód: `src/Atlas.Web/src/components/dev/prototypes/projector-kanban` (`data.ts` s testem `data.test.ts`,
`RequirementKanban.vue`, `KanbanCard.vue`, `KanbanPrototype.vue`, `fly.ts` pro letící kopie karet); řádek požadavku a řádek Blokováno
jsou z `prototypes/projector53`.

Snímky: k1 dokument M 1440 px, k2 Kanban 1920 px (pruhy podle sekcí, sloupec „K ověření“), k3 okamžik přechodu M → K, k4/k5 otázky po
přesunu, k6 panel stránky při 1440 px (jeden sloupec), k7 bez seskupení, k8 tmavý vzhled, k9 telefon 390 px, k10 rychlé přidání,
k11/k11b/k11c balíček AI, k12 scéna s omezeným pohybem, k13 po scéně s Historií, k14a–c úzká plocha a přesun čipem stavu.

Co prototyp nedělá: V U H B na ikoně stavu, sloupec „Hotovo“ s otázkou na chybějící prerekvizity při tažení (nabídka stavu se ptá),
tažení na dotyku, rychlé přidání do sloupce slova, postranní panel aplikace (šířky 1440 px jsou bez něj; s ním začne jeden sloupec dřív),
skutečná vrstva awareness (scéna je sehraná místními daty).
