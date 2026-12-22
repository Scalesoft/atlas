# Atlas 5.5 — roadmapa (rozpracováno)

Stav: **otevřeno 2026-12-08**, 2026-12-21 rozšířeno o výsledek celkového auditu (§ 9–14). Drobné a střední nálezy auditu
vyjdou jako oprava **5.4.2**; sem patří jen velké věci. Rozsah auditních témat je **návrh**, potvrdí ho vlastník (§ 14). Rozsah mobilní
linie se potvrdí po bráně spiku editoru (§ 1.3), asi dva týdny po začátku.

Kódové jméno: **(bude vybráno)**, návrh **Xenial Ximenia** („pohostinný“ sedí k verzi o spolupráci;
ximénie je jedlý plod tropického keře, anglicky „sour plum“). Podle AGENTS.md jsou to dvě slova na stejné písmeno, druhé je ovoce, a písmena jdou
abecedou: po Woven Wolfberry (5.4) přichází **X**. Až bude jméno vybrané, přibude značka
`tooling/brand/<název>-mark.mjs` a `src/Atlas.Web/src/assets/brand/<název>.svg`.

Podklad: [mobile-app-analysis.md](mobile-app-analysis.md) (analýza rozsahu nativní aplikace, 2026-12-08).

Verze má dvě linie, které na sobě nezávisí:

**Linie A: spolehlivá spolupráce a srozumitelný Atlas** (§ 9–13, z auditu). Doporučené hlavní téma verze: pocítí ji každý
uživatel hned.

| Téma | § | Priorita | Odhad (dny) |
|---|---|---|---|
| A1 Nic se neztratí | 9.1 | 1 | 25–41 |
| A2 Historie všeho | 9.2 | 1 | 15–20 |
| A3 Koš a obnova pro každého | 9.3 | 1 | 6–10 |
| A4 Sdílený koncept | 10.1 | 1 | 8–12 |
| A5 Sledování a oznámení | 10.2 | 1 | 12–18 |
| A6 Diskuse 2 | 10.3 | 2 | 12–16 |
| A7 Navigace, domov a nový kolega | 11.1 | 2 | 16–24 |
| A8 Jeden model akcí nad objekty | 11.2 | 2 | 10–15 |
| A9 Psaní: vkládání, seznamy a tabulky | 11.3 | 2 | 15–25 |
| A10 Správa a nastavení | 11.4 | 2 | 12–18 |
| A11 Architektura webu | 12.1 | 1 (první kroky) | 25–35 |
| A12 Architektura serveru | 12.2 | 2 | 22–33 |
| A13 Slovník a jazyk | 11.5 | 2, ale jako první | 3–5 |

**Linie B: mobil** (§ 1–8, beze změny):

1. **Editor na telefonu** (§ 1): kritická cesta linie B. Rozhoduje o strategii celé mobilní aplikace.
2. **Serverové předpoklady aplikace** (§ 2): OAuth a relace zařízení, `/api/v1` se schopnostmi, předání relace do
   WebView, vstup editoru. Vycházejí v běžných vydáních Atlasu a mají cenu i bez aplikace.
3. **Mobilní aplikace: technický náhled** (§ 3): co z fází aplikace patří do 5.5 a co přijde později.
4. ~~Zdroj stránky: P7 a P8~~ (§ 4): vráceno do 5.4 a hotovo tam (vlastník 2026-12-13).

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

## 4. Zdroj stránky: P7 a P8

Vráceno do 5.4 (vlastník 2026-12-13: žádné dluhy do další verze) a hotovo tam: `docs/atlas-5.4-plan.md` § 6.

## 5. Pořadí práce a kritická cesta

```
týden 1–2   S-E spike ──────────────► BRÁNA (vlastník)
            S-A spike    S1 začíná      │
                                        ├─ go ──► S4 vstup a most ─► E1–E6 ─► A2 hostitel ─► technický náhled
            S1 ──────────────────────► S2 ─► S3 ─► A1 základ ─► A3 ─────────────────┘
                                        └─ no-go ► F1 editace po blocích (S4 odpadá)
```

