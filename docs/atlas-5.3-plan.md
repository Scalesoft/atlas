# Atlas 5.3 — implementační plán

Stav: **rozhodnutí vlastníka 2026-11-30 v § 9** (pět kol, poslední: „nekomplikovat to“). Prototypy všech pěti částí jsou odladěné a sloučené.
**Znalosti (§ 0–7, kroky 1–6 z § 8) jsou postavené** (2026-12-01); odchylky od návrhu a co zbývá je v § 8a.

Kódové jméno: **Vivid Vanilla** (vanilka je plod orchideje). Značka: `vanilla`.

Obsah verze:

1. **Lidé a znalosti** (§ 0–7) — hlavní téma.
2. **Obrázek v záhlaví stránky** (§ 7a) — volitelný obrázek, který se rozplývá do stránky.
3. **Požadavky: Kdo, závislosti a blokace** (§ 7b) — snazší zápis, beze změny dat.
4. **Požadavky: Kanban** (§ 7c) — čtvrtý krok posuvníku Detail.
5. **Značka Vivid Vanilla** (§ 7d) — animovaná orchidej a trs duhových lusků.

Všechny prototypy jsou sloučené na větvi `feature/atlas-5.3` a v jedné galerii (`/?gallery=1`).

Prototypy:

- **V aplikaci:** prototyp `people53` nahradily skutečné komponenty; galerie `/?gallery=1#/gallery/skills` („Znalosti“) je ukazuje nad
  lokálními daty s „kdy použít“ u každé.
- **Samostatné HTML (zápis, mapa, adresář):** [prototypes/skills-5.3.html](prototypes/skills-5.3.html) (`#entry`, `#map`, `#dir`).

Screenshoty v [prototypes/skills-5.3/](prototypes/skills-5.3/): `01–10` a `ia-*` dnešní stav, `g*` prototyp v aplikaci, `p*` HTML.

## 0. Cíl

**Zaznamenat, kdo co umí, a rychle ho najít a oslovit.** Od otázky („kdo ví něco o informovaných souhlasech?“) po „tohle je ten
člověk, takhle ho kontaktuju“. 5.3 je nejmenší verze, která to dělá dobře; všechno ostatní je v § 10 Později.

