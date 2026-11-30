# Atlas 5.3 — plán a specifikace: Lidé a znalosti

Stav: **návrh k posouzení vlastníkem** (2026-11-30). Nic není postavené; otázky v § 9.

Kódové jméno: zatím žádné (podle pravidla: dvě slova na stejné písmeno, druhé ovoce, další písmeno po 5.2).

Prototyp: [prototypes/skills-5.3.html](prototypes/skills-5.3.html) (jeden soubor, otevřít v prohlížeči; lišta nahoře přepíná
světlý/tmavý režim, AI zapnutou/vypnutou a omezený pohyb; `#map`, `#matrix`, `#dir`, `#entry`, `#ai` otevřou přímo daný stav).
Screenshoty dnešního stavu a prototypu jsou v [prototypes/skills-5.3/](prototypes/skills-5.3/).

## 0. Cíl verze

Mapa znalostí z 5.1 ([skills-design.md](skills-design.md)) má dobrý datový základ (téma = štítek, aliasy, sloučení, vazby,
hodnocení s anonymitou), ale tři věci jsou slabé:

1. **Vizualizace** je dekorativní graf, se kterým se nedá pracovat.
2. **Zápis znalostí** je zvláštní a pomalý: jedno téma na jedno otevření panelu.
3. **Hledání „Kdo umí…“** je schované v hledání adresáře kontaktů a bez AI umí jen jedno téma.

5.3 z Mapy znalostí dělá obrazovku, kde se lidé **hledají, porovnávají a doplňují**: kategorie témat (barevné shluky), tři pohledy
(Mapa, Matice, Adresář) nad jedním hledáním „Kdo umí…“, které funguje s AI i bez ní, a rychlý hromadný zápis z klávesnice.

Minimalisticky jako 5.1: model hodnocení, anonymita, aliasy, sloučení a vazby zůstávají. Nová je jedna malá tabulka (kategorie),
jeden sloupec štítku, jeden endpoint hledání lidí a úprava stávajících obrazovek a nástrojů.

## 1. Dnešní stav — co je nešikovné

Prozkoumáno na lokální instanci 5.3.0-dev (`/api/setup/status` hlásil `5.3.0-dev+7ae7c5d42`), 15 lidí a 40 témat, 305 hodnocení.