Kritická cesta: **S-E → brána → S4 → E-n → A2**. S1 → S2 → S3 → A1 běží souběžně a nesmí být delší.

Odhad 5.5 celkem (dny práce, jeden vývojář):

| Část | Dny |
|---|---|
| spiky S-E a S-A | 8–11 |
| server S1–S4 | 34–49 |
| opravy editoru E1–E6 | 10–15 |
| aplikace A1–A4 | 22–31 |
| **celkem** | **≈ 74–106** |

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
- ~~P7 a P8 v 5.5~~ (2026-12-08); 2026-12-13 vráceno do 5.4 a hotovo.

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

---

# Linie A: spolehlivá spolupráce a srozumitelný Atlas

Podklad: audit 2026-12-21 nad `3458c1e70` (5.5.0-dev). Devět nezávislých průchodů: klient spolupráce, trvalost dat na serveru,
tabule a objekty, shell a responzivita, nastavení a lidé, editor, architektura webu, architektura serveru, koncepty produktu.
Nálezy jsou doložené reprodukcí v běžící aplikaci se dvěma až třemi účty, nebo přesným místem v kódu. Odhady jsou hrubé, z četby
kódu, ne z měření.

Co audit potvrdil jako zdravé, a proto se **nemění**: dva synchronizační mechanismy (Yjs pro text, serverem řazené změny pro
strukturu); potvrzení až po zápisu do databáze (po tvrdém zabití serveru zůstalo 98 z 98 potvrzených změn); outbox a oznámení až
po zápisu; úplnost zálohy proti schématu; samostatné implementace Markdownu v C# a v TypeScriptu držené zlatými testy (jejich
přepis se do 5.5 nenavrhuje).

## 9. Nic se neztratí

### 9.1 A1: Nic se neztratí

**Problém.** Napsaný text je v bezpečí, až když ho potvrdí server. Mezi stiskem klávesy a potvrzením existuje jen v paměti karty.
Audit našel přes dvacet cest, kterými se tiše ztrácel: odchod ze stránky, konec relace, přesun nebo koš od kolegy, odmítnutá
dávka tabule, obnova verze. Opravují se jednotlivě a hned. Společná příčina ale zůstává: každé místo řeší „co s nepotvrzeným
a neuloženým“ po svém.

**Cíl.** Jedno pravidlo na obou stranách:

1. Server nikdy nesmaže text, který potvrdil, dokud není v revizi.
2. Klient nikdy nezahodí text, který server nepotvrdil, bez vědomí autora.
3. Stav uložení říká pravdu, a to třemi slovy: *Uloženo*, *Jen v tomto okně*, *Nepodařilo se uložit*.

| Krok | Obsah | Odhad | Závisí na |
|---|---|---|---|
| N1 Server: „nejdřív ulož, pak přepiš“ | Jediný krok pod zámkem dokumentu před každou výměnou generace (stránky i položky tabule) místo dnešních čtyř pravidel (odmítnout cizí, zahodit vlastní, uložit předem jen pro MCP, zahodit vše). Co nejde uložit, zůstane jako obnovitelný koncept autora. Odstraní varianty `RequireNoForeignUnsavedAsync` a `RefusesOwnUnsaved`. | 5–8 | oprava SYNC-1 až 3 |
| N2 Publikovat a pojmenovat verzi, i když kolega píše | Dnes klient čeká na klid, který nepřijde, a po 10 s to vzdá (77 ze 78 pokusů skončilo 409). Server si vezme zámek dokumentu, promítne aktuální stav a uloží ho, jako to už umí `LivePageWrites.CheckpointAsync`. Cizí úpravy zůstanou podepsané svým autorem. | 2–3 | N1 |
| N3 Revize tvoří jen server | Klient posílá úpravy a ukazuje, co není potvrzené. Titulek má vlastní malý endpoint. Zmizí `pageAutosave.ts`, smyčka opakování v `savePage.ts` a volba klienta, který dělá snímky (`SYNC-L2`). | 8–12 | N2 |
| N4 Fronta tabule, která se přizpůsobí | Odmítnutá dávka se nad novým stavem přepočítá a pošle znovu. Co už nejde použít, ukáže panel „Neuložené změny“ s kopírováním a obnovou. | 5–8 | opravy BOARD-1 až 4 |
| N5 Odolnost proti pádu karty (**rozhodnutí vlastníka, § 14**) | Malý místní deník nepotvrzených úprav v IndexedDB: zapíše se při odeslání, smaže při potvrzení, patří účtu a instalaci, vyprší za 14 dní, odhlášení ho smaže. Po návratu: „Obnovili jsme neodeslané úpravy z 14:32“. Stejně rozepsané komentáře. **Není to práce offline**, bez spojení se dál nepíše. | 5–10 | N3 |

