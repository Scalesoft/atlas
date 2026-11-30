# Projector 5.3 — Kanban požadavků: návrh a prototyp

Stav: **návrh k posouzení s vlastníkem** (2026-11-30). Nic z toho není v produktu; prototyp je jen ve vývojové galerii. Navazuje na
prototyp závislostí a blokací ([projector-interactions-5.3.md](projector-interactions-5.3.md)) a používá jeho řádek požadavku a řádek
„Blokováno“.

Vlastníkovo zadání: přidat do 5.3 režim Kanban pro požadavky. Bez složitostí, pěkný a rychlý na ovládání, přepínatelný jako
S / M / Bez požadavků, složený z komponent, které už máme, a s pěkným přeskládáním.

## 1. Z čeho se vychází (5.2.2)

| Co | Kde | Pro Kanban |
|---|---|---|
| Detail NONE · S · M | Posuvník v hlavičce přehledu požadavků (`OverviewLevelSlider`, úrovně `requirementLevels` v `requirementViewMode.ts`), jeden stav na stránku v tomto prohlížeči (`overviewLevel`) | Kanban je čtvrtý krok téhož posuvníku, stejné místo, stejné ukládání |
| NONE | Dekorace editoru skryjí sekce požadavků, zůstane přehled | Úroveň K skryje sekce stejně a místo nich ukáže tabuli |
| Stav požadavku | Atribut nadpisu `state`; zápis `setHeadingState` (`requirementHeadingView.ts`) | Přesun karty volá totéž |
| Nabídka stavu | `RequirementStateMenu`: řádky stavů, u „čeká na vstup“ otázka „Na koho čekáme?“ (`PartyInput`, adresář nebo text) | Klávesnicová cesta karty i otázka po přetažení do „Čeká na vstup“ |
| Blokace | Dnes stav + důvod v historii; prototyp 5.3 navrhuje řádek „Blokováno: kdo — co · od kdy“ (`BlockerLine`) | Otázka po přetažení do „Blokováno“ |
| Čipy nadpisu | `rq-chips`: strana s druhem (od / pro / kdo), termín, čeká na prerekvizity, kdo blokuje | Karta je ukazuje v kompaktní podobě |
| Tóny stavů | `--rq-tone-*` (`requirements.css`), společné všem pohledům | Rámy sloupců a ikony karet |
| Panel stránky | `WorkspaceSidePanel` (dok) — vše „vedle stránky“ ([ux-concepts](ux-concepts.md)) | Klik na kartu otevře požadavek v doku |
| Tabule nasazení / tabule | Samostatné objekty; blok „kanban“ v tabulích neexistuje | Kanban není nový objekt ani blok, jen pohled na nadpisy |

## 2. Návrh

![Kanban 1920 px](prototypes/projector-kanban/k2-kanban-1920.png)

- **Přepínač.** Posuvník Detail má čtyři kroky: **Bez · S · M · K**. K = Kanban. Klávesa K na posuvníku, šipky a klik na písmeno jako
  dnes. Volba se ukládá stejně jako dnešní úroveň (na stránku, v prohlížeči) a nikdy nemění obsah stránky. Seskupení (viz níže) je jen
  u K, ve stejné hlavičce přehledu.
- **Sloupce = stavy:** **Blokováno** (první, jako v souhrnu „co blokuje“ jako první) · **Neřešeno → Čeká na vstup → Rozpracováno →
  Hotovo**. Šipky toku jen mezi sloupci toku; blokace je výjimka, ne krok. **Netýká se** je sbalené pod tabulí (počet, rozbalit). Rám
  sloupce nese tón stavu, nadpis ikonu stavu, název a počet.
- **Karta** = nadpis požadavku: ikona stavu (to je čip stavu: otevře nabídku stavů), název, pod ním čipy nadpisu: strana s druhem,
  termín (po termínu červeně), „čeká na N“ nebo „blokuje <kdo>“, a tiše sekce stránky. Pořadí ve sloupci = pořadí ve stránce (a „Řadit“
  přehledu).
