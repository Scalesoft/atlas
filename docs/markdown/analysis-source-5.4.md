# Zdroj stránky a Markdown v 5.4: analýza spolehlivosti (2026-12-07)

Podklad k rozhodnutí, co z „spolehlivějšího parseru, lepšího zpracování dokumentů a komponent a lehké editace ve zdroji“ zařadit do 5.4. Nic z toho zatím není implementované; jediná oprava, která už je na větvi, je blok kódu (commit `f1c1e36ea`).

## 1. Podnět: stránka „Záloha databází“ (Portál 3.0, 7. 12. 2026)

Z historie stránky (MCP, jen čtení), z logu serveru a ze snímku obrazovky:

| Čas (UTC) | Verze | Co se stalo |
| --- | --- | --- |
| 16:17–16:22 | 1–8 | Autor píše stránku ve zdroji, každé Použít = nová verze. |
| 16:23:15 | 9 | Jeden blok +46 −39 řádků: blok kódu `json` pohltil zbytek stránky (nadpisy, seznamy, další bloky kódu). Nadpisy v té verzi končí `\`, text obsahuje `&lt;…&gt;`. |
| — | — | Zdroj ukazuje blok jako „Chráněný blok · Blok kódu „json““ a nedovolí ho upravit. |
| 16:23:47 | 10 | Autor blok smazal v editoru dokumentu (−48 řádků). |
| 16:25:26 | 11 | Obsah vložen znovu (+49). |
| 16:26–16:27 | 12–17 | Úpravy, publikace. Stránka je v pořádku. |

Proč byl blok zamčený: blok kódu, jehož text obsahuje řádek ```` ``` ```` nebo končí prázdným řádkem, se nepřečetl z Markdownu zpět stejně, a zdroj proto celý blok chránil. **Opraveno** v `f1c1e36ea` (editor i serverový writer, delší ohraničení a koncový řádek).

Jak se Markdown do bloku dostal, z dat přesně nevyčtu (MCP nevrací staré revize). Nejpravděpodobnější je neuzavřený blok kódu ve zdroji: řádek ```` ```powershell ```` blok kódu neuzavře (uzavírací řádek nesmí mít jazyk), takže všechno do dalšího holého ```` ``` ```` se stane kódem. Zdroj na to dnes upozorní, jen když neuzavřený blok pohltí chráněný blok (`protectedBlockInsideUnclosedCode`), jinak tiše.

„Chyba při uložení“: v logu serveru za 16:15–16:40 není žádná chyba ani varování; všechna uložení prošla. Pětkrát je v logu `LiveCheckpointsHandler: No author of the unsaved live edits … may edit it now` (16:19:32, 16:23:37, 16:24:12, 16:27:27–52), tedy kontrolní uložení živých úprav, které už nemělo co uložit, protože generaci dokumentu mezitím nahradilo uložení ze zdroje. Hláška je zavádějící (autor stránku upravovat smí), chybu ale nezpůsobuje. Domněnka (neověřená): autor uložil zdroj ve chvíli, kdy jeho vlastní živé úpravy z dokumentu ještě nebyly uložené, a panel ohlásil `live-edits` nebo konflikt verze. Potřebujeme přesné znění hlášky.

## 2. Jak to dnes funguje (stručně)

- Stránka je uložená jako rich JSON (Tiptap). Markdown je projekce: zdroj stránky, MCP, export, vyhledávání. Žádná datová migrace se tedy netýká uložených stránek; mění se jen to, jak se píše a čte Markdown.
- Zdroj (`source/session.ts`) zapíše každý blok nejvyšší úrovně do Markdownu a zkusí ho přečíst zpět. Blok, který se nevrátí stejně (`round-trip`), je ztrátový podle pluginu (`lossy`), nebo se slije se sousedem (`merge`), se ukáže jako **chráněný blok**: jde jen celý smazat nebo přesunout.
- Ochrana je po **celých blocích nejvyšší úrovně**: jedna problematická položka zamkne celý seznam, jedno podtržené slovo celý odstavec, jedna buňka celou tabulku.
- Editor (`core/kit.ts`, pluginy) a server (`EditorMarkdownWriter.cs`, `MarkdownToRich.cs`) mají každý svůj writer a reader; shodu hlídají společné vzorky `tests/fixtures/content`.
- Poslední měření nad skutečnou wiki (listopad 2026, 352 stránek, 11 068 bloků): po úpravách 108 chráněných bloků na 57 stránkách (docs/markdown/page-source-editor.md).