**Nepoužitý protokol V2** (trvalý journal, `DurableSignalRYjsProvider`, `collab/recovery`, autorita na serveru; tisíce řádků včetně
testů): Atlas neimplementuje jeho úložiště, přepisuje celý snímek při každém úhozu a neumí vyměněnou generaci. Doporučuji
odstranit a offline úpravy (mobil 1.x) navrhnout nad N3 a N5. Do rozhodnutí se nerozšiřuje.

**Testy.** Trvalá sada „ztráta textu“ v `tests/browser`: zpoždění 0, 150 a 1 000 ms a výpadek × způsob odchodu (odkaz, Zpět,
odhlášení, konec relace, koš, přesun, odebrání práva, obnova verze) × stránka, poznámka, blok, komentář, formulář. Měří se počet
ztracených znaků, limit je nula nebo výslovná nabídka textu.

**Rizika.** Pořadí zámků (dokument před databází) u podstromu; cena promítání na serveru (změřit); soukromý text na sdíleném
počítači (N5).

### 9.2 A2: Historie všeho

**Problém.** Verze a obnovu má jen stránka. Tabule má provozní log (500 dávek nebo 30 dní), Zpět žije v paměti jedné karty a
„Odebrané“ vrátí položku, ne její dřívější obsah nebo místo. Kontakt a poznámka nemají nic; karta Historie u nich slibuje, co
neexistuje.

**Tvar.** Tabulka `BoardRevision` (komprimovaný snímek, autor, čas, nepovinný název) při pauze v úpravách a před velkým mazáním.
Náhled na plátně jen pro čtení, obnova jako jedna běžná dávka, takže jde vzít zpět. Historie polí kontaktu a poznámky. Obrazovky
se berou z historie stránky. **Není cílem** grafické porovnání dvou tabulí.
**Data.** Nová tabulka, začíná prázdná; pravidlo uchování; doplnit do modulů zálohy. **Riziko:** velikost (snímek až 4 MiB) → prořeďování.

### 9.3 A3: Koš a obnova pro každého

**Problém.** Autor nevrátí ani nenajde, co sám zahodil: nabídka „Zpět“ chybí, výpis koše i obnova odpoví 403. Nepublikovaný
koncept obnoví jen správce wiki. Koš je na čtyřech místech.
**Tvar.** Kdo položku zahodil a dál tam smí psát, vidí ji v „Smazal jsem já“ a obnoví ji; každé zahození nabízí „Zpět“. Jeden
pohled Koš pro stránky, tabule, poznámky, kontakty a komentáře nad dnešními výpisy. Stejné pravidlo pro MCP. **Není cílem** měnit
dobu uchování. **Riziko:** podstrom s různými vlastníky (kontrola každé stránky). Mění přijatou odchylku P6 v
`interaction-rules.md` → § 14.

## 10. Psát spolu a vědět o sobě

### 10.1 A4: Sdílený koncept

