# Atlas 5.3 — plán a specifikace: Lidé a znalosti

Stav: **rozhodnutí vlastníka 2026-11-30 v § 9; kolo 4 (situační úloha, neutrální úrovně) zapracováno, otázky v § 9a.** Nic není postavené.

Kódové jméno: **Vivid Vanilla** (vanilka je plod orchideje; „vivid“ = živá, barevná mapa znalostí). Značka: `vanilla`.

Prototypy:

- **V aplikaci (hlavní cesta, doporučená IA):** galerie `/?gallery=1#/gallery/prototype-people` na vývojovém Vite serveru
  (`pnpm dev` v `src/Atlas.Web`, bez přihlášení). Skutečný shell (postranní panel, pracovní plocha, dok `WorkspaceSidePanel`,
  paleta `AppDialog`, `ContactCard`, `SkillBars`, `AiAnswer`, `SearchModeSwitch`) nad lokálními daty, nic nevolá ani neukládá.
  Kód je oddělený v `src/Atlas.Web/src/components/dev/prototypes/people53/` (zahodit, nebo z něj vyrůst). Vpravo dole
  „Prototyp 5.3“: kde jsem (Domů / Stránka / Prostor / Knihovna · Lidé), AI uživatele, index embeddingů, tmavý režim,
  „Hlavní cesta“ (Ctrl K v režimu Kdo umí) a „C# → .NET“.
- **Samostatné HTML (Mapa, Matice, zápis):** [prototypes/skills-5.3.html](prototypes/skills-5.3.html) (lišta nahoře přepíná
  světlý/tmavý režim, AI a omezený pohyb; `#map`, `#matrix`, `#dir`, `#entry`, `#ai` otevřou přímo daný stav).

Screenshoty dnešního stavu a obou prototypů jsou v [prototypes/skills-5.3/](prototypes/skills-5.3/) (`01–10` a `ia-*` dnešek,
`g*` prototyp v aplikaci, `p*` HTML prototyp).

## 0a. Jediný cíl

**Rychle najít a poznat člověka, který o tématu něco ví — a ozvat se mu.** Od otázky („kdo ví něco o informovaných souhlasech?“)
po „tohle je ten člověk, takhle ho kontaktuju“ na co nejméně kroků. Všechno ostatní (Mapa, Matice, zápis znalostí) tomu slouží
nebo je druhotné.

**Je to situační úloha** (vlastník, kolo 4): musí být snadno dosažitelná, **když ji někdo potřebuje**, ale nesmí se ukazovat
nevyžádaně. Obecné hledání zůstává o obsahu, stránka a prostor nedostávají nové panely ani sekce s lidmi. Do „Kdo umí“ se
vstupuje **vědomě**:

| Odkud | Kroky do „vím, kdo to je a jak ho oslovit“ | Prototyp |
|---|---|---|
| Kdekoli: **Ctrl K → režim Kdo umí** | Ctrl K → `@` (nebo klik na režim **Kdo umí** vedle Zeptat se / Příkazy) → téma nebo věta → Enter → dok osoby s **Napsat e-mail** | [g2](prototypes/skills-5.3/g2-paleta-kdo-umi.png) → [g3](prototypes/skills-5.3/g3-osoba-v-doku.png) |
| Ctrl K, výchozí **Vše** | beze změny: stránky, tabule, kontakty podle jména; lidé podle znalosti se tu **neukazují** | [g10](prototypes/skills-5.3/g10-vse-bez-lidi.png) |
| Stránka | menu štítku tématu (klik na štítek) → **Kdo to umí** → dok „Kdo umí · téma“ → jméno | [g5](prototypes/skills-5.3/g5-stranka-menu-stitku.png) → [g6](prototypes/skills-5.3/g6-stranka-kdo-to-umi.png) |
| Prostor | menu prostoru → **Kdo umí témata prostoru** → Knihovna → Lidé s tématy prostoru | [g7](prototypes/skills-5.3/g7-prostor-menu.png) → [g8](prototypes/skills-5.3/g8-knihovna-lide.png) |
| Knihovna → **Lidé** | hledání Kdo umí…, Mapa, Matice, Adresář | [g8](prototypes/skills-5.3/g8-knihovna-lide.png) |
| Asistent (AI) | otázka **na člověka** („kdo…“) → odpověď jmenuje lidi a pod ní je **Lidé z odpovědi**; otázka na obsah odpovídá obsahem, bez lidí | [g9](prototypes/skills-5.3/g9-asistent.png), [g4](prototypes/skills-5.3/g4-paleta-zeptat-se.png) |
| Bez AI / bez indexu embeddingů | stejný režim Kdo umí; bez embeddingu dotazu (§ 3a.5) | [g19](prototypes/skills-5.3/g19-bez-indexu-csharp.png) |
| Telefon | menu → Hledat → `@` téma → Enter → osoba přes celou obrazovku | [g13](prototypes/skills-5.3/g13-telefon-paleta.png) → [g14](prototypes/skills-5.3/g14-telefon-osoba.png) |

**Poznat člověka** = jeden řádek kandidáta (stejný v režimu Kdo umí, v doku tématu, v Knihovně → Lidé i pod odpovědí na otázku
po člověku): kdo to je (jméno, funkce, organizace, externí), **proč právě on/ona** (úroveň slovy, kolik kolegů potvrdilo, podepsané
doporučení, poznámka „jak“, kdy aktualizováno, stránky, které psal/a nebo je na nich zmíněn/a, a jejich prostory, u příbuzného
tématu podobnost) a **jak se ozvat** (ikona e-mailu přímo v řádku; v doku osoby Napsat e-mail, Zavolat, Kopírovat e-mail). Dok
osoby navíc ukáže „Kde působí“ (prostory s počtem stránek), celé „Umí“ a **Potvrdit** (§ 4.1).

## 0. Cíl verze

Mapa znalostí z 5.1 ([skills-design.md](skills-design.md)) má dobrý datový základ (téma = štítek, aliasy, sloučení, vazby,
hodnocení s anonymitou), ale tři věci jsou slabé:

1. **Vizualizace** je dekorativní graf, se kterým se nedá pracovat.
2. **Zápis znalostí** je zvláštní a pomalý: jedno téma na jedno otevření panelu.
3. **Hledání „Kdo umí…“** je schované v hledání adresáře kontaktů a bez AI umí jen jedno téma.

5.3 z Mapy znalostí dělá obrazovku, kde se lidé **hledají, porovnávají a doplňují**: kategorie témat (barevné shluky), tři pohledy
(Mapa, Matice, Adresář) nad jedním hledáním „Kdo umí…“, které funguje s AI i bez ní, rychlý hromadný zápis z klávesnice a pořadí
lidí podle úrovně, počtu kolegů, kteří znalost potvrdili, a čerstvosti (jako doporučení na LinkedInu).

Minimalisticky jako 5.1: model hodnocení, anonymita, aliasy, sloučení a vazby zůstávají. Nová je jedna malá tabulka (kategorie),
jeden sloupec štítku, úroveň hodnocení smí chybět (potvrzení bez úrovně), jeden endpoint hledání lidí a úprava stávajících
obrazovek a nástrojů.

## 1. Dnešní stav — co je nešikovné

Prozkoumáno na lokální instanci 5.3.0-dev (`/api/setup/status` hlásil `5.3.0-dev+7ae7c5d42`), 15 lidí a 40 témat, 305 hodnocení.

