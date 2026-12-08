# Atlas 5.5 — roadmapa (rozpracováno)

Stav: **otevřeno 2026-12-08**, obsah se teprve skládá. Nic se zatím nestaví. Rozsah verze se potvrdí po bráně
spiku editoru (§ 1.3), asi dva týdny po začátku.

Kódové jméno: **(bude vybráno)**. Podle AGENTS.md jsou to dvě slova na stejné písmeno, druhé je ovoce, a písmena jdou
abecedou: po Woven Wolfberry (5.4) přichází **X**. Až bude jméno vybrané, přibude značka
`tooling/brand/<název>-mark.mjs` a `src/Atlas.Web/src/assets/brand/<název>.svg`.

Podklad: [mobile-app-analysis.md](mobile-app-analysis.md) (analýza rozsahu nativní aplikace, 2026-12-08).

Obsah verze:

1. **Editor na telefonu** (§ 1): hlavní téma a kritická cesta. Rozhoduje o strategii celé mobilní aplikace.
2. **Serverové předpoklady aplikace** (§ 2): OAuth a relace zařízení, `/api/v1` se schopnostmi, předání relace do
   WebView, vstup editoru. Vycházejí v běžných vydáních Atlasu a mají cenu i bez aplikace.
3. **Mobilní aplikace: technický náhled** (§ 3): co z fází aplikace patří do 5.5 a co přijde později.
4. **Zdroj stránky: P7 a P8** (§ 4): přesunuté z 5.4.

Rozhodnuto (vlastník 2026-12-08): mobilní linie začíná v 5.5 spiky; editor je nejtěžší část a jde první
(„jo nejsložitější bude ten editor… začni to psát jako plán pro 5.5“).

## 1. Editor na telefonu

### 1.1 Proč editor první

Požadavek vlastníka zní: živé úpravy jako na webu. Editor Atlasu je TipTap/ProseMirror + Yjs přes SignalR
(`src/Atlas.Markdown`, `src/Atlas.Markdown.Sync`). Server ho hlídá přísně:

- schéma musí být přesně stejné (`DocumentSchemaCompatibility.EnsureCompatible` v `src/Atlas.Markdown.Sync/DocumentSchema.cs`,
  jinak `[SCHEMA_MISMATCH]`);
- strážce obsahu dekóduje každou aktualizaci vlastním portem Yjs (`src/Atlas.Yjs`) a odmítne vše, co nezapsal y-tiptap
  stejně (`[INVALID_CONTENT]`).

Nativní editor ve Flutteru by proto musel bajtově napodobit y-tiptap, nést schéma každé verze serveru a znovu postavit
14 pluginů. To je řádově 6–12 osobo-měsíců a pak trvale dva editory (analýza § 3.2 b). Doporučená cesta je **skutečný
editor Atlasu ve WebView**, načtený z instalace (analýza § 3.3). Má vždy verzi serveru a undo, kurzory, strážce
i rezervované uzly zůstávají jedním kódem. Celé to stojí na jediné otázce: **dá se v tom na telefonu pohodlně psát?**
Na tu odpoví spike S-E a brána po něm.

### 1.2 Spike S-E na skutečných telefonech (5–7 dní)

Výsledkem je zpráva a seznam oprav, ne kód do produkce. Pro spike vznikne malá Flutter aplikace na vlastní větvi
(nesloučí se, dokud vlastník nerozhodne o umístění, § 8 otázka 6). Ta otevře editor z vývojové instance ve WebView.
Nejdřív se použije celá stránka `#/pages/<id>`, pak hrubý prototyp vstupu bez shellu (§ 1.4). Součástí spiku je volba
balíčku: `webview_flutter`, nebo `flutter_inappwebview` (kvůli JS kanálu, cookies a kontrole klávesnice).

Zařízení: iPhone s aktuálním iOS, Pixel s Gboardem, Samsung se Samsung Keyboard a jeden levný Android (≈ 4 GB RAM).
U každého scénáře se zkouší i se spolupracovníkem, který současně píše do stejného odstavce z webu.