**Problém.** Nepublikovaná stránka je pro spoluautory 404. Udělené právo zápisu na koncept se přijme, ale nic nedělá. Dva lidé
tak spolu novou stránku před publikací nenapíšou. Přitom tabule je vidět hned všem a poznámka má vlastní sdílení: tři pravidla
pro „právě jsem něco vytvořil“.
**Tvar.** Koncept je *jen můj*, *vybraní lidé* nebo *autoři prostoru*; stav je vždy vidět v hlavičce a mění se na místě. Práva na
koncept platí. „Požádat o kontrolu“ pošle oznámení; správce prostoru koncepty vidí a schvaluje (dnes jen správce wiki).
`PageVisibility` zůstane jediným místem pravidla. **Není cílem** vícestupňové schvalování.
**Data.** Jeden sloupec; stávající koncepty zůstanou „jen můj“. **Riziko:** každý dotaz, který pravidlo opakuje (strom, hledání,
MCP, statistiky); nejdřív je najít a sjednotit.

### 10.2 A5: Sledování a oznámení

**Problém.** O komentáři na mé stránce se nedozvím, pokud mě nikdo nezmíní. Stránka sdílená přímo se mnou nepřijde jako oznámení
a chybí v „Sdíleno se mnou“. Sledovat nejde nic. Nepřečtené v diskusi se počítá jen v paměti.
**Tvar.** Sledovat stránku, tabuli, prostor; samo pro autora, správce obsahu a komentující. Nové druhy: komentář, sdílení,
publikace sledované stránky, žádost o kontrolu. Ztlumit jednu věc; denní souhrn. Staví na `NotificationRequested`, slučování a
předvolbách, které už jsou. **Druhý krok** (§ 14): e-mail nebo web push. **Riziko:** šum → opatrné výchozí hodnoty.

### 10.3 A6: Diskuse 2

Odpověď na komentář (jedna úroveň), „Vyřešeno“, ukotvení k označenému textu (relativní pozice Yjs, záložně citace), uložené
„přečteno“, Zpět po smazání. Bez reakcí a hlubokých vláken. Po A5.

**Později:** návrhy změn od čtenářů (`document-proposals-design.md`, 20–30 dní) a úkoly s osobou a termínem (12–18 dní, nejdřív
ověřit u uživatelů, aby nevzniklo třetí místo vedle YouTracku a Projectoru).

## 11. Srozumitelný produkt

### 11.1 A7: Navigace, domov a nový kolega

- **Jedno místo pro jednu otázku.** Šest z devíti karet Knihovny opakuje postranní panel, „Nedávné“ má čtyři názvy, „Nový“ je v jednom
  pohledu dvakrát až třikrát, „Můj prostor“ není prostor. Návrh: panel = Domů, Hledat, Oznámení, Moje; Knihovna = prostory,
  publikované, lidé. Staré adresy přesměrují.
- **Domů** odpovídá na „co čeká na mě“, „kde jsem byl“, „co se změnilo u toho, co sleduju“.
- **Prostor má úvodní stránku** (libovolná stránka prostoru); dnešní inventární tabulka je pohled pro správu.
- **Požádat o přístup** přímo z „Stránka není dostupná“; odpověď přijde do oznámení. Žádost nesmí potvrdit, že skrytá stránka existuje.
- **Strom v hloubce:** odsazení má strop, cesta je v titulku; přednost má výška pro strom.

Závisí na A3, A5 a na kroku W5 (§ 12.1).

### 11.2 A8: Jeden model akcí nad objekty

**Problém.** Stejná akce na jednom objektu je a na druhém ne:

| Akce | Stránka | Tabule | Poznámka | Kontakt |
|---|---|---|---|---|
| duplikovat | ne | ne | ne | ne |
| přesun do jiného prostoru | ano | ne | – | – |
| historie a obnova | ano | ne (A2) | ne (A2) | ne (A2) |
| obnova z koše autorem | ne (A3) | ne (A3) | neověřeno | ano |
| kopírovat odkaz | ano | ano | ne | neověřeno |
| export | ZIP, PDF | ne | ne | vCard |

