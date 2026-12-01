# Obrázek v záhlaví stránky (5.3)

Stav: **v produktu** (5.3, plán § 7a). Příklad v galerii: `/?gallery=1#/gallery/page-header` na Vite serveru
(`src/Atlas.Web/src/components/dev/PageHeaderExample.vue`, galerie nepotřebuje server). Kód: `PageHeaderCover.vue` (vrstva
za hlavičkou), `PageHeaderImageField.vue` (řádek v panelu Vzhled, `PageIconPicker`), `pageHeaderImage.ts` (který obrázek
stránka ukáže), na serveru `PageDecorations` a `Space.PageHeaderImage`. Snímky níže jsou z prototypu, podle kterého se stavělo.

## Co to je

Obrázek leží za horní částí stránky. Název stránky stojí na jeho spodní části a obrázek se rozplývá do pozadí stránky.
Nikdy není povinný: zapíná se v nastavení prostoru a každá stránka ho může změnit ve svém vzhledu. Nový výběr ani nový
mechanismus nastavení nevzniká. Prototyp skládá existující komponenty: `SpaceCoverImage` (duotón v barvách prostoru,
nahraná fotografie bez sladění), `SpaceCoverGallery` (výběr kresby), `AppearancePicker`, `OptionPills`, `SettingsRow`,
`InlineReveal` a `WorkspaceSidePanel`.

![Kresba, světlý motiv](prototypes/page-header-cover/01-kresba-svetly-1440.png)
![Kresba, tmavý motiv](prototypes/page-header-cover/02-kresba-tmavy-1440.png)
![Fotografie, světlý motiv](prototypes/page-header-cover/03-fotografie-svetly-1440.png)
![Fotografie, tmavý motiv](prototypes/page-header-cover/04-fotografie-tmavy-1440.png)
![Šest kombinací vedle sebe](prototypes/page-header-cover/15-vedle-sebe.png)

## Model nastavení

**Prostor** (Nastavení prostoru › Obecné, nový řádek pod obrázkem prostoru): „Obrázek v záhlaví stránek“ s volbami
**Bez obrázku** (výchozí) a **Obrázek prostoru**. Ukládá se s formulářem (Uložit), jako ostatní nastavení prostoru;
obrázek prostoru sám se dál ukládá hned. Výchozí Bez obrázku znamená, že aktualizace žádnou existující stránku nezmění.

![Nastavení prostoru](prototypes/page-header-cover/14-nastaveni-prostoru.png)

**Stránka** (panel Vzhled pod názvem, pod ikonou a barvou): „Obrázek v záhlaví“ s volbami **Podle prostoru** (výchozí),
**Vlastní obrázek** a **Bez obrázku**. Vlastní obrázek odkryje volbu zdroje:

- **Kresba z katalogu**: stejná `SpaceCoverGallery` jako u prostoru. Její „Automaticky“ u stránky vybere kresbu podle
  názvu stránky (stejné hledání jako u prostoru), „Bez obrázku“ přepne na Bez obrázku.
- **Obrázek z příloh stránky**: obrázky, které už stránka má jako přílohy, s přepínačem „Sladit do barev prostoru“.
  Nový obrázek se přidá jako příloha, vlastní nahrávání pro záhlaví nevzniká.

Panel ukazuje změnu hned na stránce. Uloží se tlačítkem Použít (Ctrl+Enter), Zrušit ji vrátí, stejně jako dnešní ikona
stránky (`PageIconPicker`).

![Vzhled stránky, kresba](prototypes/page-header-cover/12-vzhled-stranky.png)
![Vzhled stránky, přílohy](prototypes/page-header-cover/13-vzhled-prilohy.png)

Výsledný obrázek: Bez obrázku → nic; Vlastní → kresba nebo příloha stránky; Podle prostoru → obrázek prostoru, pokud
má prostor zapnuto „Obrázek prostoru“ a nějaký obrázek má, jinak nic. Kresby jsou vždy v barvách prostoru.

## Detaily vzhledu

- **Kontrast názvu.** Název má vždy barvu textu stránky, žádnou barvu navíc. Obrázek se rozplývá maskou (`mask-image`),
  ne překryvem v barvě, takže funguje nad jakýmkoli pozadím, barvou zvýraznění a v obou motivech. Pod názvem je obrázek
  viditelný nejvýš z 35 %, kolem písma je jemná záře v barvě stránky (`text-shadow`) a fotografie se v tmavém motivu
  ztlumí (`brightness(.78)`). Kresby jsou v duotónu prostoru, takže ve světlém motivu jsou světlé, v tmavém tmavé.