| Scénář | Co se sleduje | Projde, když |
|---|---|---|
| Čeština s diakritikou | dlouhý stisk pro háček a čárku, prediktivní text, autokorekce nahrazující slovo, podtržení kompozice | žádný ztracený ani zdvojený znak, kurzor na správném místě (Gboard, Samsung, iOS) |
| Vzdálená změna během kompozice | spolupracovník píše do stejného odstavce, zatímco já skládám slovo | kompozice se nerozbije, obě změny zůstanou |
| Swipe psaní | Gboard glide, iOS QuickPath | celé slovo se vloží jednou, mezery sedí |
| Diktování | iOS diktování, Gboard hlas | text se vloží, interpunkce a velká písmena sedí |
| Mazání | backspace na začátku položky seznamu, úkolu, časového záznamu; Samsung (`keyCode 229`, `deleteContentBackward`) | chování jako na desktopu (sloučení, zrušení odrážky) |
| Výběr na iOS | úchyty, lupa, vybrat vše, kopírovat a vložit s formátováním z Poznámek a Mailu | výběr se dá táhnout přes bloky, vložení projde sanitizací jako na webu |
| Kurzor pod klávesnicí | psaní na konci dlouhé stránky, otevření a zavření klávesnice, otočení, výběrové lišty komponent | kurzor i lišty jsou vždy nad klávesnicí (dnes chybí `visualViewport`, § 1.10 E1) |
| Tabulky | klepnutí do buňky, vodorovný posun, přidání řádku, výběr přes buňky | dá se pohodlně upravit tabulka 5 × 10 |
| Vložení obrázku | nativní výběr fotky, nahrání, vložení uzlu, průběh, chyba | fotka z iPhonu (HEIC, 12–48 Mpx) skončí jako obrázek pod 10 MB |
| Undo a redo | z nativní lišty; vypnutý shake-to-undo | nezávislé kroky jako na webu (`CollaborationHistoryBoundary`) |
| Pozadí a návrat | aplikace na pozadí 1 min a 30 min, ztráta sítě | spojení se obnoví, offline je stránka jen ke čtení a aplikace to ukáže |
| Výkon | stránka s 2 000 bloky na levném Androidu | první viditelná odezva na úhoz ≤ 100 ms (P17 v `docs/interaction-rules.md`), plynulý posun |
| Čtečka obrazovky | VoiceOver a TalkBack: čtení, pohyb po odstavcích, psaní | základní psaní a čtení jdou |

Výstup:

- zpráva v `docs/markdown/mobile-editor-spike.md` se seznamem nálezů, každý se scénářem, zařízením a návrhem opravy;
- nálezy se stanou položkami E-n v § 1.10 s odhadem;
- verdikt pro bránu.

### 1.3 Brána po S-E (go / no-go)

O bráně rozhoduje vlastník podle zprávy ze spiku.

**Go, když platí všechno:**

1. Psaní česky na Gboardu, Samsung Keyboard a iOS neztratí ani nezdvojí znak, ani při současné úpravě od spolupracovníka.
2. Kurzor a lišty jsou po opravách vždy nad klávesnicí.
3. Výběr, kopírování a vkládání fungují systémově.
4. Odezva na úhoz je na středním Androidu ≤ 100 ms.
5. Opravy, které spike najde, jsou dohromady do ≈ 15 dní práce.

**No-go:** záložní cesta. Doporučená je F1.

| Varianta | Co to je | Cena | Co se ztratí |
|---|---|---|---|
| **F1 Editace po blocích** | Čtení zůstane nativní. Klepnutí na odstavec, nadpis nebo položku otevře nativní pole s inline Markdownem (jako titulky), uložení jde přes REST. Server ho zapíše do živého dokumentu jako spolupracovník; to už umí pro MCP a agenty (`Features/Collaboration/Domain/LivePageWrites.cs`, nástroj `atlas_update_section` v `Features/Mcp/Tools/DraftTools.cs:122`). Ostatní vidí změnu živě, telefon dostane změny ostatních přes `/hubs/live` po blocích. Komponenty (tabulky, diagramy, grafy) se na telefonu jen čtou. | ≈ 4–6 týdnů (endpoint v1 pro úpravu bloku s `expectedVersion`, nativní editor bloku s inline Markdownem, slučování konfliktu na úrovni bloku) | spolupráce po znacích a kurzory ostatních uvnitř bloku; úprava komponent |
| F2 Plně nativní editor | analýza § 3.2 b | 6–12 osobo-měsíců + trvale dvojí editor | nic, ale neúnosné pro jednoho vývojáře |
| F3 Bez editace v aplikaci | aplikace čte, komentuje a upozorňuje; úpravy přes mobilní web v prohlížeči | 0 | požadavek „živé úpravy v aplikaci“ |

Po no-go se § 1.4–1.9 nahradí F1 a S4 v § 2 odpadne. S1, S2 a S3 zůstanou (S3 pro WebView ostrůvky).

### 1.4 Vstup editoru bez shellu: `/embed/editor` (S4)