- **Přesun mění jen stav.** Tažením mezi sloupci, klávesou Alt+←/→, nebo nabídkou stavu na ikoně. Pořadí nadpisů ve stránce se nemění,
  přesun mezi sekcemi Kanban nedělá.
- **Otázky při přesunu** (stejné jako v nabídce stavu): do **Blokováno** se karta zeptá „Kdo a proč blokuje …?“ (řádek Blokováno z
  prototypu 5.3, jméno z adresáře nebo text, důvod, od kdy); do **Čeká na vstup** „Na koho čekáme?“. Otázka se otevře u karty v novém
  sloupci, Enter uloží, **Esc přesun vrátí** (karta odjede zpět).
  ![Přesun do Blokováno](prototypes/projector-kanban/k4-presun-do-blokovano.png)
  ![Přesun do Čeká na vstup](prototypes/projector-kanban/k5-presun-do-ceka-na-vstup.png)
- **Klávesnice:** Tab na kartu, ↑/↓ v rámci sloupce, ←/→ na nejbližší kartu sousedního sloupce, Alt+←/→ přesune kartu, Enter (klik na
  název) otevře požadavek v panelu stránky, ikona stavu otevře nabídku stavů (tam i V U H B, jako na čipu stavu nadpisu — v prototypu ne).
- **Rychlé přidání:** „+ Požadavek“ na konci sloupce (kromě Blokováno): napsat název, Enter; pole zůstane pro další, Esc ho zavře. Nový
  nadpis má stav sloupce a vznikne na konci sekce (seskupeno podle sekcí: sekce pruhu; jinak poslední sekce stránky).
  ![Rychlé přidání](prototypes/projector-kanban/k10-rychle-pridani.png)
- **Detail karty v panelu stránky.** Klik na název otevře požadavek v doku jako nadpis, který je ve stránce (stav, strana, závislosti,
  blokace, poznámky), s „Ukázat ve stránce (M)“. Žádný nový dialog.
  ![Panel stránky 1440 px](prototypes/projector-kanban/k6-panel-stranky-1440.png)
- **Průběh vedle názvu stránky:** „3 z 14 hotovo · 21 %“ s proužkem rozděleným podle stavů (jako pruh souhrnu, „netýká se“ se
  nepočítá). Ukazuje se na všech úrovních.

### Přeskládání a pohyb

- **M/S ↔ K:** každý požadavek odjede ze svého řádku na místo své karty (FLIP přes `data-kb-key`: měří se před změnou, po ní se karta
  posune z původního místa, `travelTiming` a `--atlas-ease-travel`). Řádek a karta se velikostí liší příliš, aby se text škáloval, proto
  jen posun a při velké změně velikosti krátké prolnutí. Rámy sloupců a nadpisy sekcí se rozplynou dovnitř. Omezený pohyb: jen prolnutí.
  ![Okamžik přechodu z M do K](prototypes/projector-kanban/k3-prechod-m-na-k.png)
- **Změna stavu** (tažení, Alt+šipka, nabídka) posune kartu do nového sloupce stejným pohybem; ostatní karty se plynule srovnají. Nová
  karta (rychlé přidání) vystoupá a rozsvítí se. Pohyb přerušený další změnou pokračuje z místa, kde je.
- **Šířky podle místa, ne obrazovky** (container query na kořeni tabule):
  - ≥ 968 px plochy: pět sloupců vedle sebe se šipkami toku;
  - 521–967 px (panel stránky otevřený, postranní panel, 1440 px s dokem): **Hotovo se sbalí pod tabuli** vedle „Netýká se“ a čtyři
    rozpracované sloupce zůstanou v jedné řadě (karty se nezalamují do druhé řady);
  - ≤ 520 px (telefon): sloupce pod sebou, prázdný sloupec je jen nadpis, přesouvá se nabídkou stavu (tažení na dotyku není).
  - Žádné vodorovné posouvání (pravidlo AGENTS.md).
  ![Telefon 390 px](prototypes/projector-kanban/k9-telefon-390.png)
- **Šířka Kanbanu:** tabule potřebuje šířku pracovní plochy, ne měřítko čtení textu (`--atlas-page-max`). Na úrovni K by se stránka
  měla rozšířit na šířku `.workspace-content` (v prototypu stage opouští sloupec galerie).