| # | Kde | Co je špatně | Screenshot |
|---|---|---|---|
| 1 | Knihovna → Kontakty → Adresář | Adresář je seznam karet kontaktů bez jediné informace o znalostech; „Kdo umí…“ je jen placeholder hledání. Na znalosti se nedá narazit, dokud člověk neví, co hledat. | [01](prototypes/skills-5.3/01-kontakty-adresar.png) |
| 2 | Hledání tématu v Adresáři (`SkillExperts`) | Karty lidí jsou úzké a nesourodé: e-mail se láme („example.tes t“), „Pracuje s tím“ se láme do dvou řádků, karty mají různou výšku. Výsledek je jen pro **jedno** téma; „C# a PostgreSQL“ nejde. Nefiltruje se úrovní ani organizací. Rozložení úrovní je malý sloupcový graf bez popisu, co znamená. | [02](prototypes/skills-5.3/02-kdo-umi-tema.png) |
| 3 | Mapa znalostí (`SkillGraph`, ECharts force) | Popisky se překrývají („Analýza požadavků“ přes „Informované souhlasy“), graf přetéká rámeček (uzly za okrajem), všechna témata mají jednu fialovou barvu, nejsou žádné shluky. Lidé i témata jsou uzly téže váhy, takže graf neodpovídá na žádnou otázku („kdo umí X“, „kde chybí expert“). | [04](prototypes/skills-5.3/04-mapa-znalosti-graf.png) |
| 4 | Graf se stovkami témat (galerie „Stovky témat“) | Při 60 tématech je to klubko; nejde přečíst nic. | [10](prototypes/skills-5.3/10-galerie-stovky-temat-graf.png) |
| 5 | Seznam místo grafu | Použitelný, ale dlouhý seznam bez řazení a seskupení; pod posledním řádkem zůstává velká prázdná plocha (rezervovaná výška řádků `content-visibility`). | [05](prototypes/skills-5.3/05-mapa-znalosti-seznam.png) |
| 6 | Osoba v doku | Nejlepší místo dnes: pruhy podle širšího tématu. Ale „shluky“ jsou jen podle `part_of` (.NET, Zdravotnická dokumentace, Řízení projektů) a zbytek je „Další“; malý radiální graf nad pruhy opakuje totéž hůř. | [06](prototypes/skills-5.3/06-osoba-v-doku.png) |
| 7 | Ohodnotit (`SkillRatePanel`) | Popover přes kartu i přes dok, ořízne se dole (viditelnost a poznámka jsou mimo obraz). Jedno téma na jedno uložení. Témata, která už mám, jsou čipy nahoře a teprve klik je vyplní do pole. Po otevření z tématu, které jsem ohodnotil/a 5, je předvybraná úroveň 3 (vypadá to, že se změní). | [07](prototypes/skills-5.3/07-ohodnotit-panel.png) |
| 8 | Našeptávač tématu (`TopicField`) | Funguje dobře (alias, existující první, „Nové téma“ poslední) — **ponechat**, jen rozšířit o víc témat najednou. | [08](prototypes/skills-5.3/08-ohodnotit-naseptavac.png) |
| 9 | Hledání větou | „hledám někoho, kdo umí informované souhlasy“ dnes najde téma (podobnost), ale nic dalšího z věty (kontext, úroveň, role) a uživatel nevidí, čemu systém rozuměl. | (stejné jako 02) |
| 10 | AI | `atlas_find_experts` a asistent umí odpovědět, ale v Kontaktech není žádné místo, kde se zeptat; a kdo má AI vypnutou, nemá náhradu kromě hledání jednoho tématu. | — |
| 11 | Pořadí lidí | Řadí se jen podle průměru úrovní; kolik kolegů znalost potvrdilo a jak je hodnocení staré, pořadí neovlivní. | — |

Shrnutí: data jsou v pořádku, chybí **kategorie** (osa, podle které se znalosti dají barevně a smysluplně seskupit), **obrazovka**
(dnes třetí přepínač uvnitř Kontaktů), **rychlý zápis** a **pořadí, kterému se dá věřit**.

## 2. Model kategorií (rozhodnuto: varianta B)

### 2.1 Zvažované varianty