Nový vstup Vite v `src/Atlas.Web` (multi-entry, třeba `embed/editor.html` a `src/embed/editor.ts`). Načte se z originu
instalace, takže sedí CSP `connect-src 'self'` i kontrola `Origin` na hubech (`Platform/Hosting/AtlasPipeline.cs:44-50`).

- **Obsahuje:**
  - editor a spolupráci přes stejný `src/Atlas.Web/src/collaboration.ts` a `createSignalRMarkdownAdapter`;
  - stav uložení a publikace (`SaveState.vue`);
  - titulek stránky jako inline Markdown;
  - výběrové lišty a panely komponent editoru (`docs/markdown/decision-editor-component-ui.md`);
  - výběr zmínek a odkazů na stránky;
  - nahrání přílohy přes stávající `POST /api/pages/{pageId}/attachments`.
- **Neobsahuje:** shell, postranní panel, dock, komentáře (ty jsou v aplikaci nativně), hledání, upozornění.
- **Parametry z mostu, ne z URL:** stránka, motiv (režim, akcent), velikost písma, jazyk, omezený pohyb.
- **Jeden mechanismus pro jeden záměr** (`docs/ux-concepts.md`): plovoucí lišta formátování textu se v režimu embed
  nezobrazí, formátování textu je nativní lišta (§ 1.6). Lišty a panely komponent (tabulka, diagram, graf) zůstávají
  ve WebView, protože patří komponentě.
- **Rozpočet bundlu:** vlastní položka v `src/Atlas.Markdown/tests/package/bundle-budget.test.mjs` (navýšení je
  rozhodnutí zapsané v commitu, AGENTS.md).
- **Galerie:** příklad „Editor v aplikaci (most)“ v `ComponentGallery.vue` nad lokálním dokumentem, s výpisem zpráv
  mostu a tlačítky, která simulují nativní lištu. Slouží vývoji i testům; vstup sám není sdílená komponenta, ale most ano.

### 1.5 Most JS ↔ aplikace: verzovaný typovaný kontrakt

Most je hranice mezi dvěma nezávisle verzovanými částmi: editor přichází ze serveru, aplikace z obchodu. Proto je to
**výslovný kontrakt s verzí a testy, ne konvence**.

- **Zdroj pravdy:** TypeScript typy v `src/Atlas.Web/src/embed/bridge/contract.ts`. Z nich se generuje JSON Schema
  `bridge-schema.json` (commitovaná, stejný vzor jako manifest editoru: test ji vygeneruje a selže, když se liší; se
  `ATLAS_UPDATE_BRIDGE=1` ji přepíše). Z JSON Schema vzniknou typy Dartu v aplikaci, generátorem, ne ručně.
- **Verze:**
  - Handshake `hello { appVersion, bridgeVersions: [1] }` → `ready { bridgeVersion, atlasVersion, schemaRevision, commands[] }`.
  - Přidat zprávu nebo pole = aditivní změna, ohlášená v `commands[]`.
  - Odebrat nebo změnit = nová hlavní verze; editor umí aktuální a předchozí hlavní verzi.
  - Neznámá zpráva se ignoruje a nahlásí jako `error { code: "unknown_message" }`, nikdy nespadne.
- **Validace na obou stranách** podle schématu. Neplatná zpráva se odmítne s kódem, ne potichu.
- **Příkazy nejsou nový seznam.** Most vystaví příkazy editoru z jeho registru (`defineMarkdownCommand`,
  `queryCommand` v `src/Atlas.Markdown/src/core/commands.ts`), aplikace dostane jejich `id`, stav (povoleno, aktivní)
  a volá je podle `id`. Nový příkaz editoru se v aplikaci objeví bez změny mostu.

Zprávy verze 1:

| Směr | Zpráva | Obsah |
|---|---|---|
| aplikace → editor | `hello` | verze aplikace, podporované verze mostu |
| | `open` | `pageId`, volitelně `blockId`/`headingId` pro pozici posunu |
| | `command` | `id` požadavku, `name` z registru, `args`; odpověď `result { id, ok, error? }` |
| | `insertAttachment` | `attachmentId`, `kind` (`image`/`file`), název; po nativním nahrání |
| | `setViewport` | výška klávesnice, spodní bezpečná oblast, výška nativní lišty |
| | `setAppearance` | režim, akcent, měřítko písma, omezený pohyb, jazyk |
| | `flush` | dokončit čekající zápisy a vrátit stav uložení (před zavřením) |
| editor → aplikace | `ready` | verze mostu, verze Atlasu, `schemaRevision`, seznam příkazů |
| | `selection` | aktivní značky, typ bloku, stav příkazů, `canUndo`/`canRedo`; slučované, nejvýš jednou za snímek |
| | `connection` | `connecting`/`live`/`offline`/`readOnly`, `writable` (z `ProviderStatus` a `DocAccessLevel`) |
| | `save` | `saved`/`saving`/`unsaved`/`error`, stav publikace |
| | `navigate` | odkaz na stránku, kontakt, přílohu nebo URL; aplikace ho otevře nativně |
| | `pickFile` | požadavek na výběr obrázku nebo souboru (z bloku, ne z lišty) |
| | `error` | stabilní kód (`schema_mismatch`, `invalid_content`, `read_only`, `unknown_message`…) a česká zpráva |