Dnes má strom, nabídka „…“ a Ctrl K každý vlastní seznam akcí; nabídka stránky má 27 položek, z toho 13 vkládá bloky.
**Tvar.** Jeden seznam akcí na typ objektu, stejné pořadí a názvy, tři místa použití. Vkládání bloků patří do „/“, ne do nabídky
stránky. Duplikovat stránku, tabuli a poznámku; poznámka → stránka; export tabule. Tajemství se při kopírování zůstávají odkazem.

### 11.3 A9: Psaní

- **Jedna cesta vkládání s hlášením.** Zdroj (Word, Excel, Google, web, TSV, Markdown, prostý text) → normalizace → kontrola po blocích →
  vložení a věta o tom, co se změnilo. Blok, který neprojde, se vloží jako text; nikdy se nezahodí celé vložení. Audit našel osm děr
  v jednom místě (jednotlivé opravy běží hned). Sada skutečných schránek ve `fixtures`, společná s E4 (§ 1.10).
- **Položky seznamů a řádky tabulek jako samostatné jednotky.** Dnes Ctrl+D, přesun i smazání v položce seznamu pracují s celým
  seznamem. Přetažení, duplikace a příkazy v nabídce akcí, řazení podle sloupce, nahrazování v hledání.
- **Úklid starého editoru.** `PoolEditor.vue`, `legacy/`, `createMarkdownKit.ts`, recenze sekcí a panel obnovy Atlas nepoužívá
  (§ 14). Lišta tabulky přejde na sdílenou lištu komponent.

### 11.4 A10: Správa a nastavení

- **Jeden vlastník neuložené práce.** Dnes jsou čtyři stráže odchodu a nejméně čtyři kopie cyklu načíst – upravit – uložit –
  konflikt. Jeden registr, jeden dialog, každý verzovaný formulář na `useSettingsDocument` se sloučením po polích, koncepty přežijí
  nové přihlášení (dialog nad stránkou místo zahození). 4–6 dní.
- **Jedno „Úložiště“.** Síťové úložiště s heslem se zadává na třech místech (profil úložiště, umístění trezoru, cíl zálohy). Jedna
  definice s povolenými účely; vyžaduje převod dat a nové zašifrování hesel. 5–8 dní.
- **Struktura Správy wiki.** Z asi 25 položek sedm oddílů podle úkolu správce: Přehled · Lidé · Prostory · Hesla · Integrace · Data ·
  Provoz. Staré adresy přesměrují, hledání zná staré názvy. Mění rozhodnutí v `access-model.md` § 4 (§ 14). 3–4 dny.

### 11.5 A13: Slovník a jazyk

Slovník pojmů v `docs/`, jeden pojem = jedno slovo (publikovat, tag, verze, stránka, Nedávné), hlídací test proti zakázaným slovům a
proti hotovým českým větám ze serveru v anglickém rozhraní. Udělat **jako první**, než přibydou nové texty.

## 12. Architektura

Pravidlo: každý krok je samostatně vydatelný, chování drží charakterizační testy napsané předem, žádná nová závislost.

### 12.1 A11: Web

`App.vue` má 5 580 řádků a otevřený pohled drží asi dvanáct stavů, které ručně nuluje kolem deseti míst. Většina drobných chyb shellu
z auditu jsou zapomenuté nulování.

| Krok | Obsah | Odhad |
|---|---|---|
| W1 | `enterView()` místo osmi opakovaných vstupů; chyba patří operaci, ne stránce | 2–3 |
| W2 | `useSearchPalette` a `SearchDialog.vue` (≈ 900 řádků, nejmíň svázaná část) | 2–3 |
| W3 | `useSpaceTree` (≈ 600 řádků) | 2–3 |
| W4 | `usePageSession`: stránka, titulek, uložení, publikace, jeden `leave()` pro navigaci, odhlášení i zavření; společný pro stránku a kartu stránky na tabuli. Po N3 | 6–8 |
| W5 | Jedna hodnota `route` místo souběžných stavů, pohledy jako komponenty; každý store má `reset()` | 5–7 |
| W6 | `BoardCanvas.vue` (2 340 řádků): klávesnice, gesta, spojování, schránka, nakonec beze změny tok Vue Flow; `useBoardItemEditing` pro text i blok | 8–11 |