- **Pevná výška.** Výšku určuje jen šířka pracovní plochy (`clamp(150px, 19cqi, 280px)`, na telefonu 132 px), ne
  obrázek. Pomalý obrázek nic neposune; dorazí-li pozdě, prolne se (`SpaceCoverImage` to už umí). Hlavička dostane
  60 % této výšky jako horní odsazení, název tak stojí na spodní, rozplývající se části.
- **Šířka.** Dvě varianty, viz níže.
- **Dok stránky.** Obrázek patří pracovní ploše (container query), ne oknu: s otevřeným dokem se zúží spolu se stránkou,
  přes plovoucí dok zůstane celý.
- **Telefon 390 px.** Nižší pás, název 28 px, obrázek se ořízne na střed.
- **Pohyb.** Zapnutí a vypnutí prolne obrázek (`--atlas-motion-slow` / `base`) a posune hlavičku na nové místo.
  Změna z otevřeného panelu Vzhled místo toho posune okno o rozdíl výšky, takže panel i volba, na kterou čtenář právě
  klikl, zůstanou pod ukazatelem; plynule se posune jen to, co posunutí okna nepokryje (stránka na úplném začátku).
  Záře kolem názvu se prolne spolu s obrázkem. S omezeným pohybem zůstane jen krátké prolnutí. Při běžném otevření stránky se nic neanimuje, obrázek tam je od
  prvního snímku spolu se stránkou.
- **Tisk a PDF.** Export do PDF kreslí vlastní dokument (`print/PrintDocument.vue`), obrázek v něm není. Pro tisk
  z prohlížeče má obrázek `@media print { display: none }` a hlavička vrátí odsazení (ověřeno emulací tisku).

![Dok otevřený, 1440 px](prototypes/page-header-cover/09-dok-1440.png)
![Dok otevřený, 1280 px](prototypes/page-header-cover/10-dok-1280.png)
![Telefon 390 px](prototypes/page-header-cover/11-telefon-390.png)

## Šířka: rámec stránky, nebo celá plocha

| Varianta | 1920 px | 3440 px |
|---|---|---|
| Celá pracovní plocha, nejvýš `--atlas-page-max` (1600 px) | ![](prototypes/page-header-cover/08-plocha-1920.png) | ![](prototypes/page-header-cover/05-plocha-3440.png) |
| Rámec stránky (960 px), boky se rozplývají | ![](prototypes/page-header-cover/07-ramec-1920.png) | ![](prototypes/page-header-cover/06-ramec-3440.png) |

Plocha bez stropu se na 3440 px nevyplatí: kresba 32 : 11 se zvětší na rozmazaný pás
([snímek](prototypes/page-header-cover/05b-plocha-bez-stropu-3440.png)). Proto má varianta „celá plocha“ strop
`--atlas-page-max`, stejný jako ostatní rámce stránek, a za ním se boky rozplynou.

**Doporučení: celá pracovní plocha se stropem `--atlas-page-max`.** Na 1280–1920 px působí jako záhlaví stránky,
ne jako obrázek vložený do textu, a na širokém monitoru se chová jako rámec. Užší rámec (960 px) vypadá jako ilustrace
nad textem a s otevřeným dokem nebo úzkým oknem je od plné šířky k nerozeznání.

## Datový model (5.3, migrace 2026120160)

- **Prostor:** jeden sloupec na `Space` (`PageHeaderImage`: `Off` / `SpaceCover`), jako `PublicationMode`. Migrace s
  výchozí `Off`, záloha prostoru ho nese s sebou, starší záloha bez něj znamená `Off`.
- **Stránka:** `PageDecoration` (dnes `Icon`, `Color`, verzovaná po revizích přes `RevisionId`) dostane `HeaderImage`
  (`Inherit` / `Catalog` / `Attachment` / `None`), `HeaderCatalogKey`, `HeaderAttachmentId` a `HeaderTinted`. Výchozí
  `Inherit`, takže migrace nemění data. Vzhled stránky se tím stává součástí revize jako ikona: návrat k verzi vrátí
  i obrázek.
- **Bez nového úložiště souborů:** vlastní obrázek je odkaz na přílohu stránky (kontrola vlastnictví přílohy, jako
  u obrázků v obsahu). Záloha a obnova stránky přílohy už nesou; nahrávání a velikostní limity pro záhlaví nevznikají.
  Smazaná příloha znamená „bez obrázku“, ne chybu.