Přenos: JS kanál WebView (`AtlasBridge.postMessage` s JSON) a odpověď přes `runJavaScript` do
`window.atlasBridge.receive`. Jiný kanál (cookies, URL, `localStorage`) most nepoužívá.

### 1.6 Nativní lišta nad klávesnicí

- Flutter widget přichycený k `MediaQuery.viewInsets.bottom`, posouvá se s klávesnicí ve stejném snímku.
- **Obsah:**
  - formát: tučně, kurzíva, přeškrtnutí, kód, odkaz;
  - blok: nadpis, odrážky, číslování, úkol;
  - „+“: fotka z fotoaparátu, galerie, soubor, tabulka, zmínka `@`, odkaz na stránku;
  - undo, redo, skrýt klávesnici.
  Stav (aktivní, povoleno) přichází jen ze zprávy `selection`; lišta nic nepočítá sama.
- **Nahrání:** fotku aplikace zmenší, převede HEIC na JPEG, nahraje přes `/api/v1` a pošle `insertAttachment`.
  Průběh ukáže na místě vložení.
- **Pohyb:** změna stavu tlačítek se prolne (`fast` 120 ms), stisk `scale(.98)` (`--atlas-press`). Lišta se nevysouvá
  vlastní animací, jede s klávesnicí. Omezený pohyb ponechá jen prolnutí ≤ 160 ms.
- **Přístupnost:** cíle 44 × 44 px, popisky pro VoiceOver a TalkBack, při velkém písmu se lišta vodorovně posouvá
  místo zalomení. Lehká haptická odezva při přepnutí formátu.
- **Hardwarová klávesnice** (tablet): zkratky jdou do editoru jako na webu, lišta se schová.

### 1.7 Předání relace do WebView (S3)

Aplikace má bearer token (§ 2, S1); WebView potřebuje cookie, protože editor volá interní `/api/*` a CSRF.

1. Aplikace zavolá `POST /api/v1/device/web-session` a dostane `{ code, expiresIn: 60 }`. Kód je jednorázový,
   v databázi uložený jako hash a svázaný s relací zařízení.
2. WebView otevře `/auth/handoff?code=…&returnUrl=/embed/editor.html`. Server kód spotřebuje a nastaví
   `ScaleAtlas.Session` se stejným `atlas_session` jako relace zařízení. Odvolání zařízení tak ukončí obě.
3. `returnUrl` projde stejnou kontrolou jako u OIDC (`Features/Auth/OpenIdConnect/OidcReturnUrl.cs`).
   `Referrer-Policy: same-origin` zabrání úniku kódu.
4. Kód podléhá politice `authentication` pro omezení pokusů.

### 1.8 Předehřátí a přechod do editace

- Po přihlášení aplikace drží jeden WebView na pozadí s načteným `/embed/editor.html` bez dokumentu: bundly z HTTP
  cache (hashované assety), písma a cookie. Otevření stránky je zpráva `open`, ne navigace.
- **Cíl:** z klepnutí na „Upravit“ do kurzoru ≤ 300 ms s teplým WebView, ≤ 1,5 s se studeným na středním Androidu.
  Měří se ve spiku a pak v každém vydání na stejných zařízeních.
- **Přechod z nativního čtení:**
  - stejná kotva posunu (`blockId`);
  - prolnutí vrstev `surface` (160 ms);
  - kostra jen po `--atlas-motion-defer` (150 ms), rychlé otevření nikdy neblikne.
  Písmo a metriky textu v editoru a v nativním čtení se shodují, aby přechod nebyl vidět.
- Při nedostatku paměti aplikace WebView uvolní a po návratu do popředí ho znovu nahřeje.

### 1.9 Co zůstává jedním kódem