![Tmavý vzhled](prototypes/projector-kanban/k8-tmavy-1920.png)

### Změny od AI a od ostatních

Vlastníkův požadavek: změnu, kterou udělá agent (vestavěný asistent nebo klient MCP, např. Claude, Codex), musí být na tabuli vidět
stejně jako změnu kolegy. Nic se nevymýšlí znovu; Kanban použije značky, které Atlas pro spolupráci a AI už má:

| Co je vidět | Čím (existující) | Ve scéně prototypu |
|---|---|---|
| Kdo je na stránce | `CollaboratorAvatars` v záhlaví; agent je uživatel `ai:<osoba>` se jménem „<osoba> · AI (<zdroj>)“ (`LivePageWrites`), vidět jen během zápisu | Avatar Jany Novákové a agenta „Tomáš Svoboda · AI (MCP: Claude)“ vedle názvu |
| Kde pracuje | Ukazatel se jménem `CollaborationPointer` (u agenta šipka v AI přechodu a hvězdičky ve jménu), vrstva `BoardPresence`, plynulý pohyb `pointerGlide` | Ukazatel agenta jde na kartu a s ní do nového sloupce; Janin ukazatel u její karty |
| Co se změnilo | Karta na chvíli v barvě autora (`userColor`, tatáž jako jeho kurzor) s jeho jménem; u agenta záře `glow()` jako u textu, který agent píše do stránky, a kanál `ChannelBadge` („přes MCP · Claude“) | Pět karet agenta jedna po druhé, Janina karta mezi nimi |
| Kde je to zapsané | Historie stránky: verze s `IsAi`, `Channel`, `ApiToken` (`PageHistoryItem`), v seznamu slovo „AI“ a `ChannelBadge` jako v „Co se změnilo“ (`ChangeRow`) | Záložka Historie v panelu stránky: jeden záznam za hromadné volání, jeden za Janin přesun |

![AI přesouvá požadavky](prototypes/projector-kanban/k11-ai-presouva.png)
![AI a kolegyně současně](prototypes/projector-kanban/k11b-ai-a-kolegyne.png)
![Po scéně: záznamy v Historii](prototypes/projector-kanban/k13-ai-aktivita.png)

- **Hromadná změna nikdy neskočí naráz.** Volání `projector_update_requirements` přijde jako jedna aktualizace (jeden zápis Yjs, jedna
  verze v historii), ale Kanban ji vezme do pohledu po jednom požadavku s rozestupem (3 × `--atlas-motion-slow`), stejně jako
  `live/agentReveal.ts` vpisuje text agenta slovo po slově. Každou kartu je vidět odjet a sloupce rostou a ubývají s ní. Návrh limitu: prvních
  osm jednotlivě (jako `.atlas-stagger`), zbytek najednou s jedním souhrnem „+ dalších 77“, aby velká změna netrvala minutu.
- **Souběžná změna člověka** přijde svou cestou a hraje se hned; běžící přesun pokračuje z místa, kde je.
- **Omezený pohyb:** karty se jen prolnou na novém místě ve stejném pořadí, ukazatele se přemístí bez klouzání (`pointerGlide` to dělá
  sám), záře zůstane jen jako barva.
  ![Omezený pohyb](prototypes/projector-kanban/k12-ai-omezeny-pohyb.png)

**Jak to sedí na skutečnou vrstvu spolupráce:**

1. **Zápis agenta.** MCP (`projector_update_requirements`, `projector_update_requirement`, `projector_move_requirement`) i asistent zapisují
   do živé stránky přes `LivePageWrites`: agent se ukáže v awareness Yjs jako `ai:<osoba>` se jménem „… · AI (MCP: <token>)“ nebo
   „… · AI (Asistent)“, aktualizace přijde od klienta jeho přítomnosti a po zápisu je jeho kurzor tam, kde psal. Server už to dělá pro
   každou stránku; Kanban nic nového na serveru nepotřebuje.
