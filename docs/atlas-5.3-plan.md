# Atlas 5.3 — plán a specifikace: Lidé a znalosti

Stav: **rozhodnutí vlastníka 2026-11-30 v § 9** (pět kol, poslední: „nekomplikovat to“). Nic není postavené.

Kódové jméno: **Vivid Vanilla** (vanilka je plod orchideje). Značka: `vanilla`.

Prototypy:

- **V aplikaci:** galerie `/?gallery=1#/gallery/prototype-people` na vývojovém Vite serveru (`pnpm dev` v `src/Atlas.Web`).
  Skutečný shell, paleta (`AppDialog`, `SearchModeSwitch`), dok (`WorkspaceSidePanel`), `ContactCard`, `SkillBars` nad lokálními
  daty; nic nevolá ani neukládá. Kód: `src/Atlas.Web/src/components/dev/prototypes/people53/`. Vpravo dole „Prototyp 5.3“:
  Domů / Knihovna · Lidé, AI uživatele, index embeddingů, tmavý režim, „Hlavní cesta“, „C# → .NET“.
- **Samostatné HTML (zápis, mapa, adresář):** [prototypes/skills-5.3.html](prototypes/skills-5.3.html) (`#entry`, `#map`, `#dir`).

Screenshoty v [prototypes/skills-5.3/](prototypes/skills-5.3/): `01–10` a `ia-*` dnešní stav, `g*` prototyp v aplikaci, `p*` HTML.

## 0. Cíl

**Zaznamenat, kdo co umí, a rychle ho najít a oslovit.** Od otázky („kdo ví něco o informovaných souhlasech?“) po „tohle je ten
člověk, takhle ho kontaktuju“. 5.3 je nejmenší verze, která to dělá dobře; všechno ostatní je v § 10 Později.