| # | Kde | Co je špatně | Screenshot |
|---|---|---|---|
| 1 | Knihovna → Kontakty → Adresář | Adresář je seznam karet kontaktů bez jediné informace o znalostech; „Kdo umí…“ je jen placeholder hledání. Na znalosti se nedá narazit, dokud člověk neví, co hledat. | [01](prototypes/skills-5.3/01-kontakty-adresar.png) |
| 2 | Hledání tématu v Adresáři (`SkillExperts`) | Karty lidí jsou úzké a nesourodé: e-mail se láme („example.tes t“), „Pracuje s tím“ se láme do dvou řádků, karty mají různou výšku. Výsledek je jen pro **jedno** téma; „C# a PostgreSQL“ nejde. Nefiltruje se úrovní, organizací ani oddělením. Rozložení úrovní je malý sloupcový graf bez popisu, co znamená. | [02](prototypes/skills-5.3/02-kdo-umi-tema.png) |
| 3 | Mapa znalostí (`SkillGraph`, ECharts force) | Popisky se překrývají („Analýza požadavků“ přes „Informované souhlasy“), graf přetéká rámeček (uzly za okrajem), všechna témata mají jednu fialovou barvu, nejsou žádné shluky. Lidé i témata jsou uzly téže váhy, takže graf neodpovídá na žádnou otázku („kdo umí X“, „kde chybí expert“). | [04](prototypes/skills-5.3/04-mapa-znalosti-graf.png) |
| 4 | Graf se stovkami témat (galerie „Stovky témat“) | Při 60 tématech je to klubko; nejde přečíst nic. | [10](prototypes/skills-5.3/10-galerie-stovky-temat-graf.png) |
| 5 | Seznam místo grafu | Použitelný, ale dlouhý seznam bez řazení a seskupení; pod posledním řádkem zůstává velká prázdná plocha (rezervovaná výška řádků `content-visibility`). | [05](prototypes/skills-5.3/05-mapa-znalosti-seznam.png) |
| 6 | Osoba v doku | Nejlepší místo dnes: pruhy podle širšího tématu. Ale „shluky“ jsou jen podle `part_of` (.NET, Zdravotnická dokumentace, Řízení projektů) a zbytek je „Další“; malý radiální graf nad pruhy opakuje totéž hůř. | [06](prototypes/skills-5.3/06-osoba-v-doku.png) |
| 7 | Ohodnotit (`SkillRatePanel`) | Popover přes kartu i přes dok, ořízne se dole (viditelnost a poznámka jsou mimo obraz). Jedno téma na jedno uložení. Témata, která už mám, jsou čipy nahoře a teprve klik je vyplní do pole. Po otevření z tématu, které jsem ohodnotil/a 5, je předvybraná úroveň 3 (vypadá to, že se změní). | [07](prototypes/skills-5.3/07-ohodnotit-panel.png) |
| 8 | Našeptávač tématu (`TopicField`) | Funguje dobře (alias, existující první, „Nové téma“ poslední) — **ponechat**, jen rozšířit o víc témat najednou. | [08](prototypes/skills-5.3/08-ohodnotit-naseptavac.png) |
| 9 | Hledání větou | „hledám někoho, kdo umí informované souhlasy“ dnes najde téma (podobnost), ale nic dalšího z věty (kontext, úroveň, role) a uživatel nevidí, čemu systém rozuměl. | (stejné jako 02) |
| 10 | AI | `atlas_find_experts` a asistent umí odpovědět, ale v Kontaktech není žádné místo, kde se zeptat; a kdo má AI vypnutou, nemá náhradu kromě hledání jednoho tématu. | — |

Shrnutí: data jsou v pořádku, chybí **kategorie** (osa, podle které se znalosti dají barevně a smysluplně seskupit), **obrazovka**
(dnes třetí přepínač uvnitř Kontaktů) a **rychlý zápis**.

## 2. Model kategorií

### 2.1 Varianty