2. **Kdo změnil kterou kartu.** Kanban porovná atributy nadpisů (`state`) před vzdálenou transakcí a po ní (cizí změnu už Projector
   rozpozná: `isRemote` v `projector/remoteChange.ts`, meta synchronizace Yjs) a autora vezme z awareness podle klienta aktualizace, jak
   to dělá `live/agentReveal.ts` pro text agenta.
3. **Ukazatel v Kanbanu.** Ukazatel stránky (`live/collaborationPointer.ts`) posílá souřadnice v rozvržení odesílatele; každý čtenář má
   ale jinou úroveň a šířku. Na úrovni K se proto ukazatel kotví ke kartě: k nadpisu, ve kterém má člověk nebo agent kurzor, a při tažení
   ke kartě a cílovému sloupci (malé pole v awareness, např. `kanbanDrag: { heading, state }`). To je jediná nová věc ve vrstvě
   spolupráce a jen v prohlížeči.
4. **Historie.** Revize nese autora (osobu za agentem), `IsAi`, kanál a token; záložka Historie panelu stránky a „Co se změnilo“ je už
   ukazují. Historie požadavku (`requirementHistory.ts`) dál zapisuje řádky změn stavu.

## 3. Varianty a doporučení

| Otázka | Varianty | Doporučení |
|---|---|---|
| Kde je přepínač | **A:** čtvrtý krok posuvníku Detail (Bez · S · M · K). **B:** OptionPills „Dokument · Kanban“ vedle posuvníku; v Kanbanu by posuvník řídil hustotu karet (S jen názvy, M s čipy) | **A.** Přesně podle zadání, jedno místo, žádný nový prvek, ukládání zdarma. Cena: posuvník je dnes „méně → více jednoho“; K na jeho konci čteme jako „nejvíc struktury“. B je čistší sémanticky, ale je to druhý ovládací prvek a NONE v Kanbanu nedává smysl |
| Sloupce | Pět stavů + Netýká se sbalené (prototyp) / šest sloupců / Blokováno jako příznak karty bez sloupce | Pět + sbalené. Blokováno jako sloupec, protože přesun do něj je ta nejčastější PM akce a ptá se kdo |
| Pruhy (swimlanes) | Bez (výchozí) / podle sekcí stránky (moduly) / podle strany | **Bez seskupení jako výchozí**, sekce a strana volitelně v „Seskupit“. Bez pruhů je tabule nejkratší a nejrychlejší; sekce je na kartě. Pruhy podle sekcí pomáhají u velkých nasazení (85 požadavků), podle strany odpoví „na koho čekáme“ |
| Úzká plocha | Hotovo sbalit pod tabuli (prototyp) / zalomit sloupce do dalších řad / vodorovné posouvání | Sbalit Hotovo: rozpracovaná práce zůstane jako tabule. Zalomení dává 4 + 1 nebo 3 + 2 a Hotovo vlevo dole; posouvání zakazuje AGENTS.md |
| Detail karty | Panel stránky (dok) / rozbalení karty na místě / popover | Panel stránky: jediné místo „vedle stránky“, stejný obsah jako nadpis |

![Seskupení podle sekcí](prototypes/projector-kanban/k7-po-sekcich-1920.png)

## 4. Data, editor, server

- **Datový model: beze změny.** Kanban čte nadpisy požadavků (to, co dnes sbírá `collect` přehledu požadavků) a přesun zapíše stav
  nadpisu `setHeadingState`. Rychlé přidání vloží nadpis požadavku jako dnešní „/Požadavek“. Žádná migrace, žádný nový blok.
- **Web (Atlas.Web, `projector/`):** úroveň `kanban` v `requirementLevels`; `requirementViewMode` ji pro dokument bere jako NONE (sekce
  skryté dekoracemi, nic se v dokumentu nemění); karta přehledu na úrovni K vykreslí tabuli (komponenta Kanbanu nad položkami přehledu,
  karta = čipy z `rq-chips`, nabídka `RequirementStateMenu`). Posuvník potřebuje víc místa pro čtyři kroky (prototyp: 12rem místo 9,5rem)
  a nový popisek `t.levels.kanban` („K · kanban“). Volba „Seskupit“ patří do `RequirementViewPrefs` vedle Řadit, Stav a Kdo.