| Oblast | Proč se nic nezdvojuje |
|---|---|
| Undo a redo | y-undo a `CollaborationHistoryBoundary` v editoru; nativní lišta volá příkaz `undo`/`redo` |
| Kurzory a přítomnost | awareness editoru, barvy přiděluje server (`CollaboratorPalette`) |
| Schéma a strážce | editor přichází ze serveru, `schemaRevision` vždy sedí; `AddAtlasMarkdownContentGuard` beze změny |
| Rezervované uzly | `secretReference`, `secretInlineReference` hlídá `SecretReferenceNodeGuard` beze změny |
| Offline | `allowOfflineEditing: false` jako na webu; most hlásí `connection: offline` a aplikace ukáže stav |
| Uložení a publikace | stejné endpointy a stejný `SaveState` |
| Zkratky | stejné jako na webu (tablet s klávesnicí) |

Nativní je jen lišta formátování, výběr a nahrání souborů, navigace mimo stránku a komentáře.

### 1.10 Opravy editoru, které najde spike (E-n)

Opravy patří do editoru (`src/Atlas.Markdown`) a vstupu embed. **Zlepší i mobilní web.** Každá má vlastní test a jde
do CHANGELOG 5.5. Kandidáti, které spike potvrdí nebo vyřadí:

| # | Oprava | Test |
|---|---|---|
| E1 | `visualViewport`: kurzor, výběrové lišty a panely komponent zůstanou nad klávesnicí (dnes v editoru chybí) | vitest pozicovací funkce se simulovaným viewportem; Playwright 390 px se zmenšeným `visualViewport`; ruční scénář na zařízení |
| E2 | Kompozice IME na Androidu: `beforeinput` a `deleteContentBackward` (Samsung, `keyCode 229`); vzdálená aktualizace Yjs během kompozice | Playwright v Chromiu přes CDP `Input.imeSetComposition` (kompozice + současná vzdálená změna); vitest `remoteApply` |
| E3 | Dotykový výběr v tabulkách a na uzlech komponent (klepnutí vybere uzel, ne text) | Playwright s dotykem (`hasTouch`) na 390 px |
| E4 | Vkládání z mobilních aplikací (HTML z Poznámek, Mailu, Gmailu) | vitest s ukázkami HTML ve `fixtures` |
| E5 | Režim embed: bez plovoucí lišty textu, panely komponent na úzké šířce přes celou šířku | Playwright na `/embed/editor.html` s falešným mostem |
| E6 | Výkon dlouhého dokumentu na slabém zařízení: `content-visibility` pro bloky mimo viewport (AGENTS.md „Fast first“) | měření latence v Playwright s omezeným CPU (CDP `Emulation.setCPUThrottlingRate`); limit v testu |

Rezerva na opravy: 10–15 dní. Kolik přesně, řekne spike.

## 2. Serverové předpoklady (běžná vydání Atlasu)

Vycházejí v 5.5 jako součást serveru, bez ohledu na to, kdy vyjde aplikace. Podrobnosti v analýze § 2.

| # | Balík | Obsah | Odhad | Testy | Má cenu i bez aplikace |
|---|---|---|---|---|---|
| S1 | OAuth a relace zařízení | OpenIddict **server** (dnes jen klient), kód + PKCE pro veřejného klienta `atlas-mobile`, návrat na `atlas://`, rotující obnovovací tokeny s detekcí opakovaného použití; relace zařízení s claimem `atlas_session` (odvolání a „Ukončit ostatní relace“ fungují stejně); bearer na `/api/v1` a obou hubech (`access_token` v query); zařízení v profilu mezi relacemi; přepínač správce „Mobilní aplikace“ a „Offline obsah“ | 15–20 dní | handler testy: vydání, rotace, opakované použití zneplatní rodinu, odvolání; HTTP test: PKCE povinné, přesná shoda `redirect_uri`, hub s bearer; migrace nových tabulek s testem nad existujícími řádky (vzor `FluentMigrationTests`) | ano: OAuth pro klienty MCP místo vkládání tokenu (rozhodnutí 9) |
| S2 | `/api/v1` pro aplikaci | `GET /api/v1/capabilities` (verze, moduly, `schemaRevision`, pluginy, limity, povolení aplikace a offline); pronájem spolupráce, nedávné a hledání ve v1 (pro 5.5 jen to, co potřebuje technický náhled, zbytek v 5.6); ETag na stránku; kontrola kompatibility OpenAPI v CI proti poslednímu vydání | 5–8 dní (část pro 5.5) | handler test schopností; HTTP test ETag/304; test kompatibility OpenAPI | ano: integrace a MCP vidí schopnosti instalace |
| S3 | Předání relace do WebView | § 1.7 | 2–3 dny | handler: jednorázovost, vypršení, odvolané zařízení → 401, nelokální `returnUrl` odmítnut; HTTP: cookie, `no-store`, přesměrování | ano: WebView ostrůvky, později i jiní klienti |
| S4 | Vstup `/embed/editor` a most | § 1.4, § 1.5 | 12–18 dní | test schématu mostu (generované = commitované); vitest adaptéru mostu s falešným kanálem (každý příkaz → stav editoru); Playwright 390 px s dotykem na vstup embed; rozpočet bundlu | ano: základ opravy mobilního webu (E1–E6) |