Průběžně: `useGuardedLoad` jako jediný vzor načítání (dnes 62 vlastních počítadel verzí), dotazy na šířku podle kontejneru místo okna,
sloučení dvojích pravidel CSS mezi `shell.css` a `refresh.css`.

### 12.2 A12: Server

| Krok | Obsah | Odhad |
|---|---|---|
| S-a | **Převod požadavků z 3.6** běží při každém čtení, publikaci i exportu (≈ 1 500 řádků, 15 míst, dvě tabulky „do příštího vydání“, limit odvozený z jedné instalace). Převádět jen při obnově staré zálohy a při importu. Migrace odmítne běžet, dokud starý tvar existuje, a vyjmenuje stránky. Rozhodnutí § 14. | 4–6 |
| S-b | **Jedna úloha pro převod tvaru dokumentu** místo kopie pro každou změnu (diagramy, grafy, přehledy). | 2–3 |
| S-c | **Pravidlo „prostor mimo AI“** rozhodovat jen ve sdílené bráně; dnes ho opakuje asi 20 míst a kvůli tomu na MCP závisí Stránky, Tabule i Historie. | 3–4 |
| S-d | **Závislosti mezi moduly:** 50 z 59 tvoří jeden cyklus. Vyjmout sdílená jádra (rozsahy API, hledané dokumenty, viditelnost pro AI) a test, který počet hran nechá jen klesat. | 5–10 |
| S-e | **Společný kód živého dokumentu** pro stránku a položku tabule; tabulky zůstanou oddělené (rozhodnutí 5.4). Po N1. | 6–8 |
| S-f | **Časová zóna jako nastavení instalace** (dnes napevno Praha) a odstranění koncových bodů, které nikdo nevolá. | 2 |

### 12.3 Drobnosti z auditu, které 5.4.2 neřeší

- **Jeden tabulkový engine (dokončení).** 5.4.2 dává datům grafu stejnou tabulku jako stránce, přímo v rozbalených datech. Zbývá sjednotit
  i uložení: data grafu jako skutečná (skrytá) tabulka dokumentu, aby graf s vlastními daty a graf napojený na tabulku byly jedno a totéž.
  Mění schéma, potřebuje převod a zpětné čtení starých grafů.
- **Přesun řádku a sloupce v živém dokumentu (tabulka i data grafu).** Přesun je v Yjs smazání a vložení: když dva lidé ve stejném okamžiku
  (nebo bez spojení) přesunou tentýž řádek, je v dokumentu dvakrát, a hodnota psaná do řádku, který kolega právě přesouvá, se ztratí.
  Současný přesun řádku a přidání nebo smazání sloupce může posunout hodnoty toho řádku. Řešení: stálé ID řádku a sloupce a pořadí jako údaj,
  ne poloha v dokumentu. Patří ke sjednocení uložení výše.
- **Koncept neplatné hodnoty podle grafu, ne podle jeho dat.** Hodnota rozepsaná ve smazaném grafu se dnes nabídne i v novém grafu se
  stejnými daty (nic se nezapíše). Klíčem má být ID bloku.
- **Graf z tabulky je těžké najít.** „Graf z výběru tabulky“ je jen v nabídce stránky „…“; patří i na lištu tabulky.
- **Limity řeknou totéž při psaní i při uložení.** Živá stránka přijme až 4 MiB, uložení odmítne text nad 1 MB; poznámka nad 4 000 znaků
  a blok nad 64 KB na tabuli žijí jen v živém záznamu. Editor má na limit upozornit dřív, než ho uložení odmítne (§ 14, bod 12).