| Varianta | Jak | Pro | Proti |
|---|---|---|---|
| A. Kategorie odvozená jen z vazeb | Kořenová témata „Technologie“, „Obor“… jako štítky, ostatní `part_of` k nim | žádná změna schématu | kořeny jsou štítky, které se nabízejí stránkám i hodnocení („umím Technologie 4“); kategorie bez barvy a pořadí; každé nové téma potřebuje vazbu, jinak „Nezařazeno“ |
| **B. Kategorie na tématu + dědění po vazbě (zvoleno)** | Malý číselník `TopicCategory`, štítek má nepovinné `CategoryId`; téma bez kategorie ji **dědí** po `part_of` (C# → .NET → Technologie) | kategorie má jméno, barvu, ikonu, pořadí; ruční přiřazení jen u kořenů (desítky, ne stovky); nic se nepřidává do štítků | jedna migrace a malá správa kategorií |
| C. Víc kategorií na téma (M:N) | `TagCategory(TagId, CategoryId)` | téma může být „Obor“ i „Produkt“ | barevné shluky přestanou být jednoznačné; složitější filtry; pro začátek zbytečné |

### 2.2 Varianta B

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
  jen jméno tokenu, ne hex. **Jen v Lidé a znalosti:** štítky stránek si v 5.3 nechávají dnešní barvu podle jména.
- **Kdo co mění:** číselník (jméno, barva, ikona, pořadí, přidání, smazání) spravuje **správce wiki** v Nastavení → Znalosti.
  **Zařadit téma** do kategorie smí **každý přihlášený** (komunitní údržba jako sloučení a vazby): na webu toast „Zpět“,
  v `/api/v1` a MCP záznam auditu (`topic.categorize`).
- **Návrh kategorie:** nezařazené téma dostane návrh = většinová kategorie jeho 5 nejbližších zařazených sousedů podle
  embeddingu (§ 3a.6, bez volání LLM); jen návrh s tlačítkem Použít, nikdy sám.

**Cena:** 1 migrace (tabulka + sloupec + 5 řádků), test migrace nad existujícími štítky (nic se nezmění, kategorie `NULL`);
`TopicCategory` přidat do zálohy (`InstallationModules`, plain tabulka vedle `Tag`, `TagAlias`, `TagRelation`); obnova starší zálohy
bez tabulky = žádné kategorie. Žádný background job. Sloučení témat B → A: A si nechá svou kategorii, a když žádnou nemá, převezme B.

## 3. Obrazovka „Lidé a znalosti“

### 3.0 Informační architektura: Knihovna, Lidé, Prostory (znovu otevřeno)

**Dnešní stav** (lokální instance, screenshoty `ia-*`):

| Místo | Co tam je o lidech | Screenshot |
|---|---|---|
| Postranní panel | Hledat (Ctrl K), Knihovna a její položky (Můj prostor, Sdíleno se mnou, Oznámení, Nedávné, Oblíbené, Moje koncepty), připnuté prostory se stromem. Lidé nikde. | [ia-01](prototypes/skills-5.3/ia-01-domu.png) |
| Knihovna | Záložky Prostory · Můj prostor · Sdíleno se mnou · Nedávné · Oblíbené · Moje koncepty · Poslední publikace · **Kontakty** · Oznámení. Míchá *místa* (prostory), *moje seznamy* a *adresář*; Kontakty jsou jediná záložka o lidech a nemá položku v panelu. | [ia-02](prototypes/skills-5.3/ia-02-knihovna-prostory.png), [01](prototypes/skills-5.3/01-kontakty-adresar.png) |
| Prostor | Záložky Obsah · **Kontakty** · O prostoru · Ke schválení. Kontakty = jen vizitky a zmínky ze stránek prostoru (bez nich prázdné); kdo prostor zná nebo do něj píše, není nikde. Členové prostoru jsou jen přístupy v Nastavení → Přístupy (skupiny), čtenář je nevidí. | [ia-03](prototypes/skills-5.3/ia-03-prostor.png), [ia-04](prototypes/skills-5.3/ia-04-prostor-kontakty.png), [ia-08](prototypes/skills-5.3/ia-08-prostor-nastaveni.png) |
| Stránka | Štítky pod titulkem (vedou na stránky se štítkem), dok Obsah · Hledat · Historie · Diskuse · Přístup; autoři jen v Historii. Kdo umí téma stránky, není nikde. | [ia-05](prototypes/skills-5.3/ia-05-stranka.png) |
| Paleta Ctrl K | Téma najde **Tagy** a **Stránky**, ne lidi; člověka najde jen podle jména (skupina Kontakty). Na otázku „kdo umí X“ odpovídá stránkami. | [ia-06](prototypes/skills-5.3/ia-06-paleta-tema.png), [ia-07](prototypes/skills-5.3/ia-07-paleta-osoba.png) |
| Asistent | Má `atlas_find_experts`, takže odpoví jménem v textu; lidé ale nejsou klikací ani kontaktovatelní. | — |
| Osoba | Karta kontaktu ve stránce, dok kontaktu (Přehled · Vazby · Použito na · Historie · Diskuse) s „Umí“; bez „proč“ k otázce a bez „kde působí“. | [06](prototypes/skills-5.3/06-osoba-v-doku.png) |

**Model, který dává smysl:** *obsah* (prostory → stránky) a *lidé* jsou dvě osy, které se protínají přes **témata** (štítky stránek
a znalosti lidí) a přes **práci** (kdo stránku psal nebo je na ní zmíněn). Knihovna je rozcestník obsahu a mých seznamů; lidé
do ní patří jen proto, že tam dnes byl adresář. Osoba ukazuje svá místa („Kde působí“); místa obsahu ukazují lidi **jen na
vyžádání** (menu štítku, menu prostoru), protože jde o situační úlohu:

```mermaid
flowchart LR
  P[Ctrl K<br/>Vše: obsah a kontakty podle jména] -->|"@ nebo režim Kdo umí"| PK[Režim Kdo umí<br/>přesně, pak příbuzná]
  PK -->|Enter| O
  A[Asistent<br/>jen na otázku po člověku] --> O
  subgraph Obsah
    K[Knihovna<br/>Prostory · … · Lidé] --> S[Prostor<br/>beze změny + položka menu]
    S --> G[Stránka<br/>beze změny + menu štítku]
  end
  G -.->|"menu štítku: Kdo to umí"| T[Dok: Kdo umí · téma]
  S -.->|"menu: Kdo umí témata prostoru"| L
  K --> L[Knihovna → Lidé<br/>Kdo umí · Mapa · Matice · Adresář]
  T --> O
  L --> O
  O[Osoba v doku<br/>proč právě on/ona · Napsat e-mail ·<br/>Kde působí · Umí · Potvrdit] -->|Kde působí| S
  O -->|stránky, které psal/a| G
```

Plné šipky = cesty, které uživatel volí sám; čárkované = jediný tichý vstup z obsahu (položka menu, nic se neukazuje samo).

**Varianty umístění obrazovky Lidé** (přehodnoceno v kole 4: úloha je situační):

| | **A. Záložka Knihovny „Lidé“ (doporučeno)** | B. „Lidé“ jako položka panelu vedle Knihovny | C. Bez obrazovky, jen hledání a dok |
|---|---|---|---|
| Kde | Knihovna → **Lidé** (přejmenované Kontakty: adresář + Kdo umí + Mapa + Matice) | položka **Lidé** v postranním panelu pod Knihovnou | žádná obrazovka; režim Kdo umí v Ctrl K a dok osoby; adresář v Knihovně → Kontakty |
| Viditelnost | na očích jen tomu, kdo jde do Knihovny nebo do režimu Kdo umí | stále na očích v panelu | jen v Ctrl K |
| Cesta | Ctrl K → `@` (2 kroky) nebo Knihovna → Lidé (2 kliky) | 1 klik | Ctrl K → `@` |
| Procházení (Mapa, Matice, adresář) | ano | ano | ne |
| Cena | nejmenší (přejmenovaná záložka, přesměrovaná trasa) | položka panelu, trasa `#/people` | nejmenší, ale bez Mapy a Matice |

**Doporučení: A.** Pro situační úlohu nestojí za trvalé místo v postranním panelu; hlavní cesta je **režim Kdo umí v Ctrl K**
(kdekoli, dva kroky) a **dok osoby**. Obrazovka pro procházení a celý výsledek je záložka **Knihovna → Lidé** — tam, kde je dnes
adresář, takže nepřibude žádné nové místo a Knihovna zůstává rozcestníkem i pro lidi. (B z kola 3 je odvolané: položka panelu by
lidi ukazovala pořád.)

**Tiché vstupy z obsahu (jen tyto dva):**

- **Stránka:** klik na štítek tématu pod titulkem dnes vede na stránky se štítkem; nově otevře malé menu (`ActionDisclosure`)
  **Stránky se štítkem · Kdo to umí**. „Kdo to umí“ otevře v doku „Kdo umí · téma“ (3–5 lidí, příbuzní za nimi, odkaz Všichni do
  Knihovny → Lidé). Žádná nová záložka doku, žádné tlačítko v liště.
- **Prostor:** položka **Kdo umí témata prostoru** v menu akcí prostoru otevře Knihovna → Lidé s čipy témat prostoru (lidé podle
  stránek a hodnocení v tomto prostoru). Záložka Kontakty prostoru zůstává, jak je; žádná záložka „Lidé“.

**Členové prostoru** se čtenáři neukazují (přístupy jsou správa, ne „kdo to zná“).

### 3.1 Kde žije

Podle § 3.0 (doporučeno A): záložka **Knihovna → Lidé** (dnes Kontakty), trasa `#/library/people?view=…&q=…&space=…` (stará
`#/library/contacts?q=` přesměruje), čtyři pohledy (`OptionPills`): **Kdo umí…** (výchozí) · **Mapa** · **Matice** · **Adresář**.
„Celá wiki“ (kontakty ze stránek) zůstane jako filtr Adresáře. Kontakty jako entita se nemění. Žádná položka v postranním panelu.

Detail osoby a tématu je vždy **dok** (`WorkspaceSidePanel`), ne popover a ne nová stránka: klik na člověka kdekoli (výsledek,
bublina, buňka matice, karta adresáře) otevře týž panel osoby, klik na téma panel tématu.

### 3.2 Kdo umí… (hledání; [p1](prototypes/skills-5.3/p1-kdo-umi-uvod.png), [p2](prototypes/skills-5.3/p2-kdo-umi-bez-ai.png), [p3](prototypes/skills-5.3/p3-kdo-umi-ai.png), [p4](prototypes/skills-5.3/p4-vice-temat-porovnani.png))

- **V Ctrl K jako vlastní režim, ne ve výsledcích Vše.** `SearchModeSwitch` dostane čtvrtý režim **Kdo umí** s prefixem `@`
  (vedle Vše, Zeptat se `?`, Příkazy `>`); `@` na začátku textu režim přepne a zmizí, stejně jako `?` a `>`. Ve **Vše** se lidé
  podle znalosti **neukazují** a Enter dál otevírá obsah; člověk podle jména (skupina Kontakty) zůstává jako dnes. V režimu Kdo umí:
  nejvýš 3 přesní + 2 příbuzní (§ 3a.4), řádek „Včetně příbuzných“, odkaz **Všichni v Knihovna → Lidé**; Enter otevře osobu v doku.
  Příkazy mají „Kdo umí…“ (přepne režim) a „Otevřít Knihovna → Lidé“.
  - Proč režim a ne jiné cesty: **skupina ve Vše** (kolo 3) míchá lidi do obsahu a bere Enter — zamítnuto vlastníkem; **věta
    „kdo umí …“ přepínající sama** je skrytá magie a omylem přepne i hledání stránky „Kdo umí Orion“; **jen příkaz** v Příkazech je
    dobře schovaný, ale dva kroky navíc. Režim je pasivní (dokud ho nikdo nezvolí, nic nedělá), viditelný a stejný mechanismus
    jako Zeptat se — jeden koncept, žádný nový (ux-concepts.md).
- Na obrazovce Knihovna → Lidé jedno velké pole (`SearchField`, `/` do něj skočí) s přepínačem **Hledat / Zeptat se AI**.
  Kdo má AI vypnutou (politika uživatele nebo instalace), má „Zeptat se AI“ zakázané s vysvětlením; klasické hledání funguje stejně.
- **Bez AI rozumí větě:** z textu vytáhne témata (název, alias, složený klíč a kmen slova: „informovaných souhlasech“ →
  Informované souhlasy), **kontext** (organizace, prostor, štítek — řadí, nefiltruje, jako 5.1 § 5), **roli** (funkce kontaktu)
  a **úroveň** („expert“, „odborník“ → 4+). Pod polem řádek **Rozumím:** s čipy, které jde odebrat — uživatel vidí, co se hledá.
  Neznámé slovo nabídne „Možná:“ podobná témata (trigram).
- **Víc témat:** „C# a PostgreSQL“ → přepínač Kterékoli / Všechna. Téma zahrnuje užší témata (`part_of`, „přes C#“);
  „Rozšířit o“ nabídne širší, užší a související témata jedním klikem.
- **Fasety** vlevo (pod 820 px místa pod výsledky): Úroveň aspoň 1–5, Kategorie (barevné tečky, počty), Organizace.
- **Výsledek = řádek člověka** (`SettingsList` řádky, žádné úzké karty): avatar, jméno, funkce · organizace, „v kontextu Orion“,
  pro každé nalezené téma čip v barvě kategorie + tečky + úroveň slovy (tooltip rozepíše skóre, § 4.1), a řádek **proč**: vlastní
  odhad, „potvrdilo nejméně 5 kolegů“ (pásma z 5.1), podepsané doporučení, poznámka „jak“, počet stránek, „aktualizováno před rokem“.
  Řazení: **doporučené** (skóre § 4.1, výchozí), nejčerstvější, jméno. Šipky mezi řádky, Enter otevře dok, první výsledek předvybraný.
- **Porovnat:** zaškrtnutí řádků (`BulkSelectBar`) → „Porovnat v matici“.
- **AI odpověď** (Zeptat se, Enter) **jen na otázku po člověku** („kdo…“, „na koho…“, „komu…“); na otázku po obsahu asistent
  odpovídá obsahem a žádný blok lidí nepřidává. U otázky po člověku: nad výsledky karta odpovědi — podklady (lidé, stránky) hned, pak 2–3 věty s čísly zdrojů
  („Na Informované souhlasy v kontextu Orion se obraťte hlavně na Tomáše Koláře (konzultant) – konfiguračně, Orion¹ …“). Odpověď
  skládá **existující asistent** se zúženou sadou nástrojů (`atlas_find_experts`, `atlas_get_skills`) a cituje lidi i stránky;
  lidé pod ní jsou tytéž řádky jako bez AI, takže odpověď jde vždy ověřit.
- **Prázdné pole** ukáže přehled: nejčastější témata, **nejvíc potvrzené znalosti**, nově zapsané znalosti, a příklady dotazů.
  Pokrytí („kde chybí experti“) na hlavní obrazovce není — je jen v Matici (§ 3.4).

### 3.3 Mapa ([p5](prototypes/skills-5.3/p5-mapa.png), [p7](prototypes/skills-5.3/p7-mapa-tema-detail.png), [p8](prototypes/skills-5.3/p8-mapa-zvyraznit-cloveka.png), [p14](prototypes/skills-5.3/p14-mapa-tmavy.png))

Místo force grafu **shluky bublin** (circle packing): každá kategorie je barevný ostrov, v něm bubliny témat. Velikost = počet lidí,
sytost = průměrná úroveň, popisek uvnitř, když se vejde. Nic se nepřekrývá a vše se vejde do rámečku (rozložení se počítá deterministicky
a přizpůsobí se šířce kontejneru).

- **Pracovat s ní:** klik na kategorii (nebo legendu) ji přiblíží (animace `viewBox`, Esc zpět), klik na téma otevře dok tématu,
  najetí ukáže tooltip (lidé, průměr, nejlepší tři jména), Tab/šipky procházejí témata.
- **Filtry:** zvýraznit téma (i alias), organizace, minimální úroveň, **zvýraznit člověka** (jeho témata dostanou prstenec a číslo
  úrovně — „co umí Pavel ve srovnání s firmou“).
- Barva je vždy kategorie (pokrytí expertů ukazuje jen Matice).
- **Seznam** je týž obsah po kategoriích (čipy s počty); pod 640 px místa (telefon, úzký dok) jen seznam.
- Stovky témat: v přehledu bubliny bez popisku (popisek při přiblížení); nad ~150 témat ukáže kategorie jen jejich nejznámějších 30
  a „+N“ vede do Seznamu. Výkon: SVG s jednou vrstvou na ostrov, žádná fyzikální simulace.
- **Knihovna:** vlastní SVG + `d3-hierarchy` `pack()` (2 kB), nebo ECharts `custom` series. ECharts už máme dynamicky načtený;
  rozhodnutí při stavbě podle velikosti balíčku (bundle budget). Prototyp má vlastní jednoduchý algoritmus.

### 3.4 Matice ([p9](prototypes/skills-5.3/p9-matice.png), [p10](prototypes/skills-5.3/p10-matice-kde-chybi-experti.png))

**Vidí ji každý.** Lidé × témata vybraných kategorií, buňka = úroveň (číslo + sytost barvy kategorie), záhlaví kategorií nad tématy,
klik na téma řadí lidi, klik na buňku nebo jméno otevře osobu. Zdroj lidí: všichni / organizace / **vybraní k porovnání** (z hledání
nebo „Porovnat se mnou“ v doku osoby). Tabulka má vlastní posuvník a pevný první sloupec; stránka sama vodorovně nikdy nescrolluje.
Na telefonu Matice není (jen Kdo umí, Mapa-seznam, Adresář).

**Pokrytí žije jen tady:** spodní řádek **Experti (4–5)** se značkou u 0 a 1 a filtr **„Jen kde chybí experti“** (témata s nejvýš
jedním člověkem na úrovni 4–5 mezi zobrazenými lidmi).

Úrovně v buňkách respektují anonymitu 5.1: buňka ukáže jen číslo, které čtenář smí vidět (sdílený vlastní odhad nebo souhrn nad prahem).

### 3.5 Adresář

Mřížka karet lidí: avatar, jméno, funkce, organizace, **otisk znalostí** (tenký pruh poměru kategorií) a 5 nejlepších témat;
hledání podle jména, funkce, organizace. Úpravy kontaktu, Koš a Možné duplicity zůstávají jako dnes (`ContactDirectory`).

### 3.6 Dok osoby ([p13](prototypes/skills-5.3/p13-osoba.png))

Karta kontaktu, **Ohodnotit** / **Upravit moje znalosti**, **Porovnat se mnou**, otisk znalostí, pak pruhy po **kategoriích**
(ne „Další“), v kategorii seřazené podle skóre (§ 4.1): téma, úroveň slovy, poznámka, „potvrdilo 5+ (i vy)“, „před rokem“.
U kolegy u každého tématu **Potvrdit** (jedno kliknutí, bez úrovně, § 4.1; znovu kliknutí potvrzení zruší, toast „Zpět“).
U sebe „Z vaší práce“ (návrhy z 5.1). Malý radiální graf osoby (dnes nad pruhy) odpadá.

### 3.7 Dok tématu ([p7](prototypes/skills-5.3/p7-mapa-tema-detail.png))

Čip tématu, „Také:“ aliasy, **Kategorie** (výběr; u zděděné „Technologie – zděděno z .NET“; u nezařazeného návrh AI),
rozložení úrovní jako jeden vodorovný pruh s popisem, **Umíte to?** — pět tlačítek, jedno kliknutí zapíše vlastní úroveň (toast
„Zpět“), lidé seřazení podle skóre, vazby (je součástí / části / souvisí, přidání jako dnes), stránky k tématu, Sloučit
(„Možná totéž“). Nahrazuje dnešní `SkillExperts` nad adresářem.

## 3a. Embedding a příbuznost témat (jádro, ne „fáze 2“)

Vlastník: témata spolu ohromně souvisí a každý je zapíše jinak. Najít člověka **nesmí záviset na tom**, že někdo napsal přesně
to téma nebo ručně nastavil `part_of`/`related`. „Informované souhlasy“ musí najít i lidi s „GDPR souhlasy“, „Consent management“,
„Etická komise“ a lidi, jejichž stránky jsou o tom. Ruční aliasy a vazby zůstávají jako **přesné přepisy a popisky** („přes …“,
„širší téma“). Prototyp: [g15](prototypes/skills-5.3/g15-paleta-csharp-dotnet.png), [g16](prototypes/skills-5.3/g16-lide-csharp.png),
[g17](prototypes/skills-5.3/g17-lide-souhlasy-pribuzne.png), [g18](prototypes/skills-5.3/g18-lide-podle-vyznamu.png),
[g19](prototypes/skills-5.3/g19-bez-indexu-csharp.png); přepínač „Index embeddingů“ a tlačítko „C# → .NET“ v ovládání prototypu.

### 3a.1 Co už existuje

- **Index AI** (`Features/AiIndex`, migrace 2026100520 pgvector ≥ 0.8.1, 2026100540): `KnowledgeChunk.Embedding` a
  `KnowledgePage.TitleEmbedding`/`Centroid` jsou `vector(1024)`, HNSW `vector_cosine_ops`, podobnost = 1 − `<=>`. Každá
  `IndexGeneration` je jeden profil embeddingů (otisk: poskytovatel, model, rozměr, prefixy); změna modelu = nová generace,
  stará se po aktivaci vyřadí. `PageNeighbor` drží 30 nejbližších stránek předpočítaných (centroid).
- **Poskytovatel** je **jeden na instalaci** (profil Embeddings, OpenAI-kompatibilní, `company` nebo `cloud`, 1024 rozměrů:
  bge-m3, Qwen3-Embedding 0.6B, OpenAI `dimensions=1024`), s `QueryPrefix`/`DocumentPrefix`. Ne uživatelův asistent.
- **Embedding dotazu** je živé volání (`SemanticQueryService`): rozpočet 300 ms v hledání, 1 s v odpovědi, dotazy 3–200 znaků,
  paměťová cache 10 min / 2000 dotazů podle (generace, normalizovaný dotaz).
- **Uživatel s vypnutou AI** dnes nemá sémantické hledání a nevidí ani předpočítané „Související stránky“ (`GetPageConnectionsHandler`
  kontroluje jeho politiku AI), i když se pro ně model nevolá.
- **Prahy v kódu:** vektorové kandidáty hledání ≥ 0,45, podobné stránky ≥ 0,75, kandidáti odkazů ≥ 0,80, duplicitní stránky ≥ 0,95.
- **Témata žádný embedding nemají.** Podobnost témat je dnes jen trigram ≥ 0,4 (`SkillStore`); 5.1 § 3 plánovala průměr embeddingů
  stránek se štítkem jako fázi 2.

### 3a.2 Embedding tématu

Každé téma (štítek, který nese hodnocení nebo stránku) dostane v aktivní generaci jeden vektor:

- **Text tématu** (s `DocumentPrefix`): „{název}. Také: {aliasy}. Je součástí: {širší téma}. Kategorie: {kategorie}. Stránky:
  {titulky nejvýš 10 nejnovějších čitelných-pro-všechny stránek se štítkem}.“ Krátké, ~50–150 tokenů. Titulky dávají tématu
  význam, který název sám nemá („IS“, „Orion“).
- **Těžiště stránek:** `l2_normalize(avg(KnowledgePage.Centroid))` stránek se štítkem, spočítané v SQL bez volání modelu.
- **Výsledný vektor** = `l2_normalize(0,6 · text + 0,4 · stránky)` od tří stránek, jinak jen text. Téma bez stránek tak funguje
  hned (z názvu), téma s mnoha stránkami se usadí podle obsahu.
- Tabulky jako u stránek: `TopicEmbedding(GenerationId, TagId, TextHash, TextVector vector(1024), Vector vector(1024), IndexedAt)`
  s HNSW `vector_cosine_ops` na `Vector`, a `TopicNeighbor(GenerationId, TagId, NeighborTagId, Rank 1..20, Similarity)` —
  20 nejbližších témat předpočítaných, jako `PageNeighbor`. Sloučené téma (`MergedIntoId`) vektor nemá.

### 3a.3 Csharp, C#, .NET — pravopis, směr dolů, nahoru a do strany

Pracovní příklad vlastníka: **„Csharp“ (nebo „C#“) musí najít i lidi, kteří mají zapsané jen „.NET“.**

1. **Pravopis bez ručního aliasu:** složený klíč 5.1 (malá písmena, bez diakritiky, jen písmena, číslice, `#`, `+`) navíc čte
   „sharp“ jako `#` (a „plus“ jako `+`, „dot“/„.“ na začátku jako tečku: „dotnet“ = „.NET“). „Csharp“, „C sharp“ a „C#“ jsou
   tedy jedno téma přesně, bez embeddingu a bez aliasu. Když by klíč neseděl, embedding dotazu najde C# jako nejbližší téma.
2. **Dolů (5.1):** „.NET“ najde lidi s „C#“ přes `part_of` — ruční vazba, váha 0,9, popisek „přes C#“.
3. **Nahoru (nové):** „C#“ najde lidi s „.NET“. Ruční `part_of` platí nově **i nahoru** jako „širší téma“ (váha 0,8) — funguje
   i bez indexu embeddingů ([g19](prototypes/skills-5.3/g19-bez-indexu-csharp.png)). S indexem rozhoduje změřená podobnost,
   když je vyšší (C# ↔ .NET ≈ 0,90).
4. **Do strany (nové, jen embeddingy):** „C#“ ↔ „ASP.NET Core“ 0,86, „Informované souhlasy“ ↔ „Consent management“ 0,91,
   „GDPR souhlasy“ 0,88, „Etická komise“ 0,81 — bez jakékoli ruční vazby.

Výsledek pro „Csharp“ ([g15](prototypes/skills-5.3/g15-paleta-csharp-dotnet.png), [g16](prototypes/skills-5.3/g16-lide-csharp.png)):
nejdřív lidé s **C#** (Šimek 5, Horák 5, Kučera 4, Černý 3), pak **Příbuzná témata: .NET 0,90 · ASP.NET Core 0,86** s lidmi,
kteří umí jen ty (Vlček, .NET 5, štítek „příbuzné · 0,90“). Vlček je **pod** C# expertem stejné úrovně (Šimek), viz § 3a.4.

### 3a.4 Pořadí: podobnost × skóre znalosti, přesné vždy první

Pro dotaz s tématem Q a člověka P se vezme jeho nejlepší znalost T z množiny {Q, užší ruční, příbuzná}:

```
relevance(Q, T) = 1                 T je Q (název, alias, sloučení, složený klíč)
                = 0,9               T je užší než Q ručně („přes …“)
                = max(0,8; s²)      T je širší než Q ručně („širší téma“), s = změřená podobnost, pokud je
                = s²                T je příbuzné podle embeddingu, s ≥ práh (0,90 → 0,81; 0,80 → 0,64)
skóre(P, Q)     = skóre znalosti § 4.1 (úroveň × potvrzení × čerstvost) × relevance(Q, T)
```

- **Vrstvy:** (1) přesné a ruční užší, (2) příbuzné (embedding nebo ruční širší), (3) jen stránky o tom (embedding dotazu proti
  `KnowledgeChunk` stránek, které P psal/a nebo je na nich zmíněn/a, podobnost ≥ 0,60, popisek „píše o tom“). **Vrstvy se
  nemíchají**: přesný junior je nad příbuzným expertem — to je čitelné a vlastník to tak chce. Aby příbuzný expert nezapadl,
  paleta ukáže **nejvýš 3 přesné + 2 příbuzné** a obrazovka Lidé příbuzné jako vlastní oddíl s čipy témat a podobností.
- **Uvnitř vrstvy** řadí skóre; s² tlumí slabší příbuznost víc než silnou (0,9 → 0,81, 0,8 → 0,64). Příklad: Šimek C# 5
  (5+ potvrzení, před 3 měsíci) 5 × 1,65 × 0,94 = 7,7; Vlček .NET 5 (5+, před 2 měsíci) 7,9 × 0,81 = 6,4 — i bez vrstev by byl níž.
- **Práh „dost příbuzné“: 0,80** (lidé se ukážou ve vrstvě 2). **0,70–0,80 „Možná také“**: jen čip tématu, žádní lidé
  (Zdravotnická dokumentace 0,78 u souhlasů). **Pod 0,70** nic. Krátké texty (názvy témat) mají vyšší podobnosti než celé stránky,
  proto výš než 0,45 pro stránky.
- **Kalibrace na generaci:** práh není konstanta modelu. Při každé nové generaci se změří podobnost známých dvojic (aliasy,
  sloučení, ruční `part_of`/`related` = pozitivní; náhodné dvojice z různých kategorií = negativní) a práh se nastaví na
  10. percentil pozitivních, oříznutý do 0,75–0,90; uloží se ke generaci a správce ho vidí v Úlohách. Do té doby 0,80.
- **„Proč“ to říká nahlas:** řádek kandidáta ukazuje téma osoby (ne hledané), štítek „příbuzné · 0,90“ nebo „širší téma“ a
  ve větě proč „příbuzné téma .NET (podobnost 0,90)“. Nikdy se netváří, že člověk umí hledané téma.

### 3a.5 AI vypnutá a žádný poskytovatel — poctivě

| Stav | Co funguje | Co ne |
|---|---|---|
| Instalace má embeddingy, uživatel má AI zapnutou | vše: příbuzná témata (předpočítaná), téma podle významu dotazu (embedding dotazu, cache 10 min), „píše o tom“ ze stránek | — |
| Instalace má embeddingy, **uživatel má AI vypnutou** | **doporučení:** příbuzná témata z `TopicNeighbor` (předpočítaná, z názvů a titulků, při hledání se nic neposílá modelu), složený klíč, ruční vazby | embedding **dotazu** (dotaz by šel poskytovateli) a „píše o tom“ ze stránek (dotaz proti chunkům); nenalezené téma → jen trigram a „Možná:“ |
| **Žádný poskytovatel embeddingů** | text: název, alias, složený klíč (Csharp = C#), ruční vazby oběma směry (C# → .NET přes „je součástí“), trigram ≥ 0,4 pro „Možná totéž“ | „GDPR souhlasy“, „Consent management“, „Etická komise“ k „Informovaným souhlasům“ bez ruční vazby; mapa bez shluků podle významu; návrhy sloučení jen trigramem |

**Rozpor s dneškem:** „Související stránky“ se uživateli s vypnutou AI skrývají, i když jsou předpočítané. Pro témata navrhuji
opak — sousedé témat jsou **vlastnost instalace jako kategorie**, ne odpověď AI uživateli, a bez nich by vypnutá AI rozbila hlavní
cestu (najít člověka). Rozhodnutí vlastníka, § 9a otázka 7.

**Cena bez poskytovatele:** hlavní cesta funguje pro přesná témata a pro to, co lidé ručně svázali; „sousedy“ musí
někdo udržovat ručně (vazby, aliasy, sloučení) — dnešní 5.1. Proto Nastavení → Znalosti ukáže „Bez indexu embeddingů se
příbuzná témata hledají jen podle ručních vazeb“ s odkazem na nastavení AI.

### 3a.6 Další použití téhož indexu

- **Zápis znalosti** (§ 4): psané téma, které nesedí na název ani alias, nabídne nejbližší existující témata podle embeddingu
  textu („Myslíte .NET? 0,90“) nad „Nové téma …“ — embedding psaného textu, debounce 300 ms, cache; bez AI jen trigram.
- **Sloučení duplicit:** sousedé ≥ 0,93 (nebo trigram ≥ 0,4) → „Možná totéž → Sloučit“ v doku tématu a v přehledu správce.
- **Kategorie nezařazeného tématu** (§ 2.2): návrh = většinová kategorie 5 nejbližších zařazených sousedů (bez volání LLM).
- **Mapa** (§ 3.3): uvnitř ostrova kategorie se témata shlukují podle `TopicNeighbor` (aglomerativně, práh = kalibrovaný práh
  generace), shluky jsou pod-ostrovy a sousední bubliny jsou si blízko významem, ne jen abecedou nebo počtem lidí.
- **Asistent:** `atlas_find_experts` vrací i vrstvu a podobnost, takže odpověď umí „konfiguračně je umí …; příbuzné: …“.

### 3a.7 Výpočet, čerstvost, cena

- **Kdy se téma (pře)počítá:** nové téma; přidání/odebrání aliasu; přejmenování; změna širšího tématu nebo kategorie (jsou v textu);
  sloučení (cíl znovu, zdroj ven); změna sady titulků stránek se štítkem — vše se porovná přes `TextHash`, takže beze změny textu
  se model nevolá. Změna obsahu stránek mění jen těžiště (SQL, bez modelu).
- **Job** (docs/background-jobs.md): `skills.topic-index` se `Schedule = FromData` nad frontou `TopicIndexTask(TagId, EnqueuedAt,
  LeaseUntil)`; handlery témat a štítků stránek ji plní v téže transakci (`IJobRequests.RescheduleAsync`). Krok = 64 témat v
  jednom volání embeddingů, checkpoint `Guid? after`, stejné zálohování a výpadky jako `ai-index.index`. Po kroku se přepočítají
  sousedé dotčených témat; denně `ai-index.maintenance` přepočítá všechny sousedy a doplní chybějící/zastaralá témata.
- **Nová generace** (změna modelu) přepočítá témata při stavbě generace spolu se stránkami; témat je o řády méně.
- **Migrace** dvě tabulky + fronta, žádný převod; po migraci jedna fronta všech témat (`JobRun` queued), běží s aplikací.
  Test: job nad existujícími štítky, druhý běh nic nemění (AGENTS.md „Migrace dat“).
- **Cena:** stovky až nízké tisíce témat × ~100 tokenů → celé přepočítání ≈ 16 volání po 64 textech, sekundy a zlomek ceny indexu
  stránek. Za provozu jednotky volání denně. Embedding dotazu jen tehdy, když text nesedí na žádný název/alias (jinak stačí
  předpočítaní sousedé), s cache 10 min — v paletě tedy zřídka.

## 4. Zápis znalostí ([p12](prototypes/skills-5.3/p12-moje-znalosti-hromadne.png), [p18](prototypes/skills-5.3/p18-hodnotit-kolegu.png))

**Moje znalosti** (tlačítko v hlavičce obrazovky, v doku osoby a v profilu) a **Ohodnotit** u kolegy otevřou v doku jeden editor
seznamu (nahrazuje popover `SkillRatePanel`):

- **Pole „Přidat téma…“** = dnešní `TopicField` (existující téma a alias první, „Nové téma“ poslední), navíc: **víc najednou**
  („C# 4, Docker 3, Scrum“, i vložení víc řádků ze schránky), číslo za tématem nastaví úroveň, Enter přidá.
- **Návrhy jedním klikem:** Z vaší práce (5.1) a **souvisí s tím, co umíte** (vazby).
- **Řádky po kategoriích**, jeden řádek na téma: název, pět tlačítek úrovně (radiogroup; klávesy **1–5**, ←/→), odebrat.
  Aktivní řádek rozbalí popis úrovně („Pokročile – řeší i složité případy“), poznámku „jak“ (inline Markdown) a
  viditelnost (moje: Všichni / Jen já; kolega: Anonymně / S mým jménem / Jen já). Ostatní řádky jsou jednořádkové.
- **Klávesnice:** ↑/↓ řádky, 1–5 úroveň, Del odebrat (znovu Del vrátí), Ctrl+Enter uložit, Esc zavře (s dotazem při neuložených změnách).
- **Uložení výslovně** („Uložit 3 změny“, Zahodit) jedním požadavkem; toast se „Zpět“. Řádek bez zvolené úrovně se neuloží
  a říká „Zvolte úroveň 1–5“. Uloží se jen změněné řádky, takže `UpdatedAt` nepřeskočí u toho, co se neměnilo.
- **Žádné připomínky aktuálnosti** (ani v editoru, ani upozorněním). Datum zápisu nebo změny se jen eviduje a vstupuje do pořadí (§ 4.1).
- **Kolega:** u řádků je vidět souhrn, který smím vidět („souhrn 4/5“); po kliku Ohodnotit u tématu je ten řádek aktivní
  a stačí stisknout číslo. Když úroveň dát nechci, stačí **Potvrdit** v doku osoby.
- Rychlé zápisy, které už existují, zůstávají: **Umíte to?** v doku tématu (jeden klik), čip osoby ve stránce → Ctrl+. → **Umí…**
  (otevře tentýž editor), MCP `atlas_rate_skill`.
- **Škála** zůstává 1–5 s **neutrálními** popisky (vlastník, kolo 4: „Učí ostatní“ zní jako role, „Pracuje s tím“ divně): žádný
  popisek nesmí znít jako hodnocení člověka ani jako funkce. **1 Základy · 2 Prakticky · 3 Samostatně · 4 Pokročile · 5 Expert**,
  nápověda (tooltip, „Co znamenají úrovně“): zná základy · používá v praxi · zvládá běžnou práci samostatně · řeší i složité případy ·
  hluboká a široká znalost. Mění se i dnešní texty 5.1 (`i18n/contacts-ui.ts` `skills.levels`, en: Basics · Practical ·
  Independent · Advanced · Expert) a MCP popis škály. Věta „proč“ používá jen fakta (úroveň, kolik kolegů potvrdilo, kdo doporučuje,
  poznámka, stáří, stránky), nic hodnotícího.

### 4.1 Pořadí: skóre znalosti (úroveň × potvrzení × čerstvost)

Vlastník: „kombinace času a toho, kolik lidí potvrdilo, že to člověk umí, ala LinkedIn“. Skóre jedné znalosti (osoba P, téma T),
jak ji vidí čtenář R:

```
skóre = L × (1 + 0,25 · log2(1 + C)) × (0,5 + 0,5 · e^(−m / 24))
```

| Člen | Co to je | Data |
|---|---|---|
| **L** úroveň 1–5 | skóre z 5.1 § 2.3 (sdílený vlastní odhad a průměr kolegů nad prahem); když R žádné číslo nesmí vidět, ale někdo znalost potvrdil, L = 2; jen důkazy ze stránek („pracoval/a na tom“) L = 1 | `SkillRating` (beze změny) |
| **C** potvrzení | počet **jiných** lidí, kteří znalost potvrdili hodnocením s úrovní nebo potvrzením bez úrovně: podepsaní jmenovitě, anonymní jen po pásmech 5.1 (3, 5, 10, 20, 50 — dolní mez pásma, tedy „nejméně N“); vlastní potvrzení R se započte jmenovitě | `SkillRating` s `RaterId ≠ účet P` |
| **m** stáří v měsících | od posledního **viditelného** data: změna vlastního odhadu P, podepsané hodnocení/potvrzení, poslední revize P na čitelné stránce s tématem (důkaz z 5.1 § 4); zaokrouhleno na měsíc | `SkillRating.UpdatedAt`, `PageRevision` |

- Potvrzení přidává s logaritmem: 0 → ×1, 1 → ×1,25, 3 → ×1,5, 7 → ×1,75, 15 → ×2 — deset lidí není desetkrát lepší než jeden.
- Čerstvost má poločas zhruba dva roky a nikdy neklesne pod polovinu: stará zkušenost se nepočítá jako nula, ale čerstvá vyhraje.
- **Člověk v Kdo umí…** = součet skóre nalezených témat (téma nalezené „přes“ užší téma × 0,8), kontext první (5.1 § 5),
  pak počet důkazů. **Znalosti osoby** v doku se v kategorii řadí podle skóre.
- Tooltip u úrovně rozepíše výpočet („úroveň 4 × potvrzení 1,5 (3+) × čerstvost 0,9 (před rokem) = 5,4“), aby pořadí šlo vysvětlit.
- **Anonymita:** anonymní hodnocení a potvrzení vstupují jen pásmovým počtem; do čerstvosti **ne** (datum anonymního potvrzení by
  prozradilo, že někdo právě potvrdil). Číslo skóre se ukazuje jen v tooltipu a je vypočitatelné z údajů, které čtenář už vidí.

**Stačí data z 5.1?** Pro počet potvrzení skoro: hodnocení kolegů (`shared`, `signed`) je potvrzení s úrovní. Chybí ale lehká akce
bez úrovně — „ano, umí to“ jedním klikem, jako doporučení na LinkedInu; s povinnou úrovní je hodnocení kolegy pomalé a lidé ho
nedělají. Proto **Potvrdit** = řádek `SkillRating` s `Level NULL`:

- `Level` smí být `NULL` (`CHECK ("Level" IS NULL OR "Level" BETWEEN 1 AND 5)`), viditelnost jen `shared` nebo `signed`
  (soukromé potvrzení nemá smysl), sebe potvrdit nejde.
- Potvrzení se počítá do C, **ne** do průměru úrovní; má-li hodnotitel už hodnocení s úrovní, Potvrdit nic nepřidá (je to totéž).
- Výchozí viditelnost potvrzení `signed` („potvrdila Jana Dvořáková“), anonymně na přání; pásma a práh K = 3 platí jako dosud.
- Nová tabulka není potřeba a datum už eviduje `UpdatedAt`.

## 5. Server a API

| Změna | Kde | Poznámka |
|---|---|---|
| Kategorie | `TopicCategory`, `Tag.CategoryId`; `GET/POST/PUT/DELETE /skills/categories` (správa jen WikiAdmin), `PUT /skills/topics/{id}/category` (každý přihlášený; audit `topic.categorize`) | efektivní kategorie v `TopicView`, `TopicRef`, `SkillNode`, `SkillView.Group` → `Category` |
| Hledání lidí | nový `GET /skills/people?q&topics&match=any|all&minLevel&category&organization&role&context&sort=score|fresh|name&page` | vrací lidi s nalezenými tématy (včetně „přes“), proč, kontext, **skóre a jeho členy** (§ 4.1), **fasety s počty** a **co pochopil** z `q` (témata, kontext, role, úroveň). Rozbor věty běží na serveru (stejný pro web, MCP i API): stop-slova cs/en, kmen, aliasy, `unaccent` + `pg_trgm`. Bez AI. |
| Režim Kdo umí v Ctrl K | `GET /skills/people?q&limit=5` jen v režimu Kdo umí (ne ve Vše) | řádek kandidáta s „proč“ (úroveň, potvrzení, stránky, prostory, podobnost) a e-mailem |
| Kdo to umí ze štítku | týž `GET /skills/people?topic={tagId}&limit=5` | volá se až po volbě v menu štítku |
| Témata prostoru | `GET /skills/people?space={spaceId}` vrátí i `topics` prostoru (nejčastější štítky jeho stránek) | z menu prostoru; omezí důkazy na stránky prostoru |
| Kde působí | součást `GET /contacts/{id}/skills` (nebo dok kontaktu) | prostory se stránkami, které osoba psala nebo je na nich zmíněna, za 12 měsíců, jen čitelné |
| Potvrzení | `PUT /contacts/{id}/skills/{tagId}/endorsement` `{visibility}` / `DELETE` | řádek `SkillRating` s `Level NULL`; odpověď = aktualizovaný `SkillView` |
| Mapa | `GET /skills/graph` → `GET /skills/map?organization&minLevel&spaceId` | témata se souhrnem: počet lidí, průměr, kategorie; bez hran lidí. Graf kdo–co z 5.1 zůstane pro MCP (`atlas_get_skill_graph`) |
| Matice | `GET /skills/matrix?category&contacts[]&organization&gaps` | buňky jen s čísly, která čtenář smí vidět (stejný SQL souhrn jako 5.1 § 2.3); počet expertů na téma; `gaps` = nejvýš jeden na 4–5 |
| Hromadný zápis | `PUT /contacts/{id}/skills/batch` `[{topic, level|null, note, visibility}]` | jedna transakce, mění jen poslané řádky; stávající `PUT /contacts/{id}/skills` zůstává |
| Přehled | `GET /skills/insights` | nejčastější témata, nejvíc potvrzené znalosti, nově zapsané (jen viditelné) |
| AI odpověď | Zeptat se v „Kdo umí…“ jde přes existujícího asistenta (Ctrl+K „Zeptat se“) se zúženou sadou nástrojů (`atlas_find_experts`, `atlas_get_skills`) a citacemi lidí i stránek | žádný nový model ani endpoint mimo asistenta; respektuje politiku AI uživatele a vyloučení prostorů |

**Anonymita beze změny:** pásma 3–4 / 5–9 / … a práh K = 3 platí ve všech nových odpovědích (hledání, mapa, matice, přehled,
skóre). Matice a „zvýraznit člověka“ ukazují jen čísla, která už dnes vidí dok osoby; nová místa nesmí umožnit dopočítání (test:
stejný čtenář, stejná data → stejná čísla v doku, matici i mapě). Potvrzení bez úrovně do průměru nevstupuje, takže nic neprozradí.

**Výkon:** hledání a mapa v jednom SQL nad `SkillRating` + `Tag` + CTE kategorií; index `IX_SkillRating_Tag` stačí; pro fasety
agregace nad výsledkem. Cíl < 150 ms pro 300 lidí × 1 000 témat (zátěžová data z galerie „Stovky témat“).

## 6. MCP a AI

| Nástroj | Změna |
|---|---|
| `atlas_find_experts` | navíc `topics[]` (víc témat, `match`), `minLevel`, `category`; výstup s kategorií, „přes“, počtem potvrzení, stářím a skóre; řazení podle skóre (§ 4.1); `topic` zůstává (zpětná kompatibilita) |
| `atlas_get_skill_graph` | výstup seskupený po kategoriích (kategorie tak AI zná bez dalšího nástroje) |
| `atlas_rate_skill` | volitelně `items[]` pro víc témat najednou (stejné jako batch endpoint) a `endorse: true` = Potvrdit bez úrovně (`level: null` dál maže) |
| **nový** `atlas_set_topic_category` (zápis) | zařadí téma (nebo víc témat) do kategorie; AI může na pokyn uživatele „roztřídit nezařazená témata“ (návrh → potvrzení); audit `topic.categorize` |
| `atlas_list_topic_categories` | **ne** jako nástroj: kategorie vrací `atlas_get_skill_graph` (rozpočet nástrojů asistenta, viz 5.2.2 MaxTools) |

## 7. Komponenty (AGENTS.md, ux-concepts.md)

| Potřeba | Komponenta | Nová? |
|---|---|---|
| Přepínač pohledů | `OptionPills` | ne |
| Pole Kdo umí…, režim Hledat/Zeptat se | `SearchField`, `useSearchKeys`; přepínač režimu jako ve společném hledání | ne |
| Fasety | `FilterMenu` (úzké místo), sloupec zaškrtávacích řádků (široké) | malé rozšíření |
| Řádek člověka | `SettingsList` + `SettingsListRow`, `SubjectAvatar`, `SkillLevelDots` | ne |
| Řádek kandidáta (kdo, proč, kontakt) | — | **nový `PersonCandidateRow`**: jeden řádek v režimu Kdo umí, v doku tématu ze štítku, v Knihovně → Lidé a pod odpovědí na otázku po člověku (prototyp `WhoKnowsRow`); `ContactCard` ukazuje kontakt, ne důvod shody |
| Režim Kdo umí v Ctrl K | `SearchModeSwitch` | rozšíření: čtvrtý režim s prefixem `@` |
| Menu štítku | `ActionDisclosure` + `ActionDisclosureItem` na čipu štítku | ne (štítek dostane menu místo přímého odkazu) |
| Dok osoby | `ContactCard`, `SkillBars`, `WorkspaceSidePanel` | rozšíření dnešního doku kontaktu o „Proč“, kontaktní tlačítka a „Kde působí“ (prototyp `PersonDock`) |
| Výběr k porovnání | `BulkSelectBar` + `useBulkSelection` | ne |
| Detail osoby / tématu | `WorkspaceSidePanel` (dok), `SkillBars` po kategoriích | úprava |
| Potvrdit | `ui/button` s `aria-pressed` v řádku `SkillBars` | ne |
| Editor znalostí | `TopicField` (víc témat), řádek úrovně = radiogroup jako `OptionPills` | **nový `SkillListEditor`**: nahrazuje `SkillRatePanel` (popover), protože seznam s klávesnicí a hromadným uložením je jiná odpovědnost než výběr jednoho tématu; galerie ukáže oba stavy (já / kolega) |
| Mapa shluků | — | **nový `SkillMap`**: nahrazuje `SkillGraph`; force graf odpadá (galerie: proč) |
| Matice | `ui/table` | **nový `SkillMatrix`** (tabulka s pevným sloupcem, řazením a filtrem pokrytí; jinde v Atlasu není) |
| Otisk znalostí | — | malý soukromý pomocník v `SkillBars` |
| AI odpověď | karta odpovědi společného hledání (citace, podklady) | znovupoužít |
| Barvy kategorií | tokeny `--cat-*` v `refresh.css` | nové tokeny |

Pravidla: všechny texty témat a kategorií jsou inline Markdown (projekce na prostý text pro hledání a `title`); hover jen barva
a stín (bubliny: obrys a stín, žádné zvětšení); fokus 2 px; pohyb jen tokeny (přiblížení mapy `--atlas-motion-slow`, při omezeném
pohybu bez animace `viewBox`); `@container workspace-content` pro fasety, řádky a mapu/seznam; ověřit 1280–3440 px, 390 px,
s dokem i bez, tmavý režim.

## 8. Migrace, záloha, testy

- **Migrace** (jedna, nová): `TopicCategory` + `Tag.CategoryId` + 5 výchozích kategorií; `SkillRating.Level` smí být `NULL`
  (potvrzení) s novou kontrolou a kontrolou viditelnosti (`Level NULL` ⇒ ne `private`). Test (`FluentMigrationTests`) nad
  existujícími štítky, aliasy, vazbami a hodnoceními: nic se nezmění, kategorie `NULL`, efektivní kategorie „Nezařazeno“, všechna
  stará hodnocení mají úroveň.
- **Žádný background job**: kategorie se nepřevádí; první zařazení kořenů udělá správce nebo AI návrh.
- **Záloha:** `TopicCategory` do `InstallationModules` (plain), formát zálohy beze změny verze (nová tabulka je volitelná při obnově).
- Kód, který dnes čte `SkillRating.Level` jako povinné (souhrn, průměr, `atlas_get_skills`, export), musí `NULL` přeskočit v průměru
  a započíst v počtu potvrzení.
- **Testy** (každý s důvodem): server — rozbor věty (3 věty cs: téma + kontext, víc témat, úroveň slovem), efektivní kategorie
  po řetězu `part_of`, skóre (pořadí dvou lidí se stejnou úrovní: víc potvrzení a čerstvější vyhraje; anonymní potvrzení nemění
  čerstvost), potvrzení bez úrovně nevstoupí do průměru a počítá se po pásmech, anonymita v matici a mapě (stejná čísla jako dok),
  batch zápis v jedné transakci a bez změny `UpdatedAt` u neposlaných řádků; web — `SkillListEditor` klávesnice (1–5, Del,
  Ctrl+Enter), parsování „C# 4, Docker 3“, `SkillMap` deterministické rozložení bez překryvu; prohlížeč — jeden průchod:
  hledat → otevřít osobu → potvrdit → ohodnotit → uložit.

## 9. Rozhodnutí vlastníka (2026-11-30)

1. **Obrazovka:** záložka Knihovna → Kontakty se přejmenuje na **Lidé a znalosti** se čtyřmi pohledy (Kdo umí…, Mapa, Matice,
   Adresář); **žádná nová položka v postranním panelu**.
2. **Kategorie:** varianta B (kategorie na tématu, dědění po „je součástí“), pět výchozích kategorií. Číselník spravuje **správce
   wiki**; téma do kategorie smí zařadit **každý přihlášený** (audit, „Zpět“).
3. **Barvy štítků stránek** se v 5.3 nemění; barvy kategorií jen v Lidé a znalosti.
4. **Matice** je viditelná **všem**.
5. **„Kde chybí experti“ / pokrytí** jen v pohledu **Matice**, ne na hlavní obrazovce ani v Mapě.
6. **Aktuálnost:** žádné připomínky „Platí stále?“ (ani v editoru, ani upozorněním). Datum zápisu/změny se eviduje a spolu s počtem
   kolegů, kteří znalost potvrdili, určuje pořadí („ala LinkedIn“) — § 4.1, včetně lehké akce **Potvrdit** bez úrovně.
7. **„Chci se naučit“:** ne v 5.3 → Později.
8. **Oddělení:** zcela mimo rozsah (žádná faseta, žádné „časté ve vašem oddělení“).
9. **AI odpověď** v Kdo umí… přes existujícího asistenta (zúžené nástroje, cituje lidi a stránky); bez AI klasické hledání.
10. **Kódové jméno:** **Vivid Vanilla**, značka `vanilla`.

**Později (ne v 5.3):** „Chci se naučit“ (zájem o téma; úroveň 0 nebo příznak), barva kategorie u štítků stránek, oddělení
jako faseta a zdroj návrhů. (Podobnost témat přes embeddingy už není „později“: je jádrem 5.3, § 3a.)

**Zamítnuto:** připomínky aktuálnosti hodnocení (v editoru i upozorněním).

## 9a. Otevřené otázky (kolo 4, 2026-11-30)

Zapracováno z kola 4: úloha je situační (žádní lidé ve Vše, žádné nové záložky stránky ani prostoru), neutrální úrovně.

1. **IA (§ 3.0):** doporučeno nově **A** — Knihovna → Lidé (přejmenované Kontakty), bez položky v panelu. Souhlas? (Rozhodnutí 1
   v § 9 tím zůstává v platnosti, jen se záložka jmenuje „Lidé“.)
2. **Ctrl K:** čtvrtý režim **Kdo umí** s prefixem `@` (§ 3.2) — souhlas s režimem i se znakem `@`? (Alternativy a proč ne: § 3.2.)
3. **Štítek na stránce:** klik na štítek dnes vede rovnou na stránky se štítkem; nově otevře menu **Stránky se štítkem · Kdo to umí**
   (jeden klik navíc pro dnešní cestu). Souhlas, nebo nechat klik a „Kdo to umí“ dát jen do menu akcí štítku (Ctrl+. / pravé tlačítko)?
4. **Úrovně:** 1 Základy · 2 Prakticky · 3 Samostatně · 4 Pokročile · 5 Expert (§ 4) — vyhovují? Mění se i v 5.1 kartě kontaktu.
5. **Kontakt jedním klikem:** e-mail (mailto) a telefon (tel) stačí, nebo i obecné pole „chat“ (URL) kontaktu?
6. **„Kde působí“** v doku osoby z revizí za 12 měsíců (jen stránky, které čtenář smí číst) — v pořádku?
7. **Příbuzná témata pro uživatele s vypnutou AI (§ 3a.5):** ukázat předpočítané sousedy témat (doporučeno), nebo skrýt jako
   „Související stránky“?
8. **Vrstvy (§ 3a.4):** přesní vždy nad příbuznými, 3 + 2 v režimu Kdo umí, práh 0,80 / „Možná také“ 0,70 s kalibrací — souhlas?
9. **„Píše o tom“** (lidé jen podle stránek blízkých dotazu) jako třetí vrstva v režimu Kdo umí, nebo jen v Knihovně → Lidé?

## 10. Pořadí práce

Pořadí podle cíle § 0a: nejdřív to, co vede k člověku odkudkoli, pak procházení.

0. **Index témat (§ 3a):** `TopicEmbedding`, `TopicNeighbor`, job `skills.topic-index`, složený klíč s „sharp/plus/dot“,
   ruční `part_of` i nahoru, vrstvy a `relevance` v SQL souhrnu, kalibrace prahu na generaci. Bez toho hlavní cesta najde jen
   přesně zapsaná témata.
0b. **Hlavní cesta (situační):** řádek kandidáta a dok osoby („Proč“, kontakt, Kde působí), režim **Kdo umí** v Ctrl K
   (`SearchModeSwitch`, `@`, `GET /skills/people`), menu štítku **Kdo to umí** a položka menu prostoru, **Lidé z odpovědi** jen
   na otázku po člověku, záložka Knihovna → Lidé, neutrální úrovně (i v 5.1 textech). Prototyp v galerii se pak smaže nebo
   převede na příklady nových komponent.
1. Migrace (kategorie, `Tag.CategoryId`, `SkillRating.Level NULL`), efektivní kategorie, tokeny barev, správa kategorií,
   zařazení v doku tématu, záloha.
2. Skóre § 4.1 v souhrnu (SQL) + Potvrdit (endpoint, dok osoby) + `GET /skills/people` s rozborem věty a fasetami + obrazovka
   Kdo umí… (bez AI) + přejmenování záložky a přesměrování trasy + dok osoby po kategoriích.
3. `SkillListEditor` + batch zápis (nahradí `SkillRatePanel`).
4. `SkillMap` (nahradí `SkillGraph`) a `GET /skills/map`.
5. `SkillMatrix` s pokrytím a porovnáním, přehled (`/skills/insights`).
6. AI odpověď v Kdo umí… (asistent se zúženými nástroji), MCP změny (§ 6), galerie (nové komponenty s „kdy použít“).
7. Vydání **5.3 · Vivid Vanilla**: značka `tooling/brand/vanilla-mark.mjs` (kopie `pear-mark.mjs` s vlastní geometrií pro
   `wireframe-mark.mjs`) zapíše `src/Atlas.Web/src/assets/brand/vanilla.svg`; „Co je nového“ v `src/Atlas.Web/release-notes/5.3.0.md` (a `5.3.0.en.md`)
   s řádky `codename: Vivid Vanilla` a `mark: vanilla` a sekcí `### Hlavně` (jedna věta, nejvýš šest zvýraznění); CHANGELOG
   `## 5.3 · Vivid Vanilla`; verze podle AGENTS.md („Branches and releases“).