S1 a S2 jsou nejdelší serverová práce a nezávisí na výsledku spiku. Mohou začít souběžně se S-E.

## 3. Mobilní aplikace: co je v 5.5 a co později

5.5 nevydává aplikaci do obchodů. Dodá **technický náhled**: interní build (TestFlight, interní test Google Play),
který dokáže to nejtěžší od začátku do konce. Fáze podle analýzy § 1.3:

| Fáze (analýza) | Obsah | Verze |
|---|---|---|
| 0 — spiky | S-E (§ 1.2), S-A OAuth přes systémový prohlížeč s Keycloakem a Entrou (3–4 dny) | **5.5** |
| Technický náhled | výběr instalace podle URL, přihlášení přes OAuth (S1), bezpečné úložiště tokenů, nedávné a hledání jako jednoduchý seznam, otevření stránky v editoru (§ 1.4–1.8), nativní lišta, fotky a soubory, světlý a tmavý režim, cs/en pro těch pár obrazovek | **5.5** |
| 1 — čtení | design systém Flutteru (generátor tokenů z CSS), Knihovna, prostory, strom, nativní renderer s WebView ostrůvky, inbox upozornění, lidé, offline cache, náhledy obrázků (S6), zbytek S2 | 5.6 |
| 2 — upozornění | push přes relay (S5), `atlas://` odkazy, sdílení odkazu, „Co je nového“ | 5.7 |
| 3 — 1.0 | doladění editace, komentáře se zmínkami, přístupnost, vydání do obchodů | po 5.7 (podle rozhodnutí 2–5) |
| 4 — později | tablet, tabule, Projector, widget, share extension, offline úpravy (durable V2) | 1.x |

Technický náhled v 5.5 (aplikace):

| # | Balík | Obsah | Odhad | Závisí na | Testy |
|---|---|---|---|---|---|
| A1 | Základ | projekt Flutter, generovaný klient z `/api/v1/openapi.json`, výběr instalace, kontrola minimální verze přes `capabilities`, OAuth přes `ASWebAuthenticationSession` a Custom Tabs, tokeny v Keychain/Keystore, obnova tokenu, chybové stavy | 8–10 dní | S1, S2 | unit testy obnovy tokenu a kontroly verze; widget testy chybových stavů |
| A2 | Hostitel editoru | předehřátý WebView, předání relace, typy mostu generované ze schématu, nativní lišta, nahrání fotky (HEIC → JPEG, zmenšení), stav spojení a uložení | 8–12 dní | S3, S4, brána S-E | test generovaných typů proti `bridge-schema.json`; widget test lišty podle zpráv `selection`; integrační test proti Atlasu v Podmanu (vývojový nástroj) |
| A3 | Seznam a hledání | nedávné a hledání, otevření stránky | 3–4 dny | A1 | widget testy, zlatý snímek světlý i tmavý |
| A4 | CI a interní distribuce | GitHub Actions (Android na `ubuntu-latest`, iOS na `macos-latest`), podepisování, TestFlight a interní test Google Play; tajemství jen v GitHub Secrets | 3–5 dní | A1 | build v CI |

### 3.1 Pohyb a „Fast first“ v 5.5

Z AGENTS.md platí pro vstup embed, nativní lištu i technický náhled:

- **Jen tokeny.** Do Dartu se vygenerují z `src/Atlas.Web/src/motion.css`:
  - délky: `fast` 120 ms, `base` 200 ms, `slow` 280 ms, `surface` 160 ms, `defer` 150 ms;
  - křivky: `--atlas-ease-out` `Cubic(.22, 1, .36, 1)`, `--atlas-ease-inout` `Cubic(.65, 0, .35, 1)`;
  - stisk `--atlas-press` .98.
  Žádné literály. Generátor má test, že Dart odpovídá CSS.