| Varianta | Jak | Pro | Proti |
|---|---|---|---|
| A. Kategorie odvozená jen z vazeb | Kořenová témata „Technologie“, „Obor“… jako štítky, ostatní `part_of` k nim | žádná změna schématu | kořeny jsou štítky, které se nabízejí stránkám i hodnocení („umím Technologie 4“); kategorie bez barvy a pořadí; každé nové téma potřebuje vazbu, jinak „Nezařazeno“ |
| **B. Kategorie na tématu + dědění po vazbě (doporučeno)** | Malý číselník `TopicCategory`, štítek má nepovinné `CategoryId`; téma bez kategorie ji **dědí** po `part_of` (C# → .NET → Technologie) | kategorie má jméno, barvu, ikonu, pořadí; ruční přiřazení jen u kořenů (desítky, ne stovky); nic se nepřidává do štítků | jedna migrace a malá správa kategorií |
| C. Víc kategorií na téma (M:N) | `TagCategory(TagId, CategoryId)` | téma může být „Obor“ i „Produkt“ | barevné shluky přestanou být jednoznačné; složitější filtry; pro začátek zbytečné |

### 2.2 Doporučení (B)

```sql
CREATE TABLE "TopicCategory" (
  "Id" uuid PRIMARY KEY, "Name" varchar(48) NOT NULL,           -- inline Markdown, unikátní složený klíč
  "Tone" text NOT NULL,                                          -- token barvy: tech | domain | process | product | comm | slate …
  "Icon" text NULL, "Order" int NOT NULL, "CreatedAt" timestamptz NOT NULL, "CreatedById" uuid NOT NULL
);
ALTER TABLE "Tag" ADD COLUMN "CategoryId" uuid NULL REFERENCES "TopicCategory"("Id") ON DELETE SET NULL;
```

- **Výchozí kategorie** vloží migrace (rychlá data, žádný převod): Technologie · Obor a legislativa · Procesy a řízení ·
  Produkty a systémy · Komunikace a jazyky. „Nezařazeno“ není řádek, je to `NULL` bez zděděné kategorie.
- **Efektivní kategorie** = vlastní, jinak první kategorie po řetězu `part_of` (rekurzivní CTE, hloubka ≤ 6, cykly vazby
  `part_of` už zakazuje 5.1). Počítá se v SQL při čtení; neukládá se, takže přesun tématu pod jiné širší téma ji změní sám.
- **Barvy** jsou nové tokeny `--cat-*` (světlý i tmavý, ověřené na kontrast textu v čipu) v `styles/refresh.css`; kategorie nese
  jen jméno tokenu, ne hex.
- **Kdo kategorie mění:** číselník (jméno, barva, pořadí) spravuje správce wiki v Nastavení → Znalosti; **zařadit téma** smí každý
  přihlášený jako sloučení a vazby (komunitní údržba), se záznamem v auditu `/api/v1` a toastem „Zpět“ na webu.
- **AI pomoc (volitelná):** návrh kategorie pro nezařazená témata podle stránek se štítkem a podobných témat (embedding z indexu AI,
  jako „fáze 2“ v 5.1 § 3); jen návrh s tlačítkem Použít, nikdy sám.
- **Štítky stránek** kategorii zatím nezobrazují (jen Mapa znalostí). Otázka § 9.

**Cena:** 1 migrace (tabulka + sloupec + 5 řádků), test migrace nad existujícími štítky (nic se nezmění, kategorie `NULL`);
`TopicCategory` přidat do zálohy (`InstallationModules`, plain tabulka vedle `Tag`, `TagAlias`, `TagRelation`); obnova starší zálohy
bez tabulky = žádné kategorie. Žádný background job. Sloučení témat B → A: A si nechá svou kategorii, a když žádnou nemá, převezme B.

## 3. Obrazovka „Lidé a znalosti“

### 3.1 Kde žije

Dnes: Knihovna → Kontakty → přepínač Adresář / Celá wiki / Mapa znalostí. Vlastník v 5.1 odmítl samostatnou obrazovku („moc to
tam cpeš“); 5.3 ji ale potřebuje, protože hledání s fasetami, mapa a matice se do třetího přepínače nevejdou.

Návrh: záložka **Kontakty** v Knihovně se přejmenuje na **Lidé a znalosti** a dostane čtyři pohledy (`OptionPills`, jedna trasa
`#/library/people?view=…&q=…`): **Kdo umí…** (výchozí) · **Mapa** · **Matice** · **Adresář**. „Celá wiki“ (kontakty ze stránek)
zůstane jako filtr Adresáře. Volitelně položka v postranním panelu (otázka § 9). Kontakty jako entita se nemění.

Detail osoby a tématu je vždy **dok** (`WorkspaceSidePanel`), ne popover a ne nová stránka: klik na člověka kdekoli (výsledek,
bublina, buňka matice, karta adresáře) otevře týž panel osoby, klik na téma panel tématu.

### 3.2 Kdo umí… (hledání; [p1](prototypes/skills-5.3/p1-kdo-umi-uvod.png), [p2](prototypes/skills-5.3/p2-kdo-umi-bez-ai.png), [p3](prototypes/skills-5.3/p3-kdo-umi-ai.png), [p4](prototypes/skills-5.3/p4-vice-temat-porovnani.png))

- Jedno velké pole (`SearchField`, `/` do něj skočí) s přepínačem **Hledat / Zeptat se AI** jako ve společném hledání (Ctrl+K).
  Kdo má AI vypnutou (politika uživatele nebo instalace), má „Zeptat se AI“ zakázané s vysvětlením; hledání funguje stejně.
- **Bez AI rozumí větě:** z textu vytáhne témata (název, alias, složený klíč a kmen slova: „informovaných souhlasech“ →
  Informované souhlasy), **kontext** (organizace, prostor, štítek — řadí, nefiltruje, jako 5.1 § 5), **roli** (funkce kontaktu)
  a **úroveň** („expert“, „odborník“ → 4+). Pod polem řádek **Rozumím:** s čipy, které jde odebrat — uživatel vidí, co se hledá.
  Neznámé slovo nabídne „Možná:“ podobná témata (trigram).
- **Víc témat:** „C# a PostgreSQL“ → přepínač Kterékoli / Všechna. Téma zahrnuje užší témata (`part_of`, „přes C#“);
  „Rozšířit o“ nabídne širší, užší a související témata jedním klikem.
- **Fasety** vlevo (pod 820 px místa pod výsledky): Úroveň aspoň 1–5, Kategorie (barevné tečky, počty), Organizace, Oddělení.
- **Výsledek = řádek člověka** (`SettingsList` řádky, žádné úzké karty): avatar, jméno, funkce · organizace · oddělení, „v kontextu
  Orion“, pro každé nalezené téma čip v barvě kategorie + tečky + úroveň slovy, a řádek **proč**: vlastní odhad, „potvrdili nejméně
  3 kolegové“ (pásma z 5.1 beze změny), podepsané doporučení, poznámka „jak“, počet stránek, stáří hodnocení („hodnoceno před 2
  lety“). Řazení: úroveň (výchozí), nejčerstvější, jméno. Šipky mezi řádky, Enter otevře dok, první výsledek předvybraný.
- **Porovnat:** zaškrtnutí řádků (`BulkSelectBar`) → „Porovnat v matici“.
- **AI odpověď** (Zeptat se, Enter): nad výsledky karta odpovědi — podklady (lidé, stránky) hned, pak 2–3 věty s čísly zdrojů
  („Na Informované souhlasy v kontextu Orion se obraťte hlavně na Tomáše Koláře (konzultant) – konfiguračně, Orion¹ …“). Odpověď
  skládá asistent přes `atlas_find_experts`; lidé pod ní jsou tytéž řádky jako bez AI, takže odpověď jde vždy ověřit.
- **Prázdné pole** ukáže přehled: nejčastější témata, **kde chybí experti** (hodně stránek, nejvýš jeden člověk na 4–5), nově
  zapsané znalosti, a příklady dotazů.

### 3.3 Mapa ([p5](prototypes/skills-5.3/p5-mapa.png), [p7](prototypes/skills-5.3/p7-mapa-tema-detail.png), [p8](prototypes/skills-5.3/p8-mapa-pokryti.png), [p14](prototypes/skills-5.3/p14-mapa-tmavy.png))

Místo force grafu **shluky bublin** (circle packing): každá kategorie je barevný ostrov, v něm bubliny témat. Velikost = počet lidí,
sytost = průměrná úroveň, popisek uvnitř, když se vejde. Nic se nepřekrývá a vše se vejde do rámečku (rozložení se počítá deterministicky
a přizpůsobí se šířce kontejneru).

- **Pracovat s ní:** klik na kategorii (nebo legendu) ji přiblíží (animace `viewBox`, Esc zpět), klik na téma otevře dok tématu,
  najetí ukáže tooltip (lidé, průměr, kolik na 4–5 a nejlepší tři jména), Tab/šipky procházejí témata.
- **Filtry:** zvýraznit téma (i alias), organizace, minimální úroveň, **zvýraznit člověka** (jeho témata dostanou prstenec a číslo
  úrovně — „co umí Pavel ve srovnání s firmou“).
- **Barva: kategorie / pokrytí.** Pokrytí barví témata podle počtu expertů (2+ / jen 1 / nikdo na 4–5) — mapa rizik „co když odejde“.
  Barva nikdy nenese informaci sama: legenda a značka „!“ u rizikových.
- **Seznam** je týž obsah po kategoriích (čipy s počty); pod 640 px místa (telefon, úzký dok) jen seznam.
- Stovky témat: v přehledu bubliny bez popisku (popisek při přiblížení); nad ~150 témat ukáže kategorie jen jejich nejznámějších 30
  a „+N“ vede do Seznamu. Výkon: SVG s jednou vrstvou na ostrov, žádná fyzikální simulace.
- **Knihovna:** vlastní SVG + `d3-hierarchy` `pack()` (2 kB), nebo ECharts `custom` series. ECharts už máme dynamicky načtený;
  rozhodnutí při stavbě podle velikosti balíčku (bundle budget). Prototyp má vlastní jednoduchý algoritmus.

### 3.4 Matice ([p9](prototypes/skills-5.3/p9-matice.png))

Lidé × témata vybraných kategorií, buňka = úroveň (číslo + sytost barvy kategorie), záhlaví kategorií nad tématy, klik na téma řadí
lidi, klik na buňku nebo jméno otevře osobu. Spodní řádek **Experti (4–5)** se značkou u 0 a 1. Zdroj lidí: všichni / organizace /
**vybraní k porovnání** (z hledání nebo „Porovnat se mnou“ v doku osoby). Tabulka má vlastní posuvník a pevný první sloupec;
stránka sama vodorovně nikdy nescrolluje. Na telefonu Matice není (jen Kdo umí, Mapa-seznam, Adresář).

Úrovně v buňkách respektují anonymitu 5.1: buňka ukáže jen číslo, které čtenář smí vidět (sdílený vlastní odhad nebo souhrn nad prahem).

### 3.5 Adresář

Mřížka karet lidí: avatar, jméno, funkce, organizace, **otisk znalostí** (tenký pruh poměru kategorií) a 5 nejlepších témat;
hledání podle jména, funkce, organizace, oddělení. Úpravy kontaktu, Koš a Možné duplicity zůstávají jako dnes (`ContactDirectory`).

### 3.6 Dok osoby ([p13](prototypes/skills-5.3/p13-osoba.png))

Karta kontaktu, **Ohodnotit** / **Upravit moje znalosti**, **Porovnat se mnou**, otisk znalostí, pak pruhy po **kategoriích**
(ne „Další“): téma, úroveň slovy, poznámka, „potvrdilo 5+“, stáří. U sebe „Z vaší práce“ (návrhy z 5.1). Malý radiální graf
osoby (dnes nad pruhy) odpadá — pruhy po kategoriích říkají totéž čitelněji.

### 3.7 Dok tématu ([p7](prototypes/skills-5.3/p7-mapa-tema-detail.png))

Čip tématu, „Také:“ aliasy, **Kategorie** (výběr; u zděděné „Technologie – zděděno z .NET“; u nezařazeného návrh AI),
rozložení úrovní jako jeden vodorovný pruh s popisem, **Umíte to?** — pět tlačítek, jedno kliknutí zapíše vlastní úroveň (toast
„Zpět“), seznam lidí, vazby (je součástí / části / souvisí, přidání jako dnes), stránky k tématu, Sloučit („Možná totéž“).
Nahrazuje dnešní `SkillExperts` nad adresářem.

## 4. Zápis znalostí ([p12](prototypes/skills-5.3/p12-moje-znalosti-hromadne.png), [p18](prototypes/skills-5.3/p18-hodnotit-kolegu.png))

**Moje znalosti** (tlačítko v hlavičce obrazovky, v doku osoby a v profilu) a **Ohodnotit** u kolegy otevřou v doku jeden editor
seznamu (nahrazuje popover `SkillRatePanel`):

- **Pole „Přidat téma…“** = dnešní `TopicField` (existující téma a alias první, „Nové téma“ poslední), navíc: **víc najednou**
  („C# 4, Docker 3, Scrum“, i vložení víc řádků ze schránky), číslo za tématem nastaví úroveň, Enter přidá.
- **Návrhy jedním klikem:** Z vaší práce (5.1), **časté ve vašem oddělení**, **souvisí s tím, co umíte** (vazby).
- **Řádky po kategoriích**, jeden řádek na téma: název, pět tlačítek úrovně (radiogroup; klávesy **1–5**, ←/→), odebrat.
  Aktivní řádek rozbalí popis úrovně („Do hloubky – řeším složité případy, ptají se mě“), poznámku „jak“ (inline Markdown) a
  viditelnost (moje: Všichni / Jen já; kolega: Anonymně / S mým jménem / Jen já). Ostatní řádky jsou jednořádkové.
- **Klávesnice:** ↑/↓ řádky, 1–5 úroveň, Del odebrat (znovu Del vrátí), Ctrl+Enter uložit, Esc zavře (s dotazem při neuložených změnách).
- **Aktuálnost:** znalosti hodnocené před víc než rokem mají štítek stáří a nahoře „Platí stále? Potvrdit vše“ (obnoví datum bez
  změny úrovně). Hledání pak umí řadit podle čerstvosti a „hodnoceno před 2 lety“ je vidět u výsledku.
- **Uložení výslovně** („Uložit 3 změny“, Zahodit) jedním požadavkem; toast se „Zpět“. Řádek bez zvolené úrovně se neuloží
  a říká „Zvolte úroveň 1–5“.
- **Kolega:** u řádků je vidět souhrn, který smím vidět („souhrn 4/5“); po kliku Ohodnotit u tématu je ten řádek aktivní
  a stačí stisknout číslo.
- Rychlé zápisy, které už existují, zůstávají: **Umíte to?** v doku tématu (jeden klik), čip osoby ve stránce → Ctrl+. → **Umí…**
  (otevře tentýž editor), MCP `atlas_rate_skill`.
- **Škála** zůstává 1–5, ale každá úroveň má konkrétní popis (tooltip, rozbalovací „Co znamenají úrovně“): 1 vím, o co jde ·
  2 používám, občas se ptám · 3 běžnou práci zvládnu sám/sama · 4 řeším složité případy, ptají se mě · 5 učím ostatní, jsem garant.

## 5. Server a API

| Změna | Kde | Poznámka |
|---|---|---|
| Kategorie | `TopicCategory`, `Tag.CategoryId`; `GET/POST/PUT/DELETE /skills/categories` (správa jen WikiAdmin), `PUT /skills/topics/{id}/category` | efektivní kategorie v `TopicView`, `TopicRef`, `SkillNode`, `SkillView.Group` → `Category` |
| Hledání lidí | nový `GET /skills/people?q&topics&match=any|all&minLevel&category&organization&department&role&context&sort&page` | vrací lidi s nalezenými tématy (včetně „přes“), proč, kontext, **fasety s počty** a **co pochopil** z `q` (témata, kontext, role, úroveň). Rozbor věty běží na serveru (stejný pro web, MCP i API): stop-slova cs/en, kmen, aliasy, `unaccent` + `pg_trgm`. Bez AI. |
| Mapa | `GET /skills/graph` → `GET /skills/map?organization&minLevel&spaceId` | témata se souhrnem: počet lidí, průměr, počet na 4–5, kategorie; bez hran lidí. Graf kdo–co z 5.1 zůstane pro MCP (`atlas_get_skill_graph`) |
| Matice | `GET /skills/matrix?category&contacts[]&organization` | buňky jen s čísly, která čtenář smí vidět (stejný SQL souhrn jako 5.1 § 2.3) |
| Hromadný zápis | `PUT /contacts/{id}/skills/batch` `[{topic, level|null, note, visibility, confirm}]` | jedna transakce; `confirm` jen obnoví `UpdatedAt`; stávající `PUT /contacts/{id}/skills` zůstává |
| Přehled | `GET /skills/insights` | nejčastější témata, kde chybí experti, nově zapsané (jen viditelné) |
| AI odpověď | Zeptat se v „Kdo umí…“ jde přes existující asistenta (Ctrl+K „Zeptat se“) se zúženou sadou nástrojů (`atlas_find_experts`, `atlas_get_skills`) a citacemi lidí | žádný nový model ani endpoint mimo asistenta; respektuje politiku AI uživatele a vyloučení prostorů |

**Anonymita beze změny:** pásma 3–4 / 5–9 / … a práh K = 3 platí ve všech nových odpovědích (hledání, mapa, matice, přehled).
Matice a „zvýraznit člověka“ ukazují jen čísla, která už dnes vidí dok osoby; nová místa nesmí umožnit dopočítání (test: stejný
čtenář, stejná data → stejná čísla v doku, matici i mapě).

**Výkon:** hledání a mapa v jednom SQL nad `SkillRating` + `Tag` + CTE kategorií; index `IX_SkillRating_Tag` stačí; pro fasety
agregace nad výsledkem. Cíl < 150 ms pro 300 lidí × 1 000 témat (zátěžová data z galerie „Stovky témat“).

## 6. MCP a AI

| Nástroj | Změna |
|---|---|
| `atlas_find_experts` | navíc `topics[]` (víc témat, `match`), `minLevel`, `category`, `department`; výstup s kategorií, stářím hodnocení a „přes“; `topic` zůstává (zpětná kompatibilita) |
| `atlas_get_skill_graph` | výstup seskupený po kategoriích, u témat počet na 4–5 (AI pak umí „kde chybí experti“) |
| `atlas_rate_skill` | volitelně `items[]` pro víc témat najednou (stejné jako batch endpoint) |
| **nový** `atlas_set_topic_category` (zápis) | zařadí téma (nebo víc témat) do kategorie; AI může na pokyn uživatele „roztřídit nezařazená témata“ (návrh → potvrzení) |
| `atlas_list_topic_categories` | **ne** jako nástroj: kategorie vrací `atlas_get_skill_graph` (rozpočet nástrojů asistenta, viz 5.2.2 MaxTools) |

## 7. Komponenty (AGENTS.md, ux-concepts.md)

| Potřeba | Komponenta | Nová? |
|---|---|---|
| Přepínač pohledů | `OptionPills` | ne |
| Pole Kdo umí…, režim Hledat/Zeptat se | `SearchField`, `useSearchKeys`; přepínač režimu jako ve společném hledání | ne |
| Fasety | `FilterMenu` (úzké místo), sloupec zaškrtávacích řádků (široké) | malé rozšíření |
| Řádek člověka | `SettingsList` + `SettingsListRow`, `SubjectAvatar`, `SkillLevelDots` | ne |
| Výběr k porovnání | `BulkSelectBar` + `useBulkSelection` | ne |
| Detail osoby / tématu | `WorkspaceSidePanel` (dok), `SkillBars` po kategoriích | úprava |
| Editor znalostí | `TopicField` (víc témat), řádek úrovně = radiogroup jako `OptionPills` | **nový `SkillListEditor`**: nahrazuje `SkillRatePanel` (popover), protože seznam s klávesnicí a hromadným uložením je jiná odpovědnost než výběr jednoho tématu; galerie ukáže oba stavy (já / kolega) |
| Mapa shluků | — | **nový `SkillMap`**: nahrazuje `SkillGraph`; force graf odpadá (galerie: proč) |
| Matice | `ui/table` | **nový `SkillMatrix`** (tabulka s pevným sloupcem a řazením; jinde v Atlasu není) |
| Otisk znalostí | — | malý soukromý pomocník v `SkillBars` |
| AI odpověď | karta odpovědi společného hledání (citace, podklady) | znovupoužít |
| Barvy kategorií | tokeny `--cat-*` v `refresh.css` | nové tokeny |

Pravidla: všechny texty témat a kategorií jsou inline Markdown (projekce na prostý text pro hledání a `title`); hover jen barva
a stín (bubliny: obrys a stín, žádné zvětšení); fokus 2 px; pohyb jen tokeny (přiblížení mapy `--atlas-motion-slow`, při omezeném
pohybu bez animace `viewBox`); `@container workspace-content` pro fasety, řádky a mapu/seznam; ověřit 1280–3440 px, 390 px,
s dokem i bez, tmavý režim.

## 8. Migrace, záloha, testy

- **Migrace** (jedna, nová): `TopicCategory` + `Tag.CategoryId` + 5 výchozích kategorií. Test (`FluentMigrationTests`) nad
  existujícími štítky, aliasy, vazbami a hodnoceními: nic se nezmění, kategorie `NULL`, efektivní kategorie „Nezařazeno“.
- **Žádný background job**: kategorie se nepřevádí; první zařazení kořenů udělá správce nebo AI návrh.
- **Záloha:** `TopicCategory` do `InstallationModules` (plain), formát zálohy beze změny verze (nová tabulka je volitelná při obnově).
- **Testy** (každý s důvodem): server — rozbor věty (3 věty cs: téma + kontext, víc témat, úroveň slovem), efektivní kategorie
  po řetězu `part_of`, anonymita v matici a mapě (stejná čísla jako dok), batch zápis v jedné transakci; web — `SkillListEditor`
  klávesnice (1–5, Del, Ctrl+Enter), parsování „C# 4, Docker 3“, `SkillMap` deterministické rozložení bez překryvu;
  prohlížeč — jeden průchod: hledat → otevřít osobu → ohodnotit → uložit.

## 9. Otázky pro vlastníka

1. **Samostatná obrazovka?** V 5.1 ne („moc to tam cpeš“). Návrh: přejmenovat záložku Knihovna → Kontakty na **Lidé a znalosti**
   se čtyřmi pohledy, bez nové položky v postranním panelu. Stačí to, nebo chcete položku v panelu (jako Knihovna)?
2. **Kategorie:** souhlasíte s variantou B (kategorie na tématu, dědění po „je součástí“)? A s pěti výchozími kategoriemi
   (Technologie, Obor a legislativa, Procesy a řízení, Produkty a systémy, Komunikace a jazyky)? Smí téma zařadit každý, nebo jen
   správce wiki?
3. **Barva kategorie i u štítků stránek?** (dnes mají štítky barvu podle jména). Sjednotit by bylo čitelnější, ale změní to vzhled
   všech stránek.
4. **Matice a „zvýraznit člověka“:** jsou v pořádku z pohledu soukromí (vedoucí uvidí přehled týmu)? Ukazují jen čísla, která už
   dnes vidí dok osoby. Má být Matice jen pro někoho (správce, vedoucí oddělení)?
5. **„Kde chybí experti“ / barva pokrytí:** chcete tuto manažerskou vrstvu na hlavní obrazovce, nebo jen v Matici?
6. **Aktuálnost:** připomínat „Platí stále?“ po 12 měsících (jen v editoru), nebo i upozorněním? (5.1 notifikace vyloučila.)
7. **„Chci se naučit“:** mnoho matic dovedností eviduje i zájem (úroveň 0 / příznak). Přidat do 5.3, nebo později?
8. **Oddělení** je pole kontaktu `department`; má být fasetou a „časté ve vašem oddělení“ návrhem? (Externí kontakty ho nemají.)
9. **AI odpověď** přes existujícího asistenta (zúžené nástroje, citace lidí) — v pořádku, nebo chcete jen klasické hledání a AI
   nechat v Ctrl+K?
10. **Kódové jméno 5.3:** písmeno po „Unerring Ume“ je V (např. „Vivid Vanilla“? vanilka je plod) — rozhodnutí vlastníka.

## 10. Pořadí práce (po schválení)

1. Migrace kategorií, efektivní kategorie, tokeny barev, správa kategorií, zařazení v doku tématu.
2. `GET /skills/people` s rozborem věty a fasetami + obrazovka Kdo umí… (bez AI) + dok osoby po kategoriích.
3. `SkillListEditor` + batch zápis (nahradí `SkillRatePanel`).
4. `SkillMap` (nahradí `SkillGraph`) a `GET /skills/map`.
5. `SkillMatrix`, porovnání, přehled (`/skills/insights`).
6. AI odpověď v Kdo umí…, MCP změny, galerie, release notes „Co je nového“.