- **„Ukládám…“ při psaní ve dvou** svítí pořád: stav má sledovat vlastní nepotvrzené úpravy, ne úpravy kolegy.
- **Rozepsaný komentář** přežije odchod ze stránky, ale ne obnovení karty.
- **Zobrazené a zkopírované tajemství** se z webu do auditu nezapisuje.
- **Úprava bloku na tabuli** se ostatním ukáže za 4–8 s, kód slibuje 3 s.
- **Najít a nahradit** v editoru chybí (najít je).
- **Přístup po odebrání práva:** záznam o přístupech ukazuje názvy trezoru a tajemství i tomu, komu přístup skončil.
- **Nastavení:** `GlobalSettings.vue` načítá stav záloh dvakrát; `ErrorTexts.TranslateFilled` a tabulka výrazů v `JobTexts` jsou dvě řešení
  jedné věci; přepínač AI po neúspěšném kroku smaže zadaný klíč; několik stránek má vlastní zacházení s kolizí (409) místo společného.
- **Zbylá čeština v anglickém rozhraní:** logy úloh, podrobnosti git a ssh, varování importu Wiki.js, „Test přístupu selhal“.
- **Průvodce trezorem** má na telefonu sedm kroků, poslední se zalomí na druhý řádek.

## 13. Pořadí linie A

```
vlna 0  opravy z auditu vyjdou jako 5.4.2 (mimo tuto roadmapu) ─► A13 slovník
vlna 1  N1 ─► N2 ─► N3 ─► N5?      W1 ─► W2 ─► W3        A3 koš
vlna 2  N4 ─► A2 historie          W4 ─► W5              A5 oznámení ─► A4 sdílený koncept
vlna 3  A8 akce   A7 navigace   A6 diskuse   A9 psaní   A10 nastavení
průběžně A12 server (S-a, S-b, S-c dřív; S-d, S-e, S-f podle místa), W6 tabule
```

Jádro (A1–A5, A13 a W1–W5) je ≈ 86–130 dní, celá linie A ≈ 181–272 dní, k tomu linie B ≈ 74–106 dní. Na jednu verzi je to
hodně i jako „velká“ verze. Doporučení: **vydat vlny jako 5.5, 5.6 a 5.7**, nebo linii B posunout za vlnu 1. Pořadí uvnitř linie A
na tom nezávisí.

## 14. Rozhodnutí vlastníka k linii A

1. **Hlavní téma 5.5:** linie A (doporučeno), nebo dál mobil první?
2. **Místní deník nepotvrzeného textu (N5).** Offline úpravy přes journal V2 vlastník 2026-12-13 odmítl. Tohle je užší: jen záchrana už
   napsaného po pádu karty, bez psaní offline. Doporučuji ano.
3. **Odstranit protokol V2?** Doporučuji ano, zůstane v historii gitu.
4. **Smí autor obnovit, co sám zahodil (A3)?** Doporučuji ano, bez časového limitu, dokud tam smí psát.
5. **Sdílený koncept (A4):** má být nový koncept ve výchozím stavu *jen můj* (jako dnes, doporučeno), nebo *autoři prostoru*?
6. **E-mail nebo web push (A5)?** Podle plánu 5.2 Atlas e-maily neposílá.
7. **Kdo vidí jména čtenářů v „Čtenosti“?** Dnes každý čtenář, zatímco „Historie otevření“ je jen pro správce. Doporučuji počty všem,
   jména a časy správcům stránky.
8. **Klik na obrázek** dnes otevře popisek, i když pravidlo 2 v `decision-editor-component-ui.md` říká, že vybírá (Delete a Ctrl+C pak
   pracují v poli). Doporučuji podle pravidla.
9. **Zálohy starší než 3.6 (S-a):** převádět jen při obnově (doporučeno), nebo je odmítnout?
10. **Starý veřejný editor v balíku (A9):** odstranit?
11. **Struktura Správy wiki (A10)** mění dřívější rozhodnutí. Souhlas?
12. **Velikost stránky:** zvednout limit uložení, nebo zastavit psaní na 1 MB? Doporučuji nechat 1 MB a upozornit od 90 %.