- **Nic se neobjeví ani nezmizí skokem:**
  - obsah, který přichází, vystoupá a zprůhlední se;
  - seznamy s odstupem 40 ms, prvních osm;
  - dialog a spodní list rostou z .98 za 200 ms a mizí za 160 ms;
  - obrácená animace pokračuje z aktuální hodnoty.
- **Omezený pohyb** (`MediaQuery.disableAnimations` nebo volba ve vzhledu): jen prolnutí ≤ 160 ms, nikdy skok.
- **Fast first:**
  - shell a text stránky jsou první, sekundární data (přítomnost, historie) až potom;
  - rychlá odpověď nikdy neblikne kostrou, kostra až po 150 ms;
  - obrázky mají rezervovaný rozměr;
  - dlouhé seznamy jsou virtualizované;
  - v editoru `content-visibility` pro bloky mimo viewport (E6).
- **Fokus** je viditelný (2 px akcent) pro hardwarovou klávesnici a nikdy se neanimuje.
- **Kontrola:** telefon 390 px, iPad, oba motivy, velké písmo 200 %, omezený pohyb.

## 4. Zdroj stránky: P7 a P8 (přesunuto z 5.4)

Podklad: `docs/markdown/analysis-source-5.4.md` § 6 na větvi 5.4 (`claude/atlas-5-4-306e26`). Rozhodnutí vlastníka
2026-12-08: P1–P6 do 5.4, P7 a P8 do 5.5. Oba stavějí na testu shody generovaném z manifestu (P3) a na komponentovém
modelu (`docs/markdown/design-markdown-components.md`), který čeká na schválení. Začnou až po sloučení P1–P6 z 5.4.

| # | Balík | Obsah | Odhad | Testy |
|---|---|---|---|---|
| P7 | Jemnější ochrana v seznamech a tabulkách | Zdroj (`source/session.ts`) dnes chrání po celých blocích nejvyšší úrovně: jedna problematická položka zamkne celý seznam, jedna buňka celou tabulku. Chráněná bude jen položka nebo buňka, zbytek zůstane upravitelný jako text. Největší zásah do session zdroje. | 3–4 dny | korpus testu shody P3 rozšířený o seznamy a tabulky s jednou chráněnou položkou nebo buňkou; vitest session (úprava kolem chráněné položky, smazání, přesun); měření chráněných bloků nad skutečnou wiki jako v `page-source-editor.md` |
| P8 | OpenAPI a skrytý obsah v dialektu | ```` ```a-openapi ```` s YAML specifikace a `> [!a-concealed]` pro skrytý obsah, v editoru i serveru (`EditorMarkdownWriter.cs`, `MarkdownToRich.cs`) v jednom commitu. Přílohy a hesla zůstávají tokeny (vlastník 2026-12-08). | 2–3 dny | korpus shody (R1–R4: zápis → čtení, kanonický text, serverový writer bajtově shodný); ukázky v `atlas_get_syntax` |

P8 pomůže i aplikaci a MCP: OpenAPI a skrytý obsah budou mít čitelný textový tvar, takže je vyhledávání a nativní
renderer zobrazí bez WebView ostrůvku aspoň jako text.

## 5. Pořadí práce a kritická cesta

```
týden 1–2   S-E spike ──────────────► BRÁNA (vlastník)
            S-A spike    S1 začíná      │
                                        ├─ go ──► S4 vstup a most ─► E1–E6 ─► A2 hostitel ─► technický náhled
            S1 ──────────────────────► S2 ─► S3 ─► A1 základ ─► A3 ─────────────────┘
                                        └─ no-go ► F1 editace po blocích (S4 odpadá)