Mapa znalostí z 5.1 ([skills-design.md](skills-design.md)) má dobrý základ (téma = štítek, aliasy, sloučení, vazby, hodnocení
s anonymitou). Chybí: témata, která se nejmenují přesně stejně (C# vs. .NET, „GDPR souhlasy“ vs. „Informované souhlasy“), hledání
lidí v obyčejném hledání, rychlý zápis, pořadí podle potvrzení kolegů a čitelný přehled.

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

### 2.2 Hodnocení, Potvrdit a skóre

- Hodnocení z 5.1 beze změny (úroveň 1–5, viditelnost, poznámka „jak“, anonymita: práh K = 3, pásma 3/5/10/20/50).
- **Potvrdit** = lehké „ano, umí to“ jako doporučení na LinkedInu: řádek `SkillRating` s `Level NULL`
  (`CHECK ("Level" IS NULL OR "Level" BETWEEN 1 AND 5)`, jen `shared`/`signed`, sebe ne). Počítá se do počtu potvrzení, **ne** do
  průměru; když už hodnotitel úroveň dal, nic nepřidá.
- **Skóre znalosti** pro řazení (osoba P, téma T, jak je vidí čtenář):
  `skóre = L × (1 + 0,25 · log2(1 + C)) × (0,5 + 0,5 · e^(−měsíce / 24))`
  - L = úroveň (5.1 souhrn: sdílený vlastní odhad a průměr kolegů nad prahem); jen potvrzení bez čísla → L = 2.
  - C = kolik jiných lidí znalost potvrdilo (hodnocením nebo Potvrdit): podepsaní jmenovitě, anonymní jen po pásmech.
  - Měsíce = od posledního viditelného data (vlastní odhad, podepsané hodnocení/potvrzení, revize P na stránce s tématem);
    anonymní potvrzení datum neposouvá (neprozradí, že někdo právě potvrdil).
  - Žádné připomínky „Platí stále?“; datum zápisu se jen eviduje. Uloží se jen změněné řádky, takže `UpdatedAt` nepřeskočí.

### 2.3 Úrovně: tečky

Úroveň se ukazuje **jen tečkami** (1–5). Slovo je jen v popisku teček (`title`, `aria-label`) a v nápovědě editoru:
**1 Základy · 2 Prakticky · 3 Samostatně · 4 Pokročile · 5 Expert** (zná základy · používá v praxi · zvládá běžnou práci samostatně ·
řeší i složité případy · hluboká a široká znalost). Mění se i texty 5.1 (`i18n/contacts-ui.ts` `skills.levels`, en Basics ·
Practical · Independent · Advanced · Expert) a popis škály v MCP. Věta „proč“ jsou jen fakta (kolik potvrdilo, kdo doporučuje,
poznámka, stáří, stránky).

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
- **Prahy:** ≥ 0,80 příbuzné (lidé se ukážou, štítek „příbuzné · 0,90“); 0,70–0,80 jen čip „Možná také“; pod 0,70 nic.
- **AI vypnutá u uživatele:** sousedé témat se ukazují (vlastnost instalace, modelu se nic neposílá); embedding **dotazu**
  (téma podle významu, když text nesedí na žádný název ani alias) jen se zapnutou AI.
- **Bez poskytovatele embeddingů:** názvy, aliasy, složený klíč, ruční vazby oběma směry, trigram pro „Možná totéž“. „GDPR
  souhlasy“ k „Informovaným souhlasům“ jen ruční vazbou.
- **Výpočet:** job `skills.topic-index` (`Schedule = FromData`, fronta `TopicIndexTask`, krok 64 témat v jednom volání, checkpoint),
  když se změní text tématu (nové, alias, přejmenování, sloučení, širší téma, kategorie, titulky jeho stránek — porovnání přes
  `TextHash`); sousedé po kroku a denně v `ai-index.maintenance`; nová generace přepočítá i témata. Stovky až tisíce témat ≈
  desítky volání, sekundy. Test jobu nad existujícími štítky, druhý běh nic nemění.
- **Stejný index použije:** našeptávač při zápisu („Myslíte .NET? 0,90“ nad „Nové téma …“) a „Možná totéž → Sloučit“ (≥ 0,93).

Prototyp: [g5](prototypes/skills-5.3/g5-paleta-csharp.png), [g8](prototypes/skills-5.3/g8-lide-csharp-pribuzne.png),
[g9](prototypes/skills-5.3/g9-lide-podle-vyznamu.png), [g10](prototypes/skills-5.3/g10-bez-indexu-csharp.png) (bez indexu).

## 4. Kde a jak

### 4.1 Hledání Ctrl K: lidé jako další skupina výsledků

„Kdo umí informované souhlasy“ je hledání v jiném druhu dat. Když dotaz jmenuje téma (název, alias, složený klíč, věta, nebo
s AI podle významu), výsledky dostanou skupinu **Lidé · téma**: nejvýš **3 kompaktní řádky** jako ostatní skupiny (avatar, jméno,
tečky úrovně, druhý řádek funkce · organizace · proč; u příbuzného tématu jeho název a podobnost), řádek „Včetně příbuzných: .NET
0,90 …“ a odkaz **Všichni (n) v Knihovna → Lidé**. Skupina se řadí jako ostatní (`orderSearchGroups`): stránka, jejíž titulek je
přesně dotaz, ji předběhne. Enter dělá to, co horní řádek. Žádný režim, žádný prefix. Člověk podle jména (skupina Kontakty) jako dnes.
Prototyp: [g2](prototypes/skills-5.3/g2-paleta-kdo-umi.png) → [g3](prototypes/skills-5.3/g3-osoba-v-doku.png),
[g4](prototypes/skills-5.3/g4-paleta-tema.png), [g6](prototypes/skills-5.3/g6-paleta-jmeno.png), telefon
[g12](prototypes/skills-5.3/g12-telefon-paleta.png) → [g13](prototypes/skills-5.3/g13-telefon-osoba.png).

**Bez AI** rozbor věty běží na serveru bez modelu: témata (název, alias, kmen slova: „informovaných souhlasech“), kontext
(organizace řadí své lidi první), úroveň („expert“ → 4+). Zeptat se (AI) a asistent zůstávají; asistent jen dostane lepší
`atlas_find_experts` (§ 5) a lidi jmenuje, když se na ně uživatel ptá.

### 4.2 Knihovna → Lidé

Záložka Knihovny **Lidé** (přejmenované Kontakty; trasa `#/library/people`, stará `#/library/contacts?q=` přesměruje), žádná položka
v postranním panelu. Tři pohledy (`OptionPills`):

- **Kdo umí…** (výchozí): pole hledání, řádek „Rozumím:“ (téma, kontext, úroveň), filtry Úroveň aspoň · Kategorie · Organizace,
  výsledek = řádky lidí (`SettingsList`) s tečkami a „proč“, pod nimi oddíl **Příbuzná témata** (čipy s podobností, lidé za
  přesnými). Řazení podle skóre. [g7](prototypes/skills-5.3/g7-knihovna-lide.png), HTML [p2](prototypes/skills-5.3/p2-kdo-umi-bez-ai.png).
- **Mapa:** shluky bublin místo force grafu — kategorie = barevný ostrov, bublina = téma (velikost = počet lidí, sytost = průměr),
  nic se nepřekrývá, vejde se do rámečku; klik na kategorii přiblíží, klik na téma otevře dok tématu (lidé, aliasy, kategorie,
  vazby, „Možná totéž → Sloučit“). Pod 640 px a z klávesnice Seznam. Vlastní SVG + `d3-hierarchy pack()` nebo ECharts `custom`
  podle rozpočtu balíčku. HTML [p5](prototypes/skills-5.3/p5-mapa.png), [p7](prototypes/skills-5.3/p7-mapa-tema-detail.png),
  [p14](prototypes/skills-5.3/p14-mapa-tmavy.png).
- **Adresář:** karty lidí s pěti nejlepšími tématy a tenkým pruhem kategorií; úpravy kontaktu, Koš a Možné duplicity jako dnes.

**Matice nezůstává** (Později): porovnávání lidí a pokrytí expertů je manažerský pohled, ne „najít a oslovit“; najít člověka
zvládne hledání s filtry a mapa.

### 4.3 Osoba v doku

Klik na člověka kdekoli otevře týž dok (`WorkspaceSidePanel`): karta kontaktu, **Napsat e-mail** · **Zavolat** · Kopírovat e-mail,
**Proč právě …** k hledanému tématu (tečky, příbuzné téma a podobnost, kolik potvrdilo, kdo doporučuje, poznámka „jak“, kdy
aktualizováno, stránky, které psal/a nebo je na nich zmíněn/a), **Potvrdit, že umí …** (toast „Zpět“), pak **Umí** — pruhy po
kategoriích, uvnitř podle skóre. [g3](prototypes/skills-5.3/g3-osoba-v-doku.png), [g11](prototypes/skills-5.3/g11-tmavy-osoba.png).

### 4.4 Zápis znalostí

**Moje znalosti** (v doku osoby a v profilu) a **Ohodnotit** u kolegy otevřou v doku jeden editor seznamu místo popoveru
`SkillRatePanel` ([p12](prototypes/skills-5.3/p12-moje-znalosti-hromadne.png), [p18](prototypes/skills-5.3/p18-hodnotit-kolegu.png)):

- Pole „Přidat téma…“ = dnešní `TopicField` (existující téma a alias první, embedding návrh, „Nové téma“ poslední) a **víc najednou**
  („C# 4, Docker 3, Scrum“, i vložení řádků). Návrhy jedním klikem: Z vaší práce (5.1) a Souvisí s tím, co umíte.
- Řádky po kategoriích: název, pět tlačítek úrovně (klávesy 1–5, ←/→; popis úrovně v nápovědě), odebrat; aktivní řádek rozbalí
  poznámku „jak“ a viditelnost. ↑/↓, Del, Ctrl+Enter uložit, Esc zavřít s dotazem při neuložených změnách.
- Uložit výslovně („Uložit 3 změny“) jedním požadavkem, toast „Zpět“. U kolegy je vidět souhrn, který smím vidět.

## 5. Server, API, MCP

| Co | Kde |
|---|---|
| Kategorie | `TopicCategory`, `Tag.CategoryId`; `GET/POST/PUT/DELETE /skills/categories` (WikiAdmin), `PUT /skills/topics/{id}/category` (každý, audit) |
| Lidé k tématu | `GET /skills/people?q&category&minLevel&organization`: co pochopil z `q`, lidé ve dvou skupinách (přesně, příbuzné) se skóre, „proč“ a e-mailem, filtry s počty. Hledání Ctrl K vrací tutéž odpověď (limit 3) jako svou skupinu `people`, jen když `q` jmenuje téma. |
| Potvrdit | `PUT/DELETE /contacts/{id}/skills/{tagId}/endorsement` |
| Zápis | `PUT /contacts/{id}/skills/batch` `[{topic, level|null, note, visibility}]`, jedna transakce |
| Mapa | `GET /skills/map?organization&minLevel` (témata s počtem lidí, průměrem, kategorií) |
| Index témat | `TopicEmbedding`, `TopicNeighbor`, `TopicIndexTask`, job `skills.topic-index` |
| MCP | `atlas_find_experts`: příbuzná témata, skupina a podobnost, skóre, kategorie; `atlas_rate_skill`: `items[]` a `endorse: true`; nový `atlas_set_topic_category`; `atlas_get_skill_graph` vrací kategorie |

Anonymita 5.1 platí všude (pásma, práh K = 3); potvrzení bez úrovně do průměru nevstupuje. Výkon: jedno SQL nad `SkillRating`,
`Tag`, `TopicNeighbor` a CTE kategorií; cíl < 150 ms pro 300 lidí × 1 000 témat.

## 6. Komponenty

| Potřeba | Komponenta |
|---|---|
| Řádek člověka (kdo, tečky, proč, e-mail) | **nový `PersonCandidateRow`** (prototyp `WhoKnowsRow`, varianta `dense` pro Ctrl K) |
| Skupina v Ctrl K | stávající skupiny palety a `orderSearchGroups` |
| Dok osoby | `WorkspaceSidePanel`, `ContactCard`, `SkillBars` po kategoriích (rozšíření o „Proč“ a kontaktní tlačítka) |
| Tečky úrovně | `SkillLevelDots` + popisek (`role="img"`, `aria-label`, `title`) |
| Editor znalostí | **nový `SkillListEditor`** (nahrazuje `SkillRatePanel`: seznam s klávesnicí a hromadným uložením je jiná odpovědnost) |
| Mapa | **nový `SkillMap`** (nahrazuje `SkillGraph`) |
| Pohledy, filtry, hledání | `OptionPills`, `FilterMenu`, `SearchField`, `useSearchKeys` |

Texty témat a kategorií jsou inline Markdown; hover jen barva a stín; fokus 2 px; pohyb tokeny; `@container workspace-content`.

## 7. Migrace, záloha, testy

- Jedna migrace: `TopicCategory` (+ 5 řádků), `Tag.CategoryId`, `SkillRating.Level NULL` s novými kontrolami, `TopicEmbedding`,
  `TopicNeighbor`, `TopicIndexTask`; po migraci se zařadí všechna témata do fronty (`JobRun` queued). Test nad existujícími štítky
  a hodnoceními: nic se nezmění, stará hodnocení mají úroveň.
- Záloha: `TopicCategory` do `InstallationModules`; embeddingy a sousedé se neukládají, přepočítají se.
- Testy: rozbor věty (téma + kontext, úroveň slovem, Csharp), skóre (víc potvrzení a čerstvější vyhraje; anonymní nemění čerstvost),
  přesní nad příbuznými a C# → .NET, potvrzení mimo průměr, batch zápis, job témat (druhý běh nic nemění), `SkillListEditor`
  z klávesnice, `SkillMap` bez překryvu, jeden průchod v prohlížeči: Ctrl K → osoba → Napsat e-mail.

## 8. Pořadí práce

1. Migrace, kategorie (efektivní, správa, zařazení), Potvrdit, skóre v SQL souhrnu, neutrální úrovně (i texty 5.1).
2. Index témat: vektory, sousedé, job, složený klíč, `part_of` nahoru, skupiny přesně/příbuzné.
3. `GET /skills/people` + skupina Lidé v Ctrl K + Knihovna → Lidé (Kdo umí…, Adresář) + dok osoby.
4. `SkillListEditor` + batch zápis.
5. `SkillMap` + dok tématu.
6. MCP, galerie (nové komponenty s „kdy použít“, prototyp `people53` smazat nebo převést na příklady).
7. Vydání **5.3 · Vivid Vanilla**: `tooling/brand/vanilla-mark.mjs` (kopie `pear-mark.mjs` s vlastní geometrií) →
   `src/Atlas.Web/src/assets/brand/vanilla.svg`; `src/Atlas.Web/release-notes/5.3.0.md` a `.en.md` s `codename: Vivid Vanilla`,
   `mark: vanilla` a `### Hlavně`; CHANGELOG `## 5.3 · Vivid Vanilla`; verze podle AGENTS.md.

## 9. Rozhodnutí vlastníka (2026-11-30)

1. **Umístění:** Knihovna → **Lidé** (přejmenované Kontakty), žádná položka v postranním panelu.
2. **Ctrl K:** lidé podle znalosti jsou **další skupina** obyčejných výsledků, když dotaz jmenuje téma; kompaktní jako ostatní,
   řazená jako ostatní, Enter dělá horní řádek. Žádný režim, žádný prefix `@`.
3. **Stránka a prostor:** žádné nové záložky, panely ani položky menu (Později).
4. **Úrovně:** jen tečky; slovo jen v popisku teček. Popisky Základy · Prakticky · Samostatně · Pokročile · Expert.
5. **Kontakt:** e-mail a telefon, žádné pole „chat“.
6. **Kategorie:** varianta B, pět výchozích; číselník spravuje správce wiki, zařadit smí každý přihlášený (audit, „Zpět“).
7. **Embeddingy** jsou jádro 5.3 (C# → .NET); uživatel s vypnutou AI vidí předpočítané sousedy témat.
8. **Pořadí:** přesní nad příbuznými, prahy 0,80 / 0,70; úroveň × potvrzení × čerstvost; **Potvrdit** bez úrovně. Žádné připomínky
   aktuálnosti.
9. **Barvy štítků stránek** se nemění; barvy kategorií jen v Lidé.
10. **Kódové jméno** Vivid Vanilla, značka `vanilla`.

## 10. Později (ne v 5.3)

- **Matice** lidé × témata, porovnání lidí, pokrytí „kde chybí experti“.
- Lidé ze stránky a z prostoru: „Kdo to umí“ v menu štítku, položka menu prostoru, záložka nebo panel lidí.
- „Kde působí“ (prostory osoby) v doku; „Píše o tom“ (lidé jen podle stránek, bez hodnocení).
- Kalibrace prahu příbuznosti pro každou generaci embeddingů (zatím pevně 0,80 / 0,70).
- Shluky na mapě uvnitř kategorie podle embeddingů; „zvýraznit člověka“ na mapě.
- Přehledy (nejčastější, nejvíc potvrzené, nově zapsané), víc témat najednou se „všechna/kterákoli“, režim Zeptat se na obrazovce Lidé.
- „Chci se naučit“, oddělení jako filtr, pole „chat“ kontaktu, barva kategorie u štítků stránek.