- **Editor (`@atlas/markdown`): nic.** Nový uzel, schéma ani manifest nejsou potřeba; čtecí pohled stránky (bez editoru) dostane totéž
  přes `readCard` přehledu.
- **Server a MCP: nic.** Index Projectoru zná stavy; nástroje `projector_update_requirement` dál mění stav.
- **Blokace:** otázka „kdo blokuje“ předpokládá řádek Blokováno z návrhu 5.3 (rozhodnutí R1–R7 v
  [projector-interactions-5.3.md](projector-interactions-5.3.md)). Bez něj by se ptala jen na důvod, jako dnešní „Blokuje…“.

## 5. Rozhodnutí pro vlastníka

1. **Přepínač A nebo B** (K na posuvníku, nebo „Dokument · Kanban“ vedle něj). Doporučeno A.
2. **Pořadí sloupců:** Blokováno první (doporučeno, jako souhrn), nebo mezi Čeká na vstup a Rozpracováno, nebo na konci?
3. **Výchozí seskupení:** bez (doporučeno), podle sekcí, nebo si pamatovat per stránka?
4. **Úzká plocha:** sbalit Hotovo (doporučeno), nebo zalamovat?
5. **Esc po přesunu do Blokováno vrací přesun.** Nebo nechat „blokováno“ s prázdným „kdo blokuje?“?
6. **Rychlé přidání do Čeká na vstup:** ptát se hned na stranu (jako přesun), nebo ne (prototyp: neptá se)?
7. **Šířka stránky na K:** rozšířit na celou pracovní plochu (doporučeno), nebo zůstat v rámu stránky a sbalovat dřív?
8. **Tabule nasazení** (napříč stránkami) má vlastní pohled; má i ona dostat K se stejnými sloupci? Navrhujeme až po 5.3.
9. **Hromadná změna agenta:** po jednom s rozestupem a limitem osmi, zbytek najednou se souhrnem (doporučeno)? Jak dlouho drží jméno
   na kartě (prototyp: 3,2 s, dvakrát `FEEDBACK_HOLD_MS`)?
10. **Ukazatel ve stránce na K** kotvit ke kartě přes awareness (doporučeno), nebo na K ukazatele neukazovat, jen avatary a jména na kartách?

Mimo rozsah (záměrně): ruční pořadí karet ve sloupci (pořadí je stránka), přesun mezi sekcemi tažením, WIP limity, vlastní sloupce
podle vlastních slov stavu (`stateLabel` se počítá do svého stavu).

## 6. Prototyp

V galerii (`pnpm dev` v `src/Atlas.Web`, pak `/?gallery=1#/gallery/projector53-kanban`, „Prototyp 5.3: Kanban požadavků“). Ukázková
stránka s 15 požadavky ve třech sekcích (example.test), nic se neukládá, žádné volání serveru. Přepínače Úpravy, Panel stránky, Tmavý
vzhled, Obnovit ukázku a **„Scéna: AI přesouvá požadavky“** (agent jedním voláním označí dva požadavky jako hotové a tři přesune do
Rozpracováno, kolegyně mezitím přesune jeden sama; omezený pohyb přepíná galerie nahoře). Kód: `src/Atlas.Web/src/components/dev/prototypes/projector-kanban` (`data.ts` s testem `data.test.ts`,
`RequirementKanban.vue`, `KanbanCard.vue`, `KanbanPrototype.vue`); řádek požadavku a řádek Blokováno jsou z `prototypes/projector53`.

Snímky: k1 dokument M 1440 px, k2 Kanban 1920 px, k3 okamžik přechodu M → K, k4/k5 otázky po přesunu, k6 panel stránky při 1440 px,
k7 pruhy podle sekcí, k8 tmavý vzhled, k9 telefon 390 px, k10 rychlé přidání, k11/k11b scéna AI, k12 scéna s omezeným pohybem,
k13 po scéně s Historií.

Co prototyp nedělá: V U H B na ikoně stavu, sloupec „Hotovo“ s otázkou na chybějící prerekvizity při tažení (nabídka stavu se ptá),
tažení na dotyku, postranní panel aplikace (šířky 1440 px jsou bez něj; s ním platí pásmo 521–967 px dřív).