P7, P8 po sloučení P1–P6 z 5.4, nezávisle na mobilní linii
```

Kritická cesta: **S-E → brána → S4 → E-n → A2**. S1 → S2 → S3 → A1 běží souběžně a nesmí být delší.

Odhad 5.5 celkem (dny práce, jeden vývojář):

| Část | Dny |
|---|---|
| spiky S-E a S-A | 8–11 |
| server S1–S4 | 34–49 |
| opravy editoru E1–E6 | 10–15 |
| aplikace A1–A4 | 22–31 |
| P7 a P8 | 5–7 |
| **celkem** | **≈ 79–113** |

Pokud je to na jednu verzi moc, odloží se A3 a A4 (technický náhled se pak instaluje ručně z CI) a zbytek S2 do 5.6.
Pořadí S-E → brána → S1 se nemění.

## 6. Rizika

| Riziko | Dopad | Jak snížit |
|---|---|---|
| Psaní ve WebView na Androidu (IME, Samsung, diakritika) | celá strategie | S-E první, brána s měřitelnými kritérii, záloha F1 |
| Vzdálená změna Yjs během kompozice | ztracené znaky při spolupráci | scénář ve spiku, E2 s testem přes CDP `Input.imeSetComposition` |
| Firemní IdP a podmíněný přístup (Entra, správa zařízení) | přihlášení nejde u části instalací | S-A s Keycloakem a Entrou, systémový prohlížeč, nikdy vložený WebView |
| Most se rozejde mezi verzí serveru a aplikace | editor v aplikaci nefunguje proti nové nebo staré instalaci | verzovaný kontrakt s handshake, dvě hlavní verze současně, test schématu v CI |
| Rozpočet bundlu vstupu embed | pomalý studený start | vlastní položka rozpočtu, předehřátí, líné moduly jako dnes |
| Bezpečnost relace zařízení a předání | převzetí účtu | rotace a detekce opakovaného použití, jednorázový kód 60 s, odvolání ruší vše |
| Rozsah verze pro jednoho vývojáře | 5.5 se protáhne | brána po dvou týdnech potvrdí rozsah; A3/A4 a zbytek S2 se dají odložit |

## 7. Testy (souhrn)

Podle AGENTS.md: nejmenší test, který změnu dokáže; každý nový test má důvod; HTTP test jen pro to, co přidává HTTP.

- **Server:** handler testy S1 a S3 (pravidla); HTTP testy jen pro OAuth endpointy, bearer na hubu, předání relace
  a ETag; migrace s testem nad existujícími řádky; `Smoke` jen jeden nebo dva testy (přihlášení zařízení, hub s bearer).
- **Editor a web:** test schématu mostu; vitest adaptéru mostu; E1–E6 podle tabulky v § 1.10; Playwright na
  `/embed/editor.html` při 390 px s dotykem a falešným mostem; `responsive-*.spec.ts` pro změny mobilního webu.
- **Aplikace:** unit a widget testy (`flutter test`), zlaté snímky lišty a seznamu ve světlém i tmavém režimu a při
  200 % písmu, generované typy mostu proti schématu. Integrační test proti Atlasu v Podmanu je vývojový nástroj,
  ne brána CI.
- **Ruční scénáře na zařízeních:** tabulka § 1.2 se zopakuje před každým vydáním náhledu na stejné sadě zařízení
  (IME automat spolehlivě nepokryje).

## 8. Rozhodnutí vlastníka

Rozhodnuto:

- **Začít v 5.5 spiky, editor první** (2026-12-08).
- **P7 a P8 v 5.5** (2026-12-08, přesunuto z 5.4).

Otevřené (z analýzy § 8):

1. **Editor ve WebView (hybrid).** Doporučuji: nativní aplikace, editor Atlasu ve WebView z instalace s nativní lištou
   a verzovaným mostem (§ 1). Alternativa je plně nativní editor (6–12 osobo-měsíců navíc a trvale dva editory).
   Konečné potvrzení po bráně S-E.
2. **Vydavatel:** kdo aplikaci vydá v App Store a Google Play, pod jakým názvem a ID balíku (do repozitáře nic firemního).
3. **Push:** centrální relay (kdo ho provozuje), nebo 1.0 bez push? Týká se 5.7, ale ovlivní S1 (registrace zařízení).
4. **Minimální verze serveru:** je v pořádku, že aplikace bude vyžadovat Atlas 5.5 nebo novější?
5. **Offline data:** smí aplikace ve výchozím stavu ukládat obsah na telefon, nebo jen když to správce povolí?
6. **Monorepozitář:** adresář `mobile/` v tomto repozitáři s vlastní verzí aplikace (doporučeno)? Do rozhodnutí žije
   kód spiku na vlastní větvi.
7. **Rozsah 1.0:** tablet a iPad, tabule a Projector až v 1.x?
8. **Pádová hlášení:** jen do vlastní instalace (AppLogs), nebo i služba třetí strany (Sentry, Crashlytics)?
9. **OAuth pro MCP:** má S1 rovnou nabídnout OAuth i klientům MCP (metadata chráněného zdroje, registrace klienta)?

## Později

- Fáze 1–4 aplikace (§ 3): čtení a offline v 5.6, push v 5.7, 1.0 do obchodů, tablet a tabule v 1.x.
- Offline úpravy přes durable V2 (`collab/recovery/durableJournal.ts`, `MarkdownSyncHub.Authority.cs`).
- Zbytek `/api/v1` pro čtení (Knihovna, kanál změn, obsah prostoru, předvolby upozornění) a náhledy obrázků (S6).