Mapa znalostí z 5.1 ([skills-design.md](skills-design.md)) má dobrý základ (téma = štítek, aliasy, sloučení, vazby, hodnocení
s anonymitou). Chybí: témata, která se nejmenují přesně stejně (C# vs. .NET, „GDPR souhlasy“ vs. „Informované souhlasy“), hledání
lidí v obyčejném hledání, rychlý nepovinný zápis a čitelný přehled.

## 1. Dnešní stav (lokální instance 5.3.0-dev, 15 lidí, 40 témat, 305 hodnocení)

| Kde | Problém | Screenshot |
|---|---|---|
| Ctrl K | Téma najde štítek a stránky, **ne lidi**; člověka jen podle jména. | [ia-06](prototypes/skills-5.3/ia-06-paleta-tema.png), [ia-07](prototypes/skills-5.3/ia-07-paleta-osoba.png) |
| Knihovna → Kontakty | Adresář bez znalostí; hledání tématu ukáže úzké nesourodé karty (e-mail se láme), jen jedno téma, bez filtrů. | [01](prototypes/skills-5.3/01-kontakty-adresar.png), [02](prototypes/skills-5.3/02-kdo-umi-tema.png) |
| Mapa znalostí | Force graf: překrývající se popisky, přetéká rámeček, jedna barva, bez shluků; se 60 tématy klubko. | [04](prototypes/skills-5.3/04-mapa-znalosti-graf.png), [10](prototypes/skills-5.3/10-galerie-stovky-temat-graf.png) |
| Seznam místo grafu | Dlouhý, neseskupený, pod koncem prázdná plocha. | [05](prototypes/skills-5.3/05-mapa-znalosti-seznam.png) |
| Osoba v doku | Pruhy jen podle `part_of`, zbytek „Další“. | [06](prototypes/skills-5.3/06-osoba-v-doku.png) |
| Ohodnotit | Popover přes kartu i dok, ořízne se; jedno téma na uložení; u tématu s mou 5 předvybere 3. | [07](prototypes/skills-5.3/07-ohodnotit-panel.png) |
| Našeptávač tématu | Dobrý, ponechat (víc témat najednou). | [08](prototypes/skills-5.3/08-ohodnotit-naseptavac.png) |
| Příbuzná témata | Jen trigram ≥ 0,4 a ruční `part_of` dolů (.NET najde C#, C# nenajde .NET). | — |
| Úrovně | „Učí ostatní“, „Pracuje s tím“ znějí jako role a hodnocení člověka. | [02](prototypes/skills-5.3/02-kdo-umi-tema.png) |

## 2. Data

### 2.1 Kategorie témat (varianta B)

```sql
CREATE TABLE "TopicCategory" ("Id" uuid PRIMARY KEY, "Name" varchar(48) NOT NULL, "Tone" text NOT NULL, "Icon" text NULL,
  "Order" int NOT NULL, "CreatedAt" timestamptz NOT NULL, "CreatedById" uuid NOT NULL);
ALTER TABLE "Tag" ADD COLUMN "CategoryId" uuid NULL REFERENCES "TopicCategory"("Id") ON DELETE SET NULL;
```

- Pět výchozích (migrace): Technologie · Obor a legislativa · Procesy a řízení · Produkty a systémy · Komunikace a jazyky.
- Téma bez kategorie ji **dědí** po `part_of` (C# → .NET → Technologie), počítá se v SQL; „Nezařazeno“ = `NULL` bez dědění.
  Návrh pro nezařazené: většinová kategorie 5 nejbližších sousedů podle embeddingu (§ 3), jen návrh.
- Číselník spravuje **správce wiki**; zařadit téma smí **každý přihlášený** (audit `topic.categorize`, toast „Zpět“).
- Barvy kategorií jen v Lidé a znalosti (tokeny `--cat-*`); štítky stránek se nemění. Prototyp používá tóny štítků.
- Varianty A (kategorie jen z vazeb) a C (víc kategorií na téma) zamítnuty: kořenová témata by se nabízela jako štítky, resp. shluky
  by nebyly jednoznačné.

### 2.2 Zápis, úroveň a skóre

Evidence znalostí je **nepovinná**: zaznamenává se, kdo na jakých tématech pracoval, nic víc (vlastník, kolo 9). Potvrzování
znalostí kolegy („Potvrdit“, doporučení, počty potvrzení) v 5.3 **není**.

- Záznam = osoba, téma, volitelně produkt (§ 2.4), **volitelně úroveň**, poznámka a datum. Stačí zapsat téma; úroveň lze doplnit
  kdykoli, nebo nikdy. Migrace: `SkillRating.Level NULL` (`CHECK ("Level" IS NULL OR "Level" BETWEEN 1 AND 5)`).
- Hodnocení z 5.1 zůstávají, jak jsou (úroveň, viditelnost, poznámka, anonymita: práh K = 3); 5.3 k nim nic nepřidává, počty
  hodnotitelů neukazuje a do pořadí je nepočítá. Záznam bez úrovně do průměru 5.1 nevstupuje.
- **Skóre znalosti** pro řazení (osoba P, téma T, jak je vidí čtenář):
  `skóre = L × (0,5 + 0,5 · e^(−měsíce / 24))`
  - L = úroveň (5.1 souhrn: sdílený vlastní odhad a průměr kolegů nad prahem); záznam bez úrovně → L = 2 („používá v praxi“).
  - Měsíce = od posledního viditelného data (vlastní záznam, podepsané hodnocení, revize P na stránce s tématem).
- **Žádný tlak na vyplnění:** žádné připomínky („Platí stále?“, „Doplňte své znalosti“), upozornění, procenta vyplněnosti, odznaky
  ani výzvy na prázdném profilu. Prázdný profil ukáže jen nenápadné tlačítko „Upravit znalosti“. Datum zápisu se jen eviduje;
  uloží se jen změněné řádky, takže `UpdatedAt` nepřeskočí.

### 2.3 Úrovně: tečky

Úroveň se ukazuje **jen tečkami** (1–5). Slovo je jen v popisku teček (`title`, `aria-label`) a v nápovědě editoru:
**1 Základy · 2 Prakticky · 3 Samostatně · 4 Pokročile · 5 Expert** (zná základy · používá v praxi · zvládá běžnou práci samostatně ·
řeší i složité případy · hluboká a široká znalost). Mění se i texty 5.1 (`i18n/contacts-ui.ts` `skills.levels`, en Basics ·
Practical · Independent · Advanced · Expert) a popis škály v MCP. Řádek metadat obsahuje jen fakta („Aktualizováno před 2 měsíci“,
u záznamu bez úrovně „Úroveň neuvedena · …“ a žádné tečky), viz § 4.5.

### 2.4 Znalost v produktu (kontext)

Znalost tématu často platí jen v jednom produktu: „Informované souhlasy v Portálu pacienta“ je jiná znalost (a jiná úroveň) než
tytéž souhlasy v jiném portálu nebo obecně. A produkty se tématy silně překrývají (dva portály nad týmž oborem).

- **Model:** hodnocení dostane volitelný **kontext** = téma produktu nebo systému (`SkillRating.ContextTagId NULL`, typicky téma
  z kategorie Produkty a systémy). Jedinečnost `(kontakt, hodnotitel, téma, kontext)`: tatáž osoba může mít téma obecně (bez
  kontextu) i v několika produktech, každé s vlastní úrovní, poznámkou a datem. Skóre (§ 2.2) se počítá pro každou dvojici zvlášť.
- **Proč ne složená témata** („Informované souhlasy v Portálu pacienta“ jako štítek): téma × produkt by se násobilo, štítky stránek
  by se zaplevelily a obecné téma by své lidi ztratilo. Kontext nechává obě témata čistá.
- **Hledání:** produkt jmenovaný vedle tématu („souhlasy v Portálu pacienta“) je kontext, ne druhé téma. Pořadí uvnitř přesné shody:
  nejdřív **týž produkt** (vždy nahoře, jako přesná shoda před příbuznou), pak podle skóre × váha kontextu: obecná znalost 0,9,
  **překrývající se produkt** podobnost² (embeddingy produktů, § 3: Portál ordinace 0,88 → 0,77, štítek „Příbuzný produkt · 0,88“),
  jiný produkt 0,5. Bez kontextu v dotazu rozhoduje nejlepší skóre osoby u tématu, kdekoli; řádek ukáže, v jakém produktu.
  [g18](prototypes/skills-5.3/g18-lide-tema-v-produktu.png), [g19](prototypes/skills-5.3/g19-osoba-pribuzny-produkt.png),
  [g20](prototypes/skills-5.3/g20-paleta-tema-v-produktu.png).
- **Překryv produktů** se nespravuje ručně: sousedé produktů z indexu témat (§ 3) stačí; ruční vazba „souvisí“ z 5.1 ho jen posílí.
- **Shluky:** téma počítá osobu jednou, ať je znalost obecná nebo v produktu; produkt počítá osoby, které ho znají nebo v něm znají
  něco. Téma se tak ve shlucích neopakuje po produktech.
- **Zápis:** řádek editoru má volitelné „v produktu…“ (výběr tématu z Produktů a systémů); tentýž řádek lze přidat znovu s jiným
  produktem. V doku se znalost ukazuje jako „Informované souhlasy · Portál pacienta“.

## 3. Příbuzná témata (embeddingy)

Najít člověka nesmí záviset na tom, že někdo napsal přesně to téma. „Csharp“ najde lidi s **C#** a pak i s **.NET**; „informované
souhlasy“ i lidi s „Consent management“, „GDPR souhlasy“, „Etická komise“. Ruční aliasy a vazby zůstávají jako přesné přepisy.

**Co existuje** (`Features/AiIndex`): stránky jako `vector(1024)`, HNSW kosinus, generace podle profilu embeddingů; jeden poskytovatel
na instalaci (OpenAI-kompatibilní, bge-m3 / Qwen3-Embedding / OpenAI 1024); embedding dotazu je živé volání s cache 10 min;
`PageNeighbor` = předpočítaní sousedé stránek. Témata embedding nemají.

**Návrh:**

- **Vektor tématu** (v aktivní generaci): text „{název}. Také: {aliasy}. Je součástí: {širší}. Kategorie: {kategorie}. Stránky:
  {≤ 10 titulků stránek se štítkem}“, od tří stránek smíchaný 60/40 s průměrem centroidů těch stránek (SQL, bez modelu).
  Tabulky `TopicEmbedding(GenerationId, TagId, TextHash, Vector)` a `TopicNeighbor(GenerationId, TagId, NeighborTagId, Rank ≤ 20,
  Similarity)`, jako `PageNeighbor`.
- **Pravopis bez aliasu:** složený klíč 5.1 čte „sharp“ jako `#`, „plus“ jako `+`, „dot“ jako „.“ — Csharp = C sharp = C#.
- **Směry:** dolů ruční `part_of` (5.1, váha 0,9, „přes C#“); **nahoru** ruční `part_of` nově taky („širší téma“, váha 0,8 —
  funguje i bez embeddingů); **do strany** sousedé podle embeddingu.
- **Pořadí:** skóre osoby = skóre znalosti × relevance, relevance 1 přesně, 0,9 užší ručně, max(0,8; s²) širší ručně, s² příbuzné
  (0,90 → 0,81). **Přesní jsou vždy nad příbuznými**; uvnitř skupiny rozhoduje skóre. Příklad: Šimek C# 5 → 7,7; Vlček jen .NET 5
  (podobnost 0,90) → 6,4, a je ve skupině příbuzných.
- **Prahy:** ≥ 0,80 příbuzné (osoby se zobrazí, štítek „Příbuzné téma · 0,90“); 0,70–0,80 pouze návrh tématu (čip bez osob);
  pod 0,70 nic.
- **AI vypnutá u uživatele:** sousedé témat se ukazují (vlastnost instalace, modelu se nic neposílá); embedding **dotazu**
  (téma podle významu, když text nesedí na žádný název ani alias) jen se zapnutou AI.
- **Bez poskytovatele embeddingů:** názvy, aliasy, složený klíč, ruční vazby oběma směry, trigram pro návrh duplicit („Možný duplikát“). „GDPR
  souhlasy“ k „Informovaným souhlasům“ jen ruční vazbou.
- **Výpočet:** job `skills.topic-index` (`Schedule = FromData`, fronta `TopicIndexTask`, krok 64 témat v jednom volání, checkpoint),
  když se změní text tématu (nové, alias, přejmenování, sloučení, širší téma, kategorie, titulky jeho stránek — porovnání přes
  `TextHash`); sousedé po kroku a denně v `ai-index.maintenance`; nová generace přepočítá i témata. Stovky až tisíce témat ≈
  desítky volání, sekundy. Test jobu nad existujícími štítky, druhý běh nic nemění.
- **Stejný index použije:** našeptávač při zápisu („Existující téma: .NET · 0,90“ nad „Nové téma …“) a „Možný duplikát → Sloučit“
  (≥ 0,93).

Prototyp: [g5](prototypes/skills-5.3/g5-paleta-csharp.png), [g8](prototypes/skills-5.3/g8-lide-csharp-pribuzne.png),
[g9](prototypes/skills-5.3/g9-lide-podle-vyznamu.png), [g10](prototypes/skills-5.3/g10-bez-indexu-csharp.png) (bez indexu).

## 4. Kde a jak

### 4.1 Hledání Ctrl K: znalosti jako další skupina výsledků

Dotaz na téma je hledání v jiném druhu dat. Když dotaz jmenuje téma (název, alias, složený klíč, věta, nebo s AI podle významu),
výsledky dostanou skupinu **Znalosti · téma**: nejvýš **3 kompaktní řádky** jako ostatní skupiny (avatar, jméno, tečky úrovně;
druhý řádek funkce · organizace · metadata; u příbuzného tématu jeho název a podobnost), řádek „Příbuzná témata: .NET 0,90 …“ a
odkaz **Zobrazit všechny výsledky (n)** do Knihovny → Lidé. Skupina se řadí jako ostatní (`orderSearchGroups`): stránka, jejíž
titulek je přesně dotaz, ji předběhne. Enter dělá to, co horní řádek. Žádný režim, žádný prefix. Osoba podle jména (skupina
Kontakty) jako dnes. Prototyp: [g2](prototypes/skills-5.3/g2-paleta-znalosti.png) → [g3](prototypes/skills-5.3/g3-osoba-v-doku.png),
[g4](prototypes/skills-5.3/g4-paleta-tema.png), [g6](prototypes/skills-5.3/g6-paleta-jmeno.png), telefon
[g12](prototypes/skills-5.3/g12-telefon-paleta.png) → [g13](prototypes/skills-5.3/g13-telefon-osoba.png).

**Bez AI** rozbor věty běží na serveru bez modelu: témata (název, alias, kmen slova: „informovaných souhlasech“), kontext
(organizace řadí své lidi první), úroveň („expert“ → 4+). Zeptat se (AI) a asistent zůstávají; asistent jen dostane lepší
`atlas_find_experts` (§ 5) a osoby jmenuje, když se na ně uživatel ptá.

### 4.2 Knihovna → Lidé

Záložka Knihovny **Lidé** (přejmenované Kontakty; trasa `#/library/people`, stará `#/library/contacts?q=` přesměruje), žádná položka
v postranním panelu. **Bez pohledů:** pod záložkami Knihovny je jen pole „Hledat podle znalostí“ (téma, jméno nebo organizace);
druhá řada záložek ani přepínač pohledů nejsou (vlastník, kolo 7: dvě řady záložek nad sebou plýtvaly místem na výšku).

- **Prázdné pole = shluky znalostí:** karta na kategorii v její barvě (horní pruh, tečka, název, počet osob), uvnitř témata jako
  štítky s počtem osob; sytost štítku roste s počtem osob, pořadí podle počtu. Karty se skládají do mřížky podle místa
  (`auto-fill`), na telefonu pod sebou. Klik na téma ho vyhledá. Nahrazuje mapu bublin i force graf 5.1: žádné SVG, žádná knihovna,
  celé z klávesnice a čtečky (seznamy tlačítek). [g14](prototypes/skills-5.3/g14-lide-shluky.png),
  [g15](prototypes/skills-5.3/g15-lide-shluky-tmavy.png), [g16](prototypes/skills-5.3/g16-telefon-shluky.png).
- **Téma:** nadpis = štítek tématu v barvě kategorie s počtem osob; řádky osob (`SettingsList`) mají tečky hned za jménem
  (téma se v řádku neopakuje), pod nimi funkce · organizace a jeden řádek metadat. Pod tím oddíl **Příbuzná témata** (štítky
  s podobností, klik je vyhledá; osoby řazené za přesnou shodou). Řádek „Hledané téma:“ jen když dotaz nese víc než téma
  (organizace, úroveň, shoda podle významu). Filtry Úroveň · Kategorie · Organizace v `FilterMenu` vedle pole.
  [g7](prototypes/skills-5.3/g7-knihovna-lide.png), [g8](prototypes/skills-5.3/g8-lide-csharp-pribuzne.png).
- **Jméno, funkce nebo organizace = adresář:** skupina „Osoby“, každá osoba jednou se svým nejlepším tématem
  ([g17](prototypes/skills-5.3/g17-lide-jmeno.png)); úpravy kontaktu, Koš a Možné duplicity zůstávají v menu Knihovny jako dnes.
- **Správa tématu** (aliasy, kategorie, vazby, „Možný duplikát → Sloučit“): štítek v nadpisu výsledku otevře dok tématu.

Proč kategorie a ne automatické shluky z embeddingů: barva musí být stálá (shluky z vektorů se s každým novým tématem a generací
indexu přeskupí a barvy by „přeskakovaly“) a pojmenovaná (shluk z vektorů název nemá). Embeddingy shlukům pomáhají jinak: navrhnou
kategorii nezařazeného tématu (§ 2.1) a příbuzná témata ve výsledku (§ 3).

**Matice nezůstává** (Později): porovnávání lidí a pokrytí expertů je manažerský pohled, ne „najít a oslovit“; najít člověka
zvládne hledání s filtry a shluky.

### 4.3 Osoba v doku

Klik na osobu kdekoli otevře týž dok (`WorkspaceSidePanel`): karta kontaktu, **E-mail** · **Telefon** · Kopírovat e-mail,
**Shoda s dotazem** (téma, tečky a produkt, příbuzné téma nebo produkt a podobnost, Poznámka, Aktualizováno, stránky s autorstvím
nebo zmínkou), pak **Znalosti** — pruhy po kategoriích, uvnitř podle skóre; témata bez úrovně pod nimi jedním řádkem „Bez úrovně: …“.
[g3](prototypes/skills-5.3/g3-osoba-v-doku.png), [g11](prototypes/skills-5.3/g11-tmavy-osoba.png).

### 4.4 Zápis znalostí

**Upravit znalosti** (vlastní v doku osoby a v profilu; u jiné osoby, typicky externího kontaktu bez účtu) otevře v doku jeden editor seznamu místo popoveru
`SkillRatePanel` ([p12](prototypes/skills-5.3/p12-moje-znalosti-hromadne.png), [p18](prototypes/skills-5.3/p18-hodnotit-kolegu.png)):

- Pole „Přidat téma…“ = dnešní `TopicField` (existující téma a alias první, embedding návrh, „Nové téma“ poslední) a **víc najednou**
  („C# 4, Docker 3, Scrum“, i vložení řádků). Návrhy jedním klikem: Témata vlastních stránek (5.1) a Související témata.
- Řádky po kategoriích: název, volitelně „v produktu…“ (§ 2.4), pět tlačítek úrovně, **nepovinných** (klávesy 1–5, ←/→, opětovný
  klik úroveň zruší; popis úrovně v nápovědě), odebrat. Uložit jde i bez úrovně; validace úroveň nikdy nevyžaduje; aktivní řádek rozbalí
  Poznámku a Viditelnost (Viditelné všem / Soukromé; u jiné osoby Anonymně / Podepsaně / Soukromé). ↑/↓, Del, Ctrl+Enter uložit, Esc zavřít s dotazem při neuložených změnách.
- Uložit výslovně („Uložit 3 změny“) jedním požadavkem, toast „Zpět“. U jiné osoby je vidět viditelný souhrn.

### 4.5 Texty a tón

Formální, věcné, popisné texty jako v podnikovém adresáři: bez první osoby, bez oslovení, bez hodnocení člověka. Název funkce
v UI: **Znalosti** (kód zůstává `skills`).

| Dříve | Nyní |
|---|---|
| Kdo umí… (pohled, pole) | Znalosti · pole „Hledat podle znalostí“ |
| Lidé · Informované souhlasy (skupina Ctrl K) | Znalosti · Informované souhlasy |
| Umí (sekce osoby) | Znalosti |
| Proč právě Tomáš | Shoda s dotazem |
| potvrdilo nejméně 6 kolegů · doporučuje … | (nic: potvrzování v 5.3 není) |
| — (téma bez úrovně) | Úroveň neuvedena |
| „konfiguračně, Orion“ | Poznámka: konfiguračně, Orion (jen v doku) |
| aktualizováno před 3 měsíci | Aktualizováno před 3 měsíci |
| Napsat e-mail · Zavolat | E-mail · Telefon |
| Rozumím: | Hledané téma: |
| kontext Nemocnice Orion · úroveň 4+ | Organizace: Nemocnice Orion · Úroveň: 4+ |
| Včetně příbuzných: | Příbuzná témata: |
| příbuzné · 0,90 · širší téma · přes C# | Příbuzné téma · 0,90 · Širší téma · Užší téma: C# |
| Všichni (12) v Knihovna → Lidé | Zobrazit všechny výsledky (12) |
| Nikoho jsme nenašli · Zkuste jiné slovo | Žádné výsledky |
| externí | Externí kontakt |
| Ohodnotit · Upravit moje znalosti | Upravit znalosti |
| Umíte to? · jedno kliknutí zapíše | Vlastní úroveň · nezapsáno |
| Kdo to umí (dok tématu) | Osoby se znalostí tématu |
| Z vaší práce · Souvisí s tím, co umíte | Témata vlastních stránek · Související témata |
| Kdo to uvidí: Všichni / Jen já · S mým jménem | Viditelnost: Viditelné všem / Soukromé · Podepsaně |
| jak: např. konfiguračně… · Zvolte úroveň 1–5 | Poznámka, např. … · Úroveň nezvolena |
| Co znamenají úrovně | Popis úrovní |
| Možná totéž → Sloučit · Myslíte .NET? | Možný duplikát → Sloučit · Existující téma: .NET |
| Učí ostatní, Pracuje s tím, Do hloubky (slova v řádcích) | jen tečky; popisek Základy · Prakticky · Samostatně · Pokročile · Expert |

## 5. Server, API, MCP

| Co | Kde |
|---|---|
| Kategorie | `TopicCategory`, `Tag.CategoryId`; `GET/POST/PUT/DELETE /skills/categories` (WikiAdmin), `PUT /skills/topics/{id}/category` (každý, audit) |
| Osoby podle znalostí | `GET /skills/people?q&category&minLevel&organization&context`: rozpoznané téma a produkt z `q`, osoby ve dvou skupinách (přesná shoda, příbuzná témata) se skóre, metadaty a e-mailem, filtry s počty. Hledání Ctrl K vrací tutéž odpověď (limit 3) jako svou skupinu `skills`, jen když `q` jmenuje téma. |
| Zápis | `PUT /contacts/{id}/skills/batch` `[{topic, context?, level|null, note, visibility}]`, jedna transakce |
| Shluky | `GET /skills/map?organization&minLevel` (témata s počtem lidí a kategorií, po kategoriích) |
| Index témat | `TopicEmbedding`, `TopicNeighbor`, `TopicIndexTask`, job `skills.topic-index` |
| MCP | `atlas_find_experts`: příbuzná témata, skupina a podobnost, skóre, kategorie; `atlas_rate_skill`: `items[]`, úroveň nepovinná; nový `atlas_set_topic_category`; `atlas_get_skill_graph` vrací kategorie |

Anonymita 5.1 platí všude (pásma, práh K = 3); záznam bez úrovně do průměru nevstupuje. Výkon: jedno SQL nad `SkillRating`,
`Tag`, `TopicNeighbor` a CTE kategorií; cíl < 150 ms pro 300 lidí × 1 000 témat.

## 6. Komponenty

| Potřeba | Komponenta |
|---|---|
| Řádek osoby (jméno, funkce · organizace, téma a tečky, metadata, e-mail) | **nový `PersonCandidateRow`** (prototyp `WhoKnowsRow`, varianta `dense` pro Ctrl K) |
| Skupina v Ctrl K | stávající skupiny palety a `orderSearchGroups` |
| Dok osoby | `WorkspaceSidePanel`, `ContactCard`, `SkillBars` po kategoriích (rozšíření o „Shoda s dotazem“ a kontaktní tlačítka) |
| Tečky úrovně | `SkillLevelDots` + popisek (`role="img"`, `aria-label`, `title`) |
| Editor znalostí | **nový `SkillListEditor`** (nahrazuje `SkillRatePanel`: seznam s klávesnicí a hromadným uložením je jiná odpovědnost) |
| Shluky znalostí | **nový `SkillClusters`** (nahrazuje `SkillGraph`: karta kategorie se štítky témat; graf ani SVG) |
| Filtry, hledání | `FilterMenu`, `SearchField`, `useSearchKeys` (žádný přepínač pohledů) |

Texty témat a kategorií jsou inline Markdown; hover jen barva a stín; fokus 2 px; pohyb tokeny; `@container workspace-content`.

## 7. Migrace, záloha, testy

- Jedna migrace: `TopicCategory` (+ 5 řádků), `Tag.CategoryId`, `SkillRating.Level NULL` s novými kontrolami, `SkillRating.ContextTagId NULL` (jedinečnost včetně kontextu), `TopicEmbedding`,
  `TopicNeighbor`, `TopicIndexTask`; po migraci se zařadí všechna témata do fronty (`JobRun` queued). Test nad existujícími štítky
  a hodnoceními: nic se nezmění, stará hodnocení mají úroveň.
- Záloha: `TopicCategory` do `InstallationModules`; embeddingy a sousedé se neukládají, přepočítají se.
- Testy: rozbor věty (téma + kontext, úroveň slovem, Csharp), skóre (vyšší úroveň a čerstvější vyhraje; bez úrovně = 2,
  filtr „4+“ ho vynechá), přesní nad příbuznými a C# → .NET, záznam bez úrovně mimo průměr, batch zápis, job témat (druhý běh nic nemění), `SkillListEditor`
  z klávesnice, `SkillClusters` z klávesnice, jeden průchod v prohlížeči: Ctrl K → osoba → E-mail.

## 7a. Obrázek v záhlaví stránky

Specifikace, screenshoty a varianty: [page-header-cover.md](page-header-cover.md). Postaveno (krok 8.7); příklad v galerii
`/?gallery=1#/gallery/page-header` (`src/Atlas.Web/src/components/dev/PageHeaderExample.vue`).

Obrázek leží za horní částí stránky, název stojí na jeho spodní části a obrázek se rozplývá do pozadí. Nikdy není povinný.
Skládá existující komponenty (`SpaceCoverImage`, `SpaceCoverGallery`, `AppearancePicker`, `OptionPills`, `SettingsRow`,
`InlineReveal`); nový výběr ani nové úložiště souborů nevzniká.

- **Prostor** (Nastavení prostoru › Obecné, pod obrázkem prostoru): „Obrázek v záhlaví stránek“ — **Bez obrázku** (výchozí) ·
  **Obrázek prostoru**.
  Aktualizace tak žádnou existující stránku nezmění. Ukládá se s formulářem Obecné (Uložit), ne hned jako obrázek prostoru.
- **Stránka** (panel Vzhled, pod ikonou a barvou): **Podle prostoru** (výchozí) · **Vlastní obrázek** (kresba z katalogu, nebo
  obrázek z příloh stránky s přepínačem „Sladit do barev prostoru“) · **Bez obrázku**. Použít / Zrušit jako dnešní ikona.
- **Vzhled:** šířka celé pracovní plochy se stropem `--atlas-page-max`, za ním se boky rozplynou; pevná výška
  `clamp(150px, 19cqi, 280px)`, na telefonu 132 px; rozplynutí maskou (`mask-image`), název v barvě textu se září, fotografie
  v tmavém motivu ztlumené; pozdní obrázek se prolne, nic neposkočí; bez obrázku v tisku a PDF.
- **Data** (jedna migrace, výchozí hodnoty nic nemění): `Space.PageHeaderImage` (`Off` / `SpaceCover`, výchozí `Off`);
  `PageDecoration` + `HeaderImage` (`Inherit` / `Catalog` / `Attachment` / `None`, výchozí `Inherit`), `HeaderCatalogKey`,
  `HeaderAttachmentId`, `HeaderTinted` — verzované s revizí jako ikona. Vlastní obrázek je odkaz na přílohu stránky (kontrola
  vlastnictví); smazaná příloha = bez obrázku. Záloha prostoru nese nový sloupec, starší záloha bez něj = `Off`.
- **Strom stránek** (`PageTreeItem.Decoration`) ponese, zda stránka má obrázek, aby kostra příchodu stránky rezervovala místo.
- **MCP:** `atlas_set_decoration` a `atlas_list_appearance` rozšířit o obrázek v záhlaví.
- **Testy:** migrace nad existujícími stránkami a prostory (nic se nezmění), handler dekorace (dědění z prostoru, smazaná příloha,
  cizí příloha odmítnuta), záloha a obnova prostoru, `PageIconPicker` z klávesnice, jeden průchod v prohlížeči
  (zapnout v prostoru → stránka má obrázek → přepsat na Bez obrázku).
- **Změřeno** na pěti skutečných fotografiích: kontrast názvu nejhůř 4,4 : 1 v jednotlivém pixelu, 5. percentil aspoň 5,1 : 1
  (bez záře); maska se nezesiluje ([page-header-cover.md](page-header-cover.md#jak-je-to-postavené-53)).
- **Navíc oproti plánu:** čtenář publikované stránky smí otevřít přílohu, která je jejím obrázkem v záhlaví, i když ji text
  nepoužívá (jinak by ji viděl jen editor).

Otevřené otázky (navrhované odpovědi; vlastník může změnit):

1. Duotón v barvách **prostoru**, ne stránky (stránky prostoru vypadají jako celek).
2. Prostor má jen „Obrázek prostoru“, bez „Automaticky podle názvu stránky“ (stovky různých kreseb by působily neklidně).
3. Domovská stránka prostoru se `SpaceHeader` záhlaví nemá (dva obrázky nad sebou).
4. Jedna pevná výška, bez volby Nízký / Vysoký.
5. Veřejné publikace: kresby ano, příloha jen pokud je veřejná.

## 7b. Požadavky: Kdo, závislosti a blokace

Rozbor, varianty, rozhodnutí R1–R7 a snímky: [projector-interactions-5.3.md](projector-interactions-5.3.md). **Postaveno** (2026-12-01):
v editoru Projectoru (`src/Atlas.Web/src/projector/requirementLineWidgets.ts`, `requirementLines.ts`, `dependencyLine.ts`,
`RequirementPartyLine.vue`, `RequirementBlockerLine.vue`), příklad v galerii `#/gallery/requirement-lines`
(skutečný editor s Detailem M/S a řádky samostatně). Prototyp `projector53` je po Kanbanu (§ 7c) smazaný.

Řeší, že se závislost i blokace zadávají těžko a že „Kdo:“ je text pod nadpisem, který jde smazat a nejde vrátit.
**Data ani schéma se nemění**, mění se jen to, jak se dnešní text ukazuje a píše. Bez migrace.

- **Požadavek jako zvláštní nadpis:** pod ním řádky s kresleným popiskem v jednom sloupci („Kdo“, „Závisí na“, „Blokuje“,
  „Blokováno“) a poznámky jako obyčejné odstavce. Jedno **„+“** na konci nadpisu (vyhrazené místo) nabídne jen to, co pod nadpisem
  ještě není. Vzhled editoru: velikosti nadpisů a textu, menší popisek jako dnešní „Závislosti:“, požadavky jako odkazové čipy.
- **Kdo:** v M řádek s kresleným popiskem, v S čip. Pole strany (`PartyInput`) nabízí adresář a přijme cokoli.
- **Závislosti:** v M psaní v řádku, v S čip s panelem, z jedné komponenty; vidět oba směry („Závisí na“ i „Blokuje“). Výběr
  `createSuggestionList`; „Nový požadavek“ pro požadavek, který ještě neexistuje.
- **Blokace (varianta A):** řádek „Blokováno: kdo — co · od“. Uloží se jako dnes, textový záznam „Blokováno: …“ (R3). „Kdo“ je jedno
  volné pole bez typování: adresář jen nabízí, vazba na kontakt vznikne jen výběrem (R4).
- Zaškrtávátko a nabídka stavu jsou produktové (`toggleState`, `RequirementStateMenu`).
- **Pořadí:** Kdo (nejmenší), závislosti, blokace.
- **Testy:** pravidla řádků (vitest jako `projector53/data.test.ts`), zápis a čtení textového záznamu blokace a závislostí oběma
  směry, „+“ a poznámky z klávesnice, jeden průchod v prohlížeči (přidat závislost → blokovat → změnit Kdo).

Rozhodnuto podle navržených odpovědí (2026-12-01):

1. **R2** „Blokuje“ na požadavek jiné stránky: jen číst, do cizí stránky nezapisovat (čip bez ×, pole nabízí jen tuto stránku).
2. **R5** „Nový požadavek“ ze závislosti vzniká na konci sekce (před dalším nadpisem nad jeho úrovní), ne ve zvláštní sekci „Chybějící“.

Jak to dopadlo proti návrhu (doplňuje [projector-interactions-5.3.md](projector-interactions-5.3.md) § 7):

- „Závisí na“ v M je dál odstavec dokumentu se štítky odkazů (teď s ikonou stavu, editor `MarkdownPageSection.icon`); za štítky × a pole.
  „Blokuje“ a řádky v panelech S kreslí štítky samy. Backspace v prázdném poli dokumentu vybere poslední odkaz (výběr uzlu), druhý ho smaže.
- Kdo blokuje se ukládá jen jako text záznamu (R3). Vazba na kontakt (R4) se neukládá: zmínka kontaktu by z textu záznamu zmizela
  (důvod blokace v čipu a v Přehledu čte text). Adresář jen nabízí jméno.
- Záznam „Blokováno: …“ zůstává vidět i v historii pod řádkem (je to historie; řádek je jen jeho lepší podoba). Záznam se značkou nebo
  zmínkou kontaktu se nepřepisuje (zmínka by zmizela), řádek přidá nový záznam navrch; „kdo“ bez „co“ se píše s pomlčkou
  („Blokováno: Staprem —“), jinak by se jméno četlo jako důvod.
- Odebrání závislosti vezme jen odkaz a jeho „, “; jiný text a obyčejné odkazy v řádku zůstanou (řádek bez odkazů pak uklidí pravidla editoru).
- Stránky z 5.2 se otevřou beze změny a zapisují se zpět ve stejném tvaru (test `requirementLines.test.ts`, „pages saved by 5.2“).
- „Odblokovat“ vrací stav, který měl požadavek před „blokováno“ v tomto sezení, jinak „neřešeno“.
- Čip druhu v M bez strany dál otevírá druh (směr); stranu přidá „+ → Kdo“. V S čip pojmenuje pole a otevře řádek Kdo.
- Jeden čip přesýpacích hodin: „čeká na blokované: …“ má přednost před „čeká na N prerekvizit“.
- „Blokuje“ jiných stránek se čte jednou za stránku, až se kreslí první požadavek (jeden dotaz `GET /projector/pages/{pageId}/dependents` pro všechny požadavky stránky).
- Poznámky jsou odstavce editoru (Enter, Backspace, Esc jsou jeho klávesy); prázdná poznámka se při odchodu sama nemaže.
- Řádek se při objevení zvedne (`st-rise-in`), při zmizení ho editor odebere bez animace.
- „+“ otevírá výběrové menu editoru (jako ostatní čipy nadpisu: bez titulku, šipky, Enter, Esc), ne `ActionMenu`: uvnitř dokumentu jsou
  kanonické popovery editoru (ux-concepts) a `ActionMenu` v chunku editoru vyčlenil své části z první dávky (+0,8 KiB gzip nad rozpočet).

Oprava odskakování stránky po volbě stavu z čipu je samostatná oprava do `develop`
([Scalesoft/atlas#1](https://github.com/Scalesoft/atlas/pull/1)), mimo 5.3.

## 7c. Požadavky: Kanban

Návrh, rozhodnutí vlastníka 1–14 a snímky: [projector-kanban-5.3.md](projector-kanban-5.3.md); **v produktu** (§ 7 dokumentu: kód, co se liší,
co není hotové). Příklad v galerii `#/gallery/requirements-kanban` nahradil prototyp. Blokaci čte z dnešního záznamu „Blokováno: kdo — co“,
který čtou i řádky požadavku z § 7b.

- **Přepínač:** krok **K** na posuvníku Detail (Bez · S · M · K). Na úrovni K má Kanban celou šířku pracovní plochy.
- **Sloupce:** Neřešeno → Čeká na vstup → Blokováno → Rozpracováno → Hotovo. Netýká se je sbalené pod tabulí. Sloupce jednoho pruhu
  jsou stejně vysoké. Tři nejčastější vlastní stavy („Vlastní…“) mají čárkovaný sloupec za svým stavem, ostatní jsou čip na kartě.
  Když je místa málo, ustoupí nejdřív sloupce slov.
- **Karty** jsou barevné podle stavu (rozhodnutí 14): Hotovo je plná zelená s bílým textem, Čeká na vstup jantarová. Nadpis má
  celou šířku karty, ikona stavu je v řádku čipů.
- **Pruhy** jsou podle sekcí stránky (výchozí). „Seskupit“ nabízí i podle strany nebo bez seskupení.
- **Přesun** tažením, nebo nabídkou stavu na kartě. Esc přesun do Blokováno vrátí. Rychlé přidání do Čeká na vstup se na stranu
  neptá.
- **Úzká plocha:** jeden sloupec s přepínačem počtů. Karta se přesouvá klepnutím na stav, odletí ke své záložce a hláška nabídne
  Zpět.
- **AI a ostatní:** kurzory jsou stejné jako na tabuli (`BoardPresence`, `CollaborationPointer`, `pointerGlide`). Hromadná změna
  od AI se složí do balíčku s počtem a odjede s ukazatelem agenta do cílových sloupců, kde se rozdá: do osmi karet po jedné, od
  devíti po skupinách. Po změně nezůstane na kartě žádné jméno autora; kdo co změnil, ukazuje historie stránky. Při omezeném
  pohybu se karty jen prolnou.
- **Data, editor, server a MCP se nemění.** Úroveň `kanban` v `requirementLevels`, přesun přes `setHeadingState` (bere i
  `stateLabel`), „Seskupit“ a vybraný sloupec patří do `RequirementViewPrefs`. Poloha ukazatele vztažená ke kartě je nové pole
  awareness, jen v prohlížeči.
- Barvy karet jsou barvy stavů produktu (`--rq-solid-*` v `requirements.css`, odvozené z `--rq-tone-*`), takže sedí karta, čip i pruh souhrnu.
- Mimo rozsah: ruční pořadí karet ve sloupci, přesun mezi sekcemi tažením, WIP limity, Kanban v Přehledu nasazení.
- **Testy:** rozdělení do sloupců a pruhů (`requirementKanban.test.ts`), přesun zapíše stav a slovo, Esc a Zpět, úzká plocha z klávesnice
  (`kanban/RequirementKanban.test.ts`), průchod v prohlížeči (`projector-kanban.spec.ts`); šířky 1280–3440 s dokem i bez něj, 390 px a omezený
  pohyb ověřené v aplikaci.

## 7d. Značka Vivid Vanilla

Varianty, časová osa a pravidla: [vanilla-mark-5.3.md](vanilla-mark-5.3.md). Galerie `#/gallery/vanilla-mark`. Generátor
`tooling/brand/vanilla-mark.mjs` už zapisuje vybraný směr E jako `src/Atlas.Web/src/assets/brand/vanilla.svg`.

- **Vybraný směr E (`blossom`):** uprostřed se otevře krémová orchidej, lístky se jeden po druhém zbarví a květ odkvete. Z jeho místa
  vyroste trs tří lusků na krátké větévce, barva do nich vteče a vyrostou semínka. Lusky se vyloupnou, přejede jeden odlesk a pak je
  klid. Celkem asi 4,4 s. Zůstane trs tří duhových lusků.
- Animuje se jen `transform`, `opacity` a `stroke-dashoffset`; omezený pohyb a `[data-still]` jen prolnou hotový stav za 160 ms.
- Před vydáním: zjednodušená kresba pro 16–20 px a favicon, odstranit nevybrané varianty A–D z galerie, věta do
  `assets/brand/README.md`.

## 8. Pořadí práce

1. Migrace, kategorie (efektivní, správa, zařazení), nepovinná úroveň, skóre v SQL souhrnu, neutrální úrovně (i texty 5.1).
2. Index témat: vektory, sousedé, job, složený klíč, `part_of` nahoru, skupiny přesně/příbuzné.
3. `GET /skills/people` + skupina Znalosti v Ctrl K + Knihovna → Lidé (jedno pole: shluky, téma, jméno) + dok osoby.
4. `SkillListEditor` + batch zápis.
5. `SkillClusters` + dok tématu.
6. MCP, galerie (nové komponenty s „kdy použít“, prototyp `people53` smazat nebo převést na příklady).
7. Obrázek v záhlaví stránky (§ 7a): migrace `Space.PageHeaderImage` a `PageDecoration.Header*`, handler a reader dekorace,
   zálohy, nastavení prostoru (`SpaceCoverField`), panel Vzhled (`PageIconPicker`, tlačítko „Vzhled“), záhlaví stránky
   v `App.vue` podle prototypu `pageheader`, strom stránek, MCP, příklad v galerii místo prototypu. Nezávisí na bodech 1–6,
   jde stavět souběžně.
8. Požadavky (§ 7b): Kdo → závislosti → blokace v editoru Projectoru, prototyp `projector53` převést na příklady v galerii.
   Nezávisí na bodech 1–7.
9. Kanban (§ 7c) po bodu 8: úroveň K, komponenta tabule nad přehledem požadavků, úzká plocha, přítomnost a balíček AI, barvy
   stavů, prototyp `projector-kanban` převést na příklad. **Hotovo** (větev Kanbanu; bez V U H B a přechodu řádek → karta).
10. Vydání **5.3 · Vivid Vanilla**: značka z § 7d (malé velikosti, úklid variant); `src/Atlas.Web/release-notes/5.3.0.md` a
    `.en.md` s `codename: Vivid Vanilla`, `mark: vanilla` a `### Hlavně`; CHANGELOG `## 5.3 · Vivid Vanilla`; verze podle AGENTS.md.

## 8a. Stav implementace Znalostí (2026-12-01)

Postaveno podle § 0–7. Kde se stavba od návrhu liší, platí toto:

- **Migrace `2026120130`** (jedna): `TopicCategory` (+ 5 výchozích s pevnými id; „Produkty a systémy“ je `TopicCategories.Products`),
  `Tag.CategoryId`, `SkillRating.Level NULL`, `SkillRating.ContextTagId` (jedinečnost `UNIQUE NULLS NOT DISTINCT` včetně kontextu),
  `TopicEmbedding` a `TopicNeighbor` po generacích indexu (kaskáda s generací). **Bez tabulky `TopicIndexTask`:** frontou je `TextHash`
  (SHA-256 textu tématu spočítaný v SQL); job vezme jen témata, jejichž text se změnil. Job `skills.topic-index` běží denně (02:40 UTC),
  na žádost po zápisu znalostí, sloučení, vazbě a zařazení do kategorie, po migraci (když existují témata a generace) a z Úloh; není
  krokem `ai-index.maintenance`. Sousedé se přepočítají po každé změně vektorů. Míchání 60/40 s centroidy stránek nedělá (titulky stránek
  jsou v textu tématu). Záloha: `TopicCategory` v modulu stránek, vektory a sousedé jsou odvozené; starší záloha dostane výchozí kategorie
  (`InstallationModules.DataMigrations`).
- **Složený klíč** (`SkillStore.Fold`, `SkillRanking.Key`): jednopísmenné slovo + „sharp“ = `#`, + „plus plus“ = `++`, „dot net“ = `.NET`.
- **L ve skóre:** souhrn 5.1, jinak vlastní záznam osoby, jinak průměr podepsaných záznamů (jejich úroveň čtenář vidí i pod prahem),
  jinak vlastní záznam čtenáře; bez úrovně 2. Záznam bez úrovně je mimo všechny počty a průměry 5.1. Bez viditelného data se počítá jako čerstvý.
- **Ctrl K:** skupina „Znalosti · téma“ je vlastní dotaz webu `GET /skills/people?q&limit=3` vedle hledání (jako dnešní kontakty), ne pole
  `SearchResponse`; vektor dotazu sdílí cache hledání. Osoba z palety (i z kontaktů) otevře dok osoby **nad tím, co čtenář měl otevřené**,
  bez přechodu do Knihovny. Focus předá zavírající se paleta doku (`lib/modalFocus.ts`: `AppDialog.finishHide` dá focus panelu, který si
  o něj řekl, místo openera; `WorkspaceSidePanel` ho pod modálem žádá; `useWorkspacePanel().show` s `refocus`, který dává jen dok osoby, otevřený dok znovu zaměří).
- **Knihovna → Lidé** je dosavadní adresář s jedním polem: prázdné = `SkillClusters`, téma = `PeopleResults`, jméno, funkce nebo
  organizace = **dosavadní řádky adresáře** (úpravy na místě, Koš, Aktivita), ne řádky „Osoby“ s nejlepším tématem; bez záznamů znalostí
  ukáže prázdné pole celý adresář. Filtry Úroveň a Organizace (`FilterMenu`); **filtr Kategorie není**. Záložka `#/library/people`,
  `#/library/contacts…` otevře Lidé.
- **Dok osoby** je `ContentDetail` kontaktu (`showContactDetail(id, store, { match, edit })`) s novou částí `PersonKnowledge`; otevírají ho
  všechna místa s osobou. Stránky v „Shoda s dotazem“ nerozlišují autorství a zmínku (titulek · prostor).
- **Zápis:** `SkillListEditor` v doku (též „Upravit znalosti“ z karty osoby ve stránce a z řádku `ContactSkillLine`); `PUT
  /contacts/{id}/skills/batch`. Starý `PUT /contacts/{id}/skills` zůstává (5.1: level null maže).
- **Kategorie:** zařazení v doku tématu (`TopicDock`, `FilterMenu`, toast „Zpět“); audit `topic.categorize` jen pro API a MCP
  (`ApiOperations`), stejně jako `topic.merge` a `topic.link` v 5.1. Správa číselníku je zatím jen API a MCP (`atlas_edit_topic_category`),
  bez obrazovky v nastavení.
- **MCP:** `atlas_find_experts` běží na novém řazení (vztah, podobnost, skóre, příbuzná témata), `atlas_rate_skill` má `items[]`
  a `removeForEveryone`, nové `atlas_set_topic_category` a `atlas_edit_topic_category`, `atlas_get_skill_graph` po kategoriích.
- **Odstraněno:** `SkillGraph`, `SkillExperts`, `SkillRatePanel` a prototyp `people53`; `/skills/graph` a `/skills/experts` zůstávají v API.
- **Hodnocení z 5.1/5.2 („potvrzení“ kolegů) po aktualizaci:** migrace je nemění, žádný převod dat není potřeba (všechna mají úroveň,
  produkt NULL). Dál se počítají jako v 5.1 (anonymní od tří, po pásmech; podepsaná vždy) a tvoří úroveň, kterou čtenář vidí, a s ní
  pořadí. 5.3 jen neukazuje jejich počty („potvrdilo 6 kolegů“). Každý hodnotitel svůj záznam upraví nebo smaže v editoru u osoby; sám
  člověk nebo správce wiki téma zapsané ostatními odebere pro všechny v doku osoby („Zapsali ostatní“ v režimu úprav, s potvrzením,
  protože to nejde vrátit), v API a MCP jako dřív.
- **Dotaz bez celého názvu tématu:** slovo, které je slovem názvu tématu („souhlasy“), najde nejznámější takové téma. Klíč s #, + nebo
  tečkou se porovnává s jedním až třemi slovy dotazu za sebou, ne s podřetězcem (Kubernetes není .NET); přesný název před shodou kmenem
  (JavaScript před Java). Kategorii „Produkty a systémy“ nejde smazat (dává smysl dotazu „téma v produktu“), jen přejmenovat.
- **První načtení:** kód a texty skupiny v Ctrl K se načtou až s prvním dotazem na téma; „Upravit znalosti“ z karty osoby žádá shell
  událostí okna (`contacts/personDockEvent.ts`), aby žádný modul kontaktů neměl vlastní cestu k doku (rozpočet prvního načtení).

**Nepostaveno (Později nebo další krok):** návrh kategorie nezařazeného tématu podle sousedů (§ 2.1), návrh „Existující téma: .NET · 0,90“
podle významu v poli tématu a „Možný duplikát“ v editoru (§ 3; dok tématu ho ukazuje od 0,93), rozbor úrovně slovem kromě „expert“ (4+),
obrazovka číselníku kategorií pro správce, filtr Kategorie, průchod v prohlížeči (Playwright) Ctrl K → osoba → E-mail.

## 9. Rozhodnutí vlastníka (2026-11-30)

1. **Umístění:** Knihovna → **Lidé** (přejmenované Kontakty), žádná položka v postranním panelu.
2. **Ctrl K:** osoby podle znalostí jsou **další skupina** obyčejných výsledků („Znalosti · téma“), když dotaz jmenuje téma; kompaktní jako ostatní,
   řazená jako ostatní, Enter dělá horní řádek. Žádný režim, žádný prefix `@`.
3. **Stránka a prostor:** žádné nové záložky, panely ani položky menu (Později).
4. **Úrovně:** jen tečky; slovo jen v popisku teček. Popisky Základy · Prakticky · Samostatně · Pokročile · Expert.
5. **Kontakt:** e-mail a telefon, žádné pole „chat“.
6. **Kategorie:** varianta B, pět výchozích; číselník spravuje správce wiki, zařadit smí každý přihlášený (audit, „Zpět“).
7. **Embeddingy** jsou jádro 5.3 (C# → .NET); uživatel s vypnutou AI vidí předpočítané sousedy témat.
8. **Pořadí:** přesní nad příbuznými, prahy 0,80 / 0,70; úroveň × čerstvost. Žádné připomínky aktuálnosti.
9. **Barvy štítků stránek** se nemění; barvy kategorií jen v Lidé.
10. **Kódové jméno** Vivid Vanilla, značka `vanilla`.
11. **Název a tón:** funkce se v UI jmenuje **Znalosti** (skupina „Znalosti · téma“, pole „Hledat podle
    znalostí“ v Knihovna → Lidé, sekce osoby „Znalosti“, editor „Moje znalosti“); žádné „Kdo umí“, „Kdo to umí“, „Umí“. Texty formální, věcné,
    bez první osoby a bez hodnocení (§ 4.5).

12. **Knihovna → Lidé bez pohledů:** jedno pole pod záložkami Knihovny; prázdné ukáže shluky znalostí po kategoriích v jejich
    barvách, téma osoby, jméno adresář. Mapa bublin a přepínač Znalosti / Mapa / Adresář odpadají (§ 4.2).

13. **Znalost v produktu:** téma v produktu („Informované souhlasy v Portálu pacienta“) je samostatná znalost s vlastní úrovní;
    produkty se překrývají a hledání to bere v úvahu (týž produkt nahoře, příbuzný produkt podle embeddingu hned za ním, § 2.4).

14. **Obrázek v záhlaví stránky** patří do 5.3 (§ 7a): volitelný, v prostoru výchozí Bez obrázku, stránka ho může přepsat;
    šířka celé pracovní plochy se stropem `--atlas-page-max`.

15. **Bez potvrzování, bez tlaku (kolo 9):** evidence znalostí je nepovinná a jen zaznamenává, kdo na jakých tématech pracoval.
    Potvrdit, doporučení a počty potvrzení odpadají; úroveň je nepovinná; žádné připomínky, výzvy ani míry vyplněnosti (§ 2.2).

16. **Požadavky** (§ 7b) a **Kanban** (§ 7c) patří do 5.3, prototypy jsou odladěné. Data, editor ani server se nemění; podrobná
    rozhodnutí jsou v jejich dokumentech (R1, R3, R4, R6 a Kanban 1–14).

17. **Značka:** směr E, orchidej, která odkvete do trsu tří duhových lusků (§ 7d).

## 10. Později (ne v 5.3)

- **Matice** lidé × témata, porovnání lidí, pokrytí „kde chybí experti“.
- Osoby ze stránky a z prostoru: položka „Osoby se znalostí tématu“ v menu štítku, položka menu prostoru, záložka nebo panel.
- „Kde působí“ (prostory osoby) v doku; „Píše o tom“ (lidé jen podle stránek, bez hodnocení).
- Kalibrace prahu příbuznosti pro každou generaci embeddingů (zatím pevně 0,80 / 0,70).
- Mapa bublin (SVG); podshluky uvnitř kategorie podle embeddingů; „zvýraznit člověka“ ve shlucích.
- Přehledy (nejčastější, nově zapsané), víc témat najednou se „všechna/kterákoli“, režim Zeptat se na obrazovce Lidé.
- „Chci se naučit“, oddělení jako filtr, pole „chat“ kontaktu, barva kategorie u štítků stránek.