- **Strom stránek** (`PageTreeItem`) už nese `Decoration`. Když ponese i to, zda stránka má obrázek, a výšku pásu
  (ne obrázek), kostra příchodu stránky (`arriving` v `App.vue`) rezervuje místo od prvního snímku a nic neposkočí.
- **MCP a API:** `atlas_set_decoration` a `atlas_list_appearance` rozšířit o obrázek v záhlaví (kresba katalogu nebo
  příloha), jinak by ho AI nastavit nemohla.
- **Ovlivněné části:** `PageDecorations` (handler, kontrakt, reader, zálohy), `Spaces` (nastavení, zálohy),
  `SpaceCoverField` (nový řádek), `PageIconPicker` (nový řádek, název tlačítka „Vzhled“ místo „Změnit ikonu“),
  `App.vue` (záhlaví stránky), `print` beze změny.

## Jak je to postavené (5.3)

- **Rozhodnuté otázky:** duotón v barvách prostoru; prostor má jen Obrázek prostoru; domovská stránka prostoru se
  `SpaceHeader` záhlaví nemá (je to přehled prostoru, ne stránka); jedna pevná výška; veřejný odkaz ukáže kresbu a přílohu
  jen tehdy, když ji sdílená verze používá (stejné pravidlo jako u příloh odkazu), nahraný obrázek prostoru nikdy.
- **Příloha jako obrázek v záhlaví** musí být obrázek přiložený k té stránce (jinak 400). Čtenář publikované stránky ji smí
  otevřít, i když ji text nepoužívá: obrázek v záhlaví k němu dorazí hned jako ikona (`AttachmentCatalog`). Smazaná
  příloha se čte jako Bez obrázku. Nová stránka zdědí po rodiči nebo šabloně jen ikonu a barvu, obrázek v záhlaví ne.
- **Strom stránek** nese v `Decoration` volbu stránky; kostra příchodu stránky z ní a z prostoru spočítá obrázek a rezervuje
  mu místo. Prostor nese `pageHeaderImage` v seznamu prostorů, takže po uložení Obecné se otevřená stránka změní hned.
- **MCP:** `atlas_set_decoration` přijímá `headerImage`, `headerCatalogKey`, `headerAttachmentId`, `headerTinted` (samotné
  `headerImage` ikonu ponechá), `atlas_get_labels` ho vypíše a `atlas_list_appearance` nabízí kresby.
- **Záloha:** záloha instalace nese oba sloupce (tabulky `Space` a `PageDecoration`); archiv obsahu (ZIP) nastavení prostoru
  ani vzhled stránek nenese, ani dosud.
- **Kontrast názvu, změřeno na pěti skutečných fotografiích** (tapety Windows, nahrané jako přílohy, bez sladění): fotografie
  složená přes masku, ořez `center 35%` a v tmavém motivu ztlumení, poměr barvy textu ke každému pixelu v obdélníku názvu,
  bez započtení záře. Šířky 1168 px (výška 222), 1600 px (280) a telefon (132). Nejhorší pixel 4,4 : 1 (tmavý motiv,
  1600 px), 5. percentil všude aspoň 5,1 : 1, medián 6,9–11,6 : 1. Název je velké písmo (stačí 3 : 1, běžný text 4,5 : 1),
  takže maska zůstává, jak je.

## Otevřené otázky (rozhodnuto, viz výše)

1. **Barva duotónu:** prostor, nebo barva stránky, když ji stránka má? Duotón v barvě stránky by odlišil stránky téhož
   prostoru; v prostoru s obrázkem by ale stránky přestaly vypadat jako jeden celek.
2. **„Obrázek prostoru“ jako jediná volba prostoru:** stačí, nebo chcete i „Automaticky podle názvu stránky“ (každá
   stránka vlastní kresbu z katalogu)? Technicky snadné, ale stovky stránek s různými kresbami mohou působit neklidně.
3. **Domovská stránka prostoru a šablony:** má záhlaví stránky ukazovat i stránka s přehledem prostoru, kde už je
   `SpaceHeader` s obrázkem? Doporučení: ne, dva obrázky nad sebou.
4. **Výška:** jedna pevná, nebo volba Nízký / Vysoký? Prototyp má jednu; další volba by šla proti „jednoduše zapnout“.
5. **Veřejné publikace a sdílené odkazy:** ukazovat obrázek i tam? Kresby ano; přílohy jen pokud je příloha veřejná.
6. **Kontrast nahraných fotografií:** maska a záře stačily na všech ukázkách, ale skutečné fotografie mohou být
   kontrastnější. Před vydáním změřit na několika skutečných přílohách a případně masku zesílit.