## 3. Měření pro tuto analýzu

**Generovaný text (3 682 případů):** 66 záludných textů × 8 formátování (žádné, tučné, kurzíva, kód, přeškrtnutí, zvýraznění, odkaz, tučná kurzíva) × 7 míst (odstavec, nadpis, odrážka, číslovaný seznam, úkol, citace, buňka tabulky). Ve všech sedmi místech se zamyká stejná sada:

| Text | Proč se nevrátí | Kolik případů |
| --- | --- | --- |
| `&amp;`, `&lt;yyyy&gt;` (cokoli jako HTML entita) | writer entitu neescapuje, reader ji dekóduje | 98 |
| `==text==` | čte se jako zvýraznění | 49 |
| `$x$` | čte se jako vzorec | 49 |
| mezera nebo tab na začátku či konci tučného, kurzívy, přeškrtnutí, zvýraznění | `** a**` CommonMark nečte jako tučné | 105 |
| `===` se zvýrazněním, tvrdý zlom řádku uvnitř formátování | okrajové | 9 |

Výsledek je chráněný blok, nikdy ztráta dat ani výjimka: nezměněný text se vždy vrátil přesně (0 případů změny, 0 pádů). Ostatní záludné texty (`*`, `_`, `` ` ``, `\`, `<tag>`, `|`, `[x](y)`, `# …`, `1. …`, `> …`, `~~…~~`, nezlomitelná mezera, emoji, holé adresy…) projdou.

Ověřeno: reader escapované tvary čte správně (`\$x\$` → `$x$`, `\=\=a\=\=` → `==a==`, `\&lt;` → `&lt;`), takže oprava je jen ve writerech.

**Vzorky obsahu (27 dokumentů, 186 bloků, 18 chráněných):** importované stránky z GitHubu, Obsidianu a Wiki.js jsou celé upravitelné až na obsah dokumentu (TOC). Chráněné jsou komponenty (přílohy, OpenAPI, graf, kontakt, TOC), podtržení, výše uvedené znaky, extrémní čísla seznamů a odkazy s mezerou nebo `<>` v adrese.

## 4. Nálezy

### A. Spolehlivost writeru a readeru

1. **Escapování dialektu** (`==`, `$`, `&entita;`): dokumentace to dnes vědomě nechává chráněné (page-source-editor.md, „Text, který dialekt jen připomíná, se neescapuje“). Escapování v obou writerech to odstraní a zároveň opraví Markdown pro MCP a export, kde se dnes `&lt;` tiše změní na `<` a `$x$` na vzorec.
2. **Mezery na okraji formátování**: writer by měl mezery přesunout mimo značky (`před **tučné** po`). Text se tím neviditelně změní (mezera přestane být tučná), proto: a) porovnání ve zdroji tolerantní k této neviditelné změně a b) nezměněný blok vrací původní JSON jako dnes.
3. **Neuzavřený blok kódu**: varování ve zdroji, když blok kódu sahá do konce stránky, nebo když obsahuje řádek, který vypadá jako otevření dalšího bloku (```` ```jazyk ````). Přesně Viktorův případ; dnes tichý.
4. **Blok kódu** se zakončením nebo vnitřním ohraničením: hotovo (`f1c1e36ea`). Zbývá CR a NUL v kódu (při běžném vložení nevznikají).
5. **Vkládání Markdownu do editoru dokumentu** (cizí Markdown z AI, GitHubu, Teams): stejné entity, `\` na konci nadpisu (Viktorovy nadpisy „4. Výsledek\“) a neuzavřené bloky. Navrhuji sadu reálných vzorků vloženého textu do testů importu, ať víme, kde se liší od očekávání.

### B. Granularita ochrany

6. **Chránit nejmenší celek, ne celý blok nejvyšší úrovně**: položku seznamu, buňku tabulky, odstavec uvnitř citace. Zdroj by ukázal např. jen jednu položku jako chráněnou (inline fence uvnitř seznamu není možná, proto položka dostane zástupný řádek `- ⟦chráněno: Odstavec „…“⟧` nebo podobně). Je to největší zásah (session.ts zarovnává jen bloky nejvyšší úrovně).
7. **Inline tokeny** pro řádkové komponenty a podtržení: místo zamčení celého odstavce se komponenta ukáže jako nedělitelný token (Monaco guard na rozsah uvnitř řádku), text okolo zůstane upravitelný. MCP už stejný princip má (`⟦c:N⟧`). Návrh 4.1 to odložil jako „Inline tokeny později“.

### C. Komponenty („lehká editace“)

Soupis všech uzlů a značek, které Atlas registruje (`documentWidgets.ts`). U každého je uvedeno, zda má zápis, zda se ten zápis čte zpět a jak se pak chová ve zdroji:

| Komponenta | Zápis → čtení zpět | Ve zdroji dnes |
| --- | --- | --- |
| odstavec, nadpis, seznamy, úkoly, citace, informační box, oddělovač, tučné/kurzíva/kód/přeškrtnutí/zvýraznění/odkaz | CommonMark/GFM + `> [!NOTE]`, `==` | upravitelné (kromě znaků z bodu A) |
| tabulka | GFM, nebo ```` ```a-table ```` | upravitelná; chráněná při šířce sloupců, barvě buňky, výšce řádku nebo když na ni odkazuje graf |
| obrázek, odkaz na stránku | `![]()`, `[název](adresa)`; prezentaci a identitu vrací session podle adresy | upravitelné |
| nadpis požadavku | `## T {#id state=…}` | upravitelný (chráněný bez trvalého ID nebo uvnitř citace či seznamu) |
| matematika, diagram | `$…$`, `$$`, ```` ```mermaid caption=… ```` | upravitelné (dokumentace u diagramu s popiskem je zastaralá) |
| kontakt (blok i řádkový) | ```` ```a-contact ````, `[Jméno](a-contact:?…)` | upravitelný |
| graf | ```` ```a-chart ```` + tabulka `{#id}` | upravitelný; **graf propojený s tabulkou je vždy chráněný**, protože session kontroluje blok samostatně bez jeho tabulky |
| přehled | ```` ```a-overview ````; přehled požadavků jen vypočtený řádek | podle druhu |
| **příloha, OpenAPI, obsah dokumentu** | jen čitelný text, nečte se zpět | vždy chráněné |
| **YouTrack úkol, emoji, podtržení** (řádkové) | text, nečte se zpět | **zamknou celý odstavec, seznam nebo informační box** |
| skrytý obsah, starý blok požadavku, řádek závislostí | jen text | vždy chráněné |
| heslo (`::secret{}`) | starý direktivní zápis | upravitelné, kromě okrajových případů |

Tři zjištění, na kterých stojí návrh:

1. **Na serveru už jemnější model existuje.** Projekce pro MCP (`RichMarkdownProjection.cs`) nahradí každou řádkovou komponentu značkou `⟦c:N⟧`, takže odstavec zůstává textem. Zarovnání, šířky sloupců, barvy a výšky nechává mimo porovnání a sloučení je vrátí. Zdroj v editoru je dnes výrazně hrubší a pro stejný problém používá druhý mechanismus.
2. **Cílový dialekt už je navržený.** Spec `docs/superpowers/specs/2026-10-12-atlas-markdown-dialect.md` existuje v historii repozitáře (commit `7e83d98dd`, 5. 11. 2026), na této větvi ale není. Definuje:
   - ```` ```a-attachment ````, ```` ```a-openapi ````, ```` ```a-toc ```` a `a-diagram`;
   - YouTrack jako odkaz s titulkem `a-youtrack <id>` a emoji jako `:jméno:`;
   - pravidla escapování (§2.5) a kontrakt round tripu R1–R4 (§6): zápis a čtení zpět dávají tentýž dokument, kanonický text se nemění, čtení nikdy nespadne a server píše a čte stejně jako editor.

   Z komponent jsou implementované jen `a-contact`, `a-chart` a `a-table`, k nim navíc `a-overview`. Testy kontraktu nejsou.
3. **Rozšiřitelnost má základ.** Bloková komponenta (`defineMarkdownBlockModule`) může deklarovat `dialect: { tag, write, read, lossy }`; graf a kontakt to používají. Komponenta bez dialektu je ale tiše „ztrátová“ a končí jako chráněný blok. Nic nevynucuje, aby nová komponenta zápis měla, ani nic neověřuje, že funguje v seznamu, citaci nebo buňce a že ho server píše stejně.

### D. Uložení ze zdroje

8. Ověřit závod mezi vlastními neuloženými živými úpravami a uložením zdroje (`savePageSource` uloží vlastní úpravy, ale kontrolní uložení na serveru běží přes outbox asynchronně) a opravit hlášku `LiveCheckpointsHandler` („No author … may edit“), která v tomto případě neříká pravdu. Odmítnutí 409 (`collaboration_unsaved`, konflikt verze) se nikam nezapisuje, proto v logu nebylo nic; navrhuji ho zapisovat jako informaci s ID stránky.

## 5. Návrh: jedna smlouva pro komponentu a test, který ji vynutí

Cíl: chyby jako u Viktora (blok kódu, `&lt;`) se neopakují a další komponenty přibývají bez ručního hlídání. Jde o čtyři části. Žádná z nich nemění uložená data; mění se jen zápis a čtení Markdownu.

**5.1 Každý uzel a značka deklaruje svůj Markdown tvar.** Manifest schématu (`markdown-schema.json`, z něj čte i server) dostane u každého uzlu a značky jeden ze tří tvarů:

- `standard`: CommonMark nebo GFM, nebo rozšíření dialektu bez prefixu (`==`, `$`, mermaid, `> [!NOTE]`);
- `dialect`: ```` ```a-<název> ```` pro blok, `[…](a-<název>:…)` pro řádkový uzel;
- `token`: komponenta se v Markdownu ukáže jako nedělitelný token a vrací se podle identity. Na serveru je to dnešní `⟦c:N⟧`, ve zdroji token, který jde přesunout nebo smazat.

Uzel bez deklarace neprojde testem. „Ztrátové“ už není výchozí stav, ale výslovná volba `token`.

**5.2 Identita a upravitelné klíče.** U tvaru `dialect` komponenta uvede, které klíče jsou v textu upravitelné (název, druh grafu, hloubka obsahu, popisek přílohy…). Ostatní se vrací podle `id`, stejně jako dnes nadpis podle `{#id}` a obrázek podle adresy. To je „lehká editace“: ve zdroji jde upravit, co text nese, a zbytek komponenty se nepoškodí. Smazání bloku komponentu odstraní, přesun ji přesune.

**5.3 Test shody generovaný z manifestu (kontrakt R1–R4 ze specu).** Editor vygeneruje korpus, server ho ověří; stejný postup už funguje u verdiktů validátoru (`manifest.test.ts` → `verdicts.json`):

- pro každý uzel z manifestu: ukázkový výskyt (z výchozích dat modulu nebo z `examples` pluginu) v každém kontextu, kde ho schéma dovolí (odstavec, položka seznamu, úkol, citace, informační box, buňka tabulky);
- sada záludných textů z tohoto měření (entity, `==`, `$`, mezery na okraji formátování, ohraničení v kódu, koncové prázdné řádky, CR…);
- ověření: zápis → čtení dá stejný dokument (R1); kanonický text se nemění (R2); zdroj nechrání nic, co není `token` (R1 pro zdroj); serverový writer dá bajtově stejný text a serverový reader stejný dokument (R4);
- nová komponenta je v korpusu automaticky; bez deklarovaného tvaru nebo s rozbitým zápisem CI selže.

**5.4 Jeden mechanismus pro neprůhlednou komponentu.** Zdroj převezme model serveru: řádková komponenta je token uvnitř upravitelného textu a zarovnání, šířky a barvy se vrací podle identity bloku, místo aby blok chránily. Chráněný blok zůstane jen pro komponentu, která je `token` na úrovni bloku. Zdroj i MCP se tak chovají stejně a nová komponenta s tvarem `token` funguje v obou bez další práce.

## 6. Rozsah pro 5.4 (návrh s odhadem)

| # | Balík | Obsah | Odhad | Doporučení |
| --- | --- | --- | --- | --- |
| P1 | Writer bez pastí | escapování `==`, `$`, `&entita;`, `\:jméno:` (§2.5); mezery mimo formátování; editor i server; tolerantní porovnání ve zdroji | 1–1,5 dne | 5.4 |
| P2 | Diagnostiky zdroje | varování: blok kódu sahá do konce stránky, uvnitř kódu je řádek ```` ```jazyk ````, text vypadá jako entita | 0,5–1 den | 5.4 |
| P3 | Smlouva a test shody | tvar v manifestu (5.1), generovaný korpus a serverový test (5.3); oprava toho, co test najde | 2–3 dny | 5.4 (jádro požadavku) |
| P4 | Řádkové tokeny ve zdroji | YouTrack, emoji, podtržení, nevratná matematika, heslo: odstavec zůstane upravitelný; guard Monaca na rozsahu v řádku | 3–4 dny | 5.4 |
| P5 | Lehká editace komponent | graf propojený s tabulkou (kontrola v celém textu); ```` ```a-toc ````; YouTrack `a-youtrack <id>`; `:emoji:`; ```` ```a-attachment ```` (název, popisek; soubor podle id) | 3–4 dny | 5.4 graf, toc, YouTrack, emoji; příloha podle času |
| P6 | Uložení ze zdroje | závod s živými úpravami, pravdivá hláška v logu, záznam odmítnutí 409 | 0,5 dne | 5.4 |
| P7 | Jemnější ochrana v seznamech a tabulkách | chráněná jen položka nebo buňka, ne celý seznam či tabulka | 3–4 dny | 5.5 (největší zásah do session) |
| P8 | OpenAPI a skrytý obsah v dialektu | ```` ```a-openapi ```` s YAML, `> [!a-concealed]` | 2–3 dny | 5.5 |

P1–P6 jsou zhruba 10–14 dní práce. Pořadí: P1 a P2 (rychlé a viditelné), pak P3; ten najde, co dál chybí, a P4 a P5 se o něj opřou. Každý balík jde v malých commitech, se změnou editoru i serveru v jednom commitu, se změnou v CHANGELOG 5.4 a v page-source-editor.md (včetně opravy zastaralé věty o diagramu s popiskem) a s ukázkou v galerii, kde přibude UI (token ve zdroji).

Rizika:

- Změna writeru změní Markdown v MCP, exportu a vyhledávání (escapy a mezery). Uložená data se nemění, ale golden soubory a texty MCP ano.
- Tokeny uvnitř řádku v Monacu potřebují stejný guard jako chráněné bloky, včetně IME, vícenásobného kurzoru a nahrazení všeho.
- Spec z října se musí vrátit do repozitáře a znovu potvrdit (O-otázky v §8). Vrátit ho jako živý dokument v `docs/markdown/`, ne jako historii.

## Rozhodnutí (vlastník 2026-12-08)

**P1–P6 do 5.4**, P7 a P8 do 5.5. Stavba podle jednoho principu: zdroj je obyčejný Markdown a každá komponenta v něm má čitelný tvar, který jde upravit jako text; chráněný blok zůstává jen tam, kde to jinak nejde. Jeden test generovaný z manifestu to vynucuje i pro komponenty, které přibudou. Pořadí P1 a P2, P3, P4 a P5, P6.

Bezpečné výchozí odpovědi na otevřené otázky 2–4 (platí, dokud vlastník nerozhodne jinak):

- **Spec dialektu** se nevrací jako celek (většina by popisovala, co neexistuje). Závazný je test shody (P3); `page-source-editor.md` popisuje tvary, které skutečně fungují, a ze specu z `7e83d98dd` se přebírají jen tvary, které 5.4 implementuje.
- **Lehká editace** znamená klíče komponenty v jejím textovém tvaru (název, druh, hloubka, popisek, klíč úkolu, jméno emoji); co text nenese, se vrací podle identity. Obsah OpenAPI a skrytého obsahu ve zdroji je P8 (5.5).
- **Chyba při uložení**: P6 opraví závod s vlastními živými úpravami a zapíše odmítnutí 409 do logu podle domněnky z § 1; přesné znění od Viktora zatím nemáme.

Doplněno (vlastník 2026-12-08): **přílohy a hesla se ve zdroji upravovat nebudou.** Příloha (```` ```a-attachment ````) se nedělá a
zůstává chráněným tokenem; odkaz na heslo (`::secret{…}`, `:secret{…}`) má být ve zdroji také token, ne upravitelný zápis (dnes je v
`markdownForms.ts` veden jako `dialect`; změní se v rámci nového návrhu komponent). Implementace P1–P6 je zastavená, dokud vlastník
neschválí návrh komponentového modelu (`docs/markdown/design-markdown-components.md`).

## 7. Otázky na vlastníka

1. Rozsah 5.4: P1–P6 (doporučeno), nebo jen P1–P3 a zbytek do 5.5?
2. Vrátit spec dialektu z `7e83d98dd` jako závazný kontrakt (s aktualizací stavu)?
3. „Lehká editace“: stačí upravitelné klíče komponenty v jejím ```` ```a-… ```` bloku (název, druh, popisek), nebo i obsah (YAML OpenAPI, text skrytého obsahu) přímo ve zdroji? Data grafu a kontaktu už ve zdroji upravit jdou.
4. Přesné znění chyby při uložení od Viktora, ať P6 opravíme podle skutečnosti, ne podle domněnky.
