# Mobilní aplikace Atlas ve Flutteru (analýza rozsahu)

Stav: **analýza, 2026-12-08**. Nic se nestaví a nic se nemění. Je to podklad k rozhodnutí, zda a jak stavět nativní
aplikaci pro iOS a Android. Rozsah práce je v balících a osobotýdnech, ne v penězích.

**Požadavky vlastníka:** nativní aplikace pro iOS a Android bez administrace, opravdu pěkné UX, s Atlasem mluví jen
přes jeho API, živé úpravy stránek (spolupráce v reálném čase jako na webu).

**Doporučení v jedné větě:** postavit nativní Flutter aplikaci (navigace, Knihovna, strom, hledání, upozornění,
čtení stránek nativním rendererem), ale **editor nepsat znovu**. Úpravy poběží ve WebView, které načte skutečný editor
Atlasu z instalace (nový vstup bez shellu, s nativní lištou nad klávesnicí). Server k tomu potřebuje čtyři věci, které
dnes nemá: OAuth pro nativní aplikaci s obnovovacími tokeny, bearer autentizaci pro `/api/v1` i huby SignalR,
doplněné `/api/v1` s endpointem schopností a push notifikace přes relay.

**Do 5.4 se to nevejde.** 5.4 (Woven Wolfberry) má ≈ 15–18 dní práce na diagramech a vedení čar
([atlas-5.4-plan.md](atlas-5.4-plan.md)). Aplikace 1.0 s editací je odhadem 45–55 osobotýdnů pro jednoho vývojáře
(§ 7). Rozumné je otevřít ji jako vlastní linii od 5.5: nejdřív spiky (§ 7.1), pak serverové předpoklady v běžných
vydáních Atlasu.

---

## 1. Rozsah funkcí

Webová aplikace nemá vue-router. Trasy jsou v hashi a parsují je čisté funkce v `src/Atlas.Web/src/shellRoute.ts`
a `src/Atlas.Web/src/settingsRoutes.ts`. `App.vue` rozhoduje, co se otevře.

### 1.1 Co do aplikace patří

| Oblast (web) | Trasa | V aplikaci | Fáze |
|---|---|---|---|
| Knihovna: nedávné, oblíbené, koncepty, novinky, Můj prostor, Sdíleno se mnou | `#/library/<tab>` (`recent`, `favorites`, `drafts`, `updates`, `personal`, `shared`) | Ano, hlavní záložka | 1 |
| Prostory a jejich přehled | `#/library/spaces`, `#/spaces/<id>`, `/about` | Ano | 1 |
| Strom stránek | bez trasy (postranní panel, drawer) | Ano, jako list nebo spodní list (sheet) | 1 |
| Stránka (čtení) | `#/pages/<id>?heading=&block=&comment=` | Ano, nativní renderer (§ 4) | 1 |
| Hledání (paleta Ctrl K) | `?search=1&q=` nad libovolnou trasou | Ano, vlastní záložka | 1 |
| Upozornění | `#/library/notifications` | Ano, inbox + push | 1 (inbox), 2 (push) |
| Lidé a kontakty (čtení) | `#/library/people`, `#/people/<contactId>/<section>` | Ano, karta osoby, volat a psát | 1 |
| Přílohy | v stránce | Otevřít, sdílet, uložit | 1 |
| Živé úpravy stránky | stejná trasa `#/pages/<id>` | Ano, editor ve WebView (§ 3) | 3 |
| Nová stránka, koncept, publikace | `#/spaces/<id>/new-page`, publikace stránky | Ano | 3 |
| Nahrání fotky nebo souboru do stránky | editor | Ano, z fotoaparátu, galerie, souborů | 3 |
| Komentáře a diskuse | dock (`CommentThread`), na telefonu pod obsahem | Číst ve fázi 1, psát ve fázi 3 | 1/3 |
| Oblíbené, připnutí prostoru | `PUT /api/pages/{id}/favorite`, `PUT /api/me/spaces/{id}/pin` | Ano | 1 |
| Tabule | `#/boards/<id>` | Prohlížení ve WebView, později | 4 |
| Projector (nasazení, čekající) | `#/spaces/<id>/deployments`, `/waiting` | Později nebo jen čtení | 4 |
| Dovednosti (karta osoby, sekce `knowledge`) | uvnitř Lidí | Čtení na kartě osoby | 4 |
| Co je nového | `#/whats-new` | Ano, poznámky k verzi serveru | 2 |
| Veřejné sdílení `/s/<token>` | cesta | Ne, to je web pro hosty | — |

### 1.2 Co do aplikace nepatří

- Celé `#/settings/<group>/<section>` (správa wiki), `#/spaces/<id>/settings/<section>` (správa prostoru),
  `#/spaces/<id>/page-templates`.
- Profil: záložky `security`, `api`, `access`, `requests`, `ai`, `audit` ([`shellRoute.ts`](../src/Atlas.Web/src/shellRoute.ts)).
  V aplikaci zůstane jen přehled účtu, vzhled (světlý/tmavý, akcent), jazyk, odhlášení a seznam zařízení. Zbytek je
  odkaz „Otevřít na webu“.
- Přístupy ke stránce (`#/pages/<id>/access`), historie verzí a obnova, koš, import, export, PDF, úlohy, logy, zálohy,
  trezory, AI nastavení. Historie může přijít později jen ke čtení.
- Asistent AI: není požadavek. Pokud ano, stačí stejná REST volání, žádná zvláštní práce.

### 1.3 Fáze

| Fáze | Obsah | Výsledek |
|---|---|---|
| 0 — spiky | editor ve WebView na skutečných telefonech, OAuth přes systémový prohlížeč s reálnými IdP, nativní renderer na třech skutečných stránkách, prototyp push relay | rozhodnutí, ne kód do produkce |
| 1 — čtení (MVP) | přihlášení k libovolné instalaci podle URL, Knihovna, prostory, strom, čtení stránek, hledání, inbox upozornění (živě přes hub), lidé, přílohy, offline cache přečteného, tmavý režim, cs/en | interní beta (TestFlight, Play interní test) |
| 2 — upozornění | push (APNs/FCM přes relay), odkazy z push do stránky, `atlas://` odkazy, sdílení odkazu na stránku, „Co je nového“ | veřejná beta |
| 3 — živé úpravy | editor ve WebView s nativní lištou, nová stránka, fotky a soubory, publikace, psaní komentářů se zmínkami | **1.0 do obchodů** |
| 4 — později | tabule (prohlížení), Projector, dovednosti, tablet se dvěma sloupci, widget „Nedávné“, sdílení do Atlasu (share extension), offline úpravy (durable V2) | 1.x |

Požadavek „živé úpravy“ je v 1.0. Fáze 1 a 2 jsou interní milníky, ne samostatná vydání do obchodů. Aplikace pro jen
čtení může projít recenzí, ale smysl dává až s editací a push.

---

## 2. Připravenost API

### 2.1 Přihlášení: dnes jen cookie v prohlížeči

| Co | Jak to je | Kde |
|---|---|---|
| Relace | Cookie `ScaleAtlas.Session`, HttpOnly, `SameSite=Lax`, Secure mimo Development, 14 dní s posuvnou expirací. Každý požadavek ověří claim `atlas_session` proti `BrowserSessionRevocations`, takže odvolání platí hned. | `src/Atlas.Server/Features/Auth/AuthCookieModule.cs:15-25`, `Features/Auth/Domain/SignInPrincipal.cs:16-24` |
| CSRF | Hlavička `X-CSRF-TOKEN`, cookie `ScaleAtlas.Csrf` (`SameSite=Strict`), token z `GET /api/auth/csrf`. Vynucuje se na každém ne-GET pod `/api`, **kromě `/api/v1`**. | `Platform/Hosting/AtlasServices.cs:181-186`, `AtlasEndpoints.cs:68-73`, `AtlasPipeline.cs:72-79` |
| Způsoby přihlášení | Heslo `POST /api/auth/login`; přehled `GET /api/auth/methods`; OIDC (OpenIddict **klient**, kód + PKCE S256) `GET /api/auth/oidc/{id}/login?returnUrl=`, návrat `/signin-oidc/{id}`; vývojářské přihlášení jen v Development a z loopbacku. | `Features/Auth/Builtin/BuiltinEndpoints.cs:16`, `Features/Auth/OpenIdConnect/OidcEndpoints.cs:22-31`, `OidcModule.cs:27-29` |
| Návrat z OIDC | `OidcReturnUrl.Safe` přijme jen lokální cestu. Přesměrování do aplikace (`atlas://…`) dnes nejde. | `Features/Auth/OpenIdConnect/OidcReturnUrl.cs:9` |
| MFA, passkeys | Nejsou. | — |
| Opětovné ověření | `POST /api/security/reauth`, hlavička `X-Atlas-Reauth`; web používá OIDC popup. | `Features/Security/SecurityEndpoints.cs:69-82`, `src/Atlas.Web/src/reauthPopup.ts` |
| Omezení pokusů | 10 neúspěchů za minutu na účet + IP, 100 na účet; politika `authentication` 120/min na IP. | `Features/Auth/Builtin/BuiltinLoginThrottle.cs:14-15`, `AtlasServices.cs:188+` |

**Bearer tokeny už existují, ale jen pro integrace.** Osobní API tokeny (`sat_…`, schéma `Atlas.PersonalApi`) mají
rozsahy `read`/`write` a kanály `rest`/`mcp`. Strop určuje správce pro každý účet (`none`/`read`/`write`), platnost je
1–365 dní, obnovovací token není. Rozhodující je `ApiChannels.ForPath`
(`Features/PersonalApi/ApiLevels.cs:50-53`): token se ověří **jen na `/api/v1` a `/mcp`**. Na interním `/api/*`
a na hubech nefunguje. Uživatel by ho musel ručně vytvořit a vložit, a to není pěkné UX.

**Co je potřeba přidat (balík S1):**

1. **Atlas jako OAuth 2.0 autorizační server pro nativní klienty** (RFC 8252): kód + PKCE, veřejný klient
   `atlas-mobile`, přesměrování na vlastní schéma (`atlas://oauth/callback`), přihlášení v systémovém prohlížeči
   (`ASWebAuthenticationSession`, Android Custom Tabs). Přihlašovací stránka je ta stávající, tedy heslo i OIDC
   fungují beze změny. Vložený WebView pro přihlášení **nejde**: Google odmítá OAuth ve WebView
   (`disallowed_useragent`) a firemní IdP s podmíněným přístupem chtějí systémový prohlížeč. Atlas už používá
   OpenIddict jako klienta (`Atlas.Server.csproj`), serverová část téže knihovny je přirozená volba. Vedlejší zisk:
   tentýž server odemkne OAuth pro klienty MCP, které dnes dostávají jen vložený token (`Features/Mcp/McpModule.cs`,
   žádné `.well-known/oauth-*`).
2. **Relace zařízení jako plnohodnotná relace.** Krátký přístupový token (≈ 15 min) a rotující obnovovací token
   (≈ 30–90 dní, každé použití vydá nový, opakované použití starého zneplatní celou rodinu). Token nese stejný claim
   `atlas_session` jako cookie, takže odvolání, „Ukončit ostatní relace“ (`POST /api/profile/sessions/end-others`)
   a změna `SecurityStamp` fungují stejně. Zařízení se ukáže v profilu mezi relacemi s názvem a posledním použitím.
3. **Kde bearer platí.** Doporučuji `/api/v1` (verzované, popsané OpenAPI, bez CSRF) a oba huby. Interní `/api/*`
   se mění s každým vydáním a aplikace musí fungovat proti starším instalacím (§ 6.4), proto interní API aplikace
   nepoužívá.
4. **Přepínač pro správce**: „Mobilní aplikace povolena“ a „Smí ukládat obsah offline“. Nezávisle na stropu osobního
   API, protože mobilní přístup není integrace.
5. Opětovné ověření pro citlivé akce aplikace nepotřebuje, protože administraci nemá. Odhlášení zařízení je jen
   odvolání vlastní relace.

### 2.2 Povrch API

- Minimal API, `MapXxx` za každou funkci z `Platform/Hosting/AtlasEndpoints.cs`, většinou přes Wolverine
  `IMessageBus.InvokeAsync`. ≈ 62 souborů `*Endpoints.cs`, ≈ 423 volání `Map*`.
- **`/api/v1`** je paralelní verzovaný povrch (`WithGroupName("v1")`): ≈ 133 operací v ≈ 28 souborech (stránky,
  upozornění, přílohy, komentáře, kontakty, tabule, strom, knihovna, vztahy…). Mnoho funkcí mapuje tentýž handler
  dvakrát, třeba `Features/Notifications/NotificationsModule.cs:30-31`, `Features/Attachments/AttachmentEndpoints.cs:18-19`.
- **OpenAPI 3.1** pro skupinu v1: `/api/v1/openapi.json` (bearer), `/openapi/v1.json` a `/scalar` (cookie),
  `Features/PersonalApi/PersonalApiModule.cs:31+`. Dart klient se dá generovat (`openapi-generator` dart-dio nebo
  `swagger_parser`). Web má typy psané ručně v `src/Atlas.Web/src/api.ts`.
- **Verze a schopnosti:** `GET /api/setup/status` vrací verzi (`Features/Auth/AuthEndpoints.cs:28`),
  `GET /api/auth/methods`, `GET /api/ai/capabilities`. Endpoint, který by řekl, které moduly jsou zapnuté (tabule,
  Projector, YouTrack) a jaká je revize schématu editoru, **chybí**.

**Co v `/api/v1` chybí pro aplikaci (balík S2):** v1 jsem neprošel operaci po operaci, tohle je seznam z porovnání
s tím, co používá web; přesný rozdíl je první krok balíku.

- `GET /api/v1/capabilities`: verze serveru, úroveň mobilního API, zapnuté moduly, `schemaRevision` a pluginy
  editoru, limity příloh, zda je povolený offline obsah a push.
- Ekvivalent `GET /api/pages/{id}?bundle` (stránka, cesta, oprávnění, osobní stav v jednom volání), Knihovna
  `GET /api/me/library/{kind}`, kanál změn `GET /api/me/changes?cursor=`, obsah prostoru `GET /api/spaces/{id}/contents?cursor=`.
- Hledání: v1 má jen `q, spaceId, offset, limit`; web má i `content, changedWithin, sort, fuzzy`
  (`GET /api/search`).
- Pronájem editoru `POST|GET /api/pages/{id}/collaboration` (§ 3) a předání relace do WebView (§ 3.3).
- Předvolby upozornění (`/api/notifications/preferences/{kind}`) nejsou ve v1 zrcadlené.
- Registrace zařízení pro push (§ 2.5).

### 2.3 SignalR

| Hub | Účel | Kde |
|---|---|---|
| `/hubs/live` | Jedno multiplexované spojení: `Subscribe(channel)`, kanály `page:`, `tree:`, `board:`, `obj:`, `user:` (vlastní inbox, `NotificationsChanged`), přítomnost (`JoinView`, `SetViewport`). Max. 64 KB. | `Platform/Live/LiveModule.cs:35`, `LiveHub.cs` |
| `/hubs/markdown` | Yjs spolupráce v editoru (`MarkdownSyncHub`). 8 MB zprávy, timeout klienta 2 min, keep-alive 15 s. | `Features/Collaboration/CollaborationEndpoints.cs:33`, `src/Atlas.Markdown.Sync/MarkdownSyncHub.cs` |

- Oba huby mají `RequireAuthorization()` na výchozím cookie schématu a `LiveHub.OnConnectedAsync` vyžaduje claim
  `atlas_session` (`LiveHub.cs:34-39`). **Bearer ani `access_token` v query nepodporují.**
- Kontrola původu (`AtlasPipeline.cs:44-50`, `Features/Collaboration/Domain/CollaborationOrigin.cs`) odmítne
  `Sec-Fetch-Site: cross-site` a cizí `Origin`. Požadavek bez `Origin` projde. Nativní Dart klient proto projde,
  ale WebView načtené z balíčku aplikace (`file://`, vlastní schéma) dostane 403.
- Dart klient pro SignalR: `signalr_netcore` (WebSockets, SSE, long polling, JSON i MessagePack) nebo `signalr_hub`.
  Atlas používá JSON protokol, pole bajtů v něm jdou jako base64 (`src/Atlas.Markdown/src/collab/provider/SignalRYjsProvider.ts:6-9`).
- Změna (součást S1): pro huby přijmout bearer z `access_token` v query (standardní vzor SignalR pro WebSockets)
  a mapovat ho na stejnou identitu s `atlas_session`. Editor na to je připravený: `SignalRMarkdownAdapterOptions.accessToken`
  (`src/Atlas.Markdown/src/collab/createSignalRMarkdownAdapter.ts:17`) se předává jako `accessTokenFactory`
  (`provider/transport.ts:49`). Atlas ho dnes nevyužívá.

### 2.4 Stránkování, cache, offline

- v1: offset/limit/hasMore, limit 1–100, výchozí 50 (`Features/PersonalApi/Domain/ApiPagination.cs`). Kurzory jinde:
  upozornění `?before=<id>` po 30, `/api/me/changes?cursor=`, `/api/spaces/{id}/contents?cursor=`, historie
  `beforeVersion`.
- **`Cache-Control: no-store` na všem pod `/api`** (`AtlasPipeline.cs:27-31`). To se týká HTTP cache. Aplikace si
  může obsah uložit do vlastní databáze, ale to je bezpečnostní rozhodnutí (data firmy na ztraceném telefonu), proto
  přepínač správce (§ 2.1) a šifrování (§ 5.2).
- **ETag/304** je jen u stavu spolupráce (`Features/Pages/PagesEndpoints.cs:56-80`), historie, lexikonu, fotek
  kontaktů a příloh (ETag = SHA-256). **Čtení stránky ETag nemá.** Pro levné přeověření cache přidat ETag
  (generace + verze) na `GET /api/v1/pages/{id}` a strom (S2).
- Rate limity vracejí 429 s `Retry-After`; aplikace je musí respektovat (`personal-api` 120/min na token,
  `AtlasServices.cs:188-220`). Pro mobilní relaci stačí stejné politiky jako pro web.

### 2.5 Push notifikace: na serveru nic

- Dnes jen inbox v aplikaci: `GET /api/notifications?before=`, `/unread`, `POST /{id}/read`, `/read-all`,
  předvolby; zrcadleno v v1 kromě předvoleb (`src/Atlas.Server/Features/Notifications/NotificationsModule.cs:30-60`).
  Doručení = zápis do DB a živá zpráva na kanál `user:{id}` (`NotificationRequestedHandler.cs`).
- Druhy: `comment.mention`, `page.mention`, `item.shared`/`share_changed`/`unshared`, `job.failed`,
  `page.verification_due`/`_expiring`/`_expired`, `page.reported_outdated` (`NotificationRequested.cs`).
- Žádný e-mail, Web Push, APNs, FCM ani registrace zařízení.

**Hlavní architektonický problém:** APNs klíč i projekt FCM patří vydavateli aplikace, ne instalaci. Instalace hostovaná
zákazníkem nemůže poslat push do oficiální aplikace bez prostředníka. Možnosti:

| Varianta | Pro | Proti |
|---|---|---|
| **A. Push relay vydavatele** (jako Mattermost, Nextcloud, Rocket.Chat): instalace pošle na relay jen „zařízení X má nové upozornění Y“, aplikace si obsah stáhne z instalace sama | jedna oficiální aplikace pro všechny; obsah neopouští instalaci | někdo musí relay provozovat, je to služba mimo samohostovanou instalaci; potřebuje ochranu proti zneužití (registrace instalace, podepsané požadavky) |
| B. Vlastní build aplikace pro instalaci (white-label s vlastními klíči) | žádná sdílená služba | každý zákazník má vlastní účty v obchodech; pro jednoho vývojáře neudržitelné |
| C. Bez push, jen inbox a lokální notifikace při běhu na pozadí | nulová infrastruktura | iOS běh na pozadí nezaručuje; upozornění chodí pozdě nebo vůbec; slabé UX |

Doporučuji **A** s relay jako malou obecnou službou v repozitáři (adresa relay je konfigurace instalace, výchozí je
relay vydavatele, správce ji může vypnout nebo provozovat vlastní s vlastním buildem). Push nese jen ID upozornění
a obecný text („Nová zmínka“); s volbou správce i název stránky. Serverová část: tabulka zařízení
(`POST/DELETE /api/v1/devices`), odesílání z `NotificationRequestedHandler` vedle živé zprávy, předvolby push na druh
upozornění, odvolání relace smaže zařízení. Podle AGENTS.md jde o obecnou funkci, žádné firemní adresy v repozitáři;
výchozí URL relay je konfigurace.

### 2.6 Odkazy do aplikace, přílohy

- **Tvar URL:** hash (`#/pages/<id>`) a server staví odkazy stejně (`McpAddress.PageUrl` = origin + `/#/pages/{id}`).
  Bez `.well-known` souborů (`wwwroot` má jen `early-reads.js`, `favicon.svg`, `licenses`).
- **Universal Links (iOS) a App Links (Android) pro samohostované instalace nejdou.** iOS bere povolené domény
  z entitlementu `associated-domains`, který je pevně v buildu aplikace; Android 12+ ověřuje jen hostitele uvedené
  v manifestu. Doménu každé instalace dopředu znát nelze. Proto:
  - `atlas://<host>/pages/<id>` jako vlastní schéma (z push, z webu přes tlačítko „Otevřít v aplikaci“);
  - sdílení odkazu z prohlížeče do aplikace (share sheet), která rozpozná `https://<známá instalace>/#/pages/<id>`;
  - push otevírá stránku přímo, odkazy nepotřebuje.
- **Upload:** `POST /api/pages/{pageId}/attachments` (i v1), jeden `multipart/form-data` s polem `file`, limity
  25 MB soubor a 10 MB obrázek (`Features/Attachments/AttachmentFiles.cs:12-13`). Nejde po částech ani navázat.
  Fotky z telefonu je nutné před odesláním zmenšit a převést HEIC na JPEG (iOS fotí HEIC, 12–48 Mpx), jinak narazí
  na limit 10 MB.
- **Download:** `GET|HEAD /api/attachments/{id}/download` a `/content`, `enableRangeProcessing`, ETag, CSP `sandbox`
  (`AttachmentEndpoints.cs:91-120`). Podepsané URL nejsou, stačí bearer na `apiDownloadUrl` z v1.
- **Náhledy obrázků chybí** (obrázky se posílají v plné velikosti). Pro mobilní data a rychlé první vykreslení
  přidat `GET /api/v1/attachments/{id}/content?width=` se zmenšením a cache (S6).

### 2.7 Předpoklady prohlížeče, které aplikaci zasáhnou

- CORS není nastavený. Nativní klient CORS nepotřebuje, WebView načtené z originu instalace také ne.
- Na každé odpovědi `X-Frame-Options: DENY`; HTML má CSP s `connect-src 'self'` a `frame-ancestors 'none'`
  (`Platform/Hosting/AtlasHttpHosting.cs:128-130`). Editor ve WebView **musí být načtený z originu instalace**,
  ne z balíčku aplikace. To je zároveň výhoda: editor má vždy verzi serveru (§ 3.4).
- CSRF potřebuje cookie a hlavičku; WebView se session cookie ji splní stejně jako prohlížeč.
- HSTS a přesměrování na HTTPS mimo Development: aplikace musí přijmout jen HTTPS (kromě `localhost` v ladicím buildu).

---

## 3. Živé úpravy: nejtěžší část

### 3.1 Jak spolupráce funguje dnes

| Oblast | Jak to je | Kde |
|---|---|---|
| Pronájem | Zapisovatel `POST /api/pages/{id}/collaboration`, živý čtenář `GET`; vrací `documentId` = `page:{n}:{generation}` | `Features/Collaboration/CollaborationEndpoints.cs:14,28` |
| Protokol V1 (používaný) | `JoinDocument`/`JoinDocumentWithSchema` vrátí snapshot + log aktualizací + `Seq`; `SendUpdate(docId, guid, bytes)` idempotentní, 20/s; `SendAwareness`; `PushSnapshot(Gzip)`; server posílá `ReceiveUpdate`, `ReceiveAwareness`, `RequestSnapshot`, `SnapshotterChanged`, `DocumentAccessChanged`. Bez y-protocols sync step 1/2, mezery v `seq` řeší klient novým připojením. | `src/Atlas.Markdown.Sync/MarkdownSyncHub.cs:16-41,66-72,131,311,480,520` |
| Data | Jeden `Y.XmlFragment` `"default"` (y-tiptap). Jiný kořen, `Y.Map`, `Y.Array` nebo embed strážce odmítne (`OtherRoot`, `UnsupportedContent`). | `src/Atlas.Yjs/ContentRejection.cs`, `docs/markdown/document-materialization.md` |
| Server | Není CRDT autorita, je to uspořádaný trvalý relay. Každou aktualizaci ale dekóduje a zkontroluje vlastním portem Yjs v C# (`src/Atlas.Yjs`, port yjs 13.6.33 a y-tiptap). Po 1024 aktualizacích sám kompaktuje a materializuje JSON (`ProjectionsDerived`), klient tedy nemusí posílat Markdown projekci. | `src/Atlas.Markdown.Sync/DocumentCompactor.cs`, `MarkdownSyncHub.cs:151`, `Abstractions.cs:259` |
| Schéma | `markdown-schema.json`: `schemaRevision 7`, 13 pluginů (attachments, charts, concealed, contacts, diagrams, emoji, heading-anchors, math, openapi, pages, secrets, toc, youtrack), 36 uzlů, 7 značek. Atlas k tomu přidává `atlas-requirements@4` (`Platform/Validation/host-markdown-schema.json`). **Kompatibilita je striktní:** `DocumentSchemaCompatibility.EnsureCompatible` chce přesně stejnou verzi, profil a seznam pluginů, jinak `[SCHEMA_MISMATCH]`. | `src/Atlas.Markdown/schema/markdown-schema.json`, `src/Atlas.Markdown.Sync/DocumentSchema.cs` |
| Validace | `MarkdownDocumentValidator` (obsahové výrazy, značky, atributy, geometrie tabulek, hloubka ≤ 64), kódy v `MarkdownDocumentViolationCodes`. Strážce `AddAtlasMarkdownContentGuard` (`CollaborationModule.cs:52`) kontroluje každou aktualizaci a snapshot, odmítnutí = `[INVALID_CONTENT]`. | `Schema/MarkdownDocumentValidator.cs`, `ServiceCollectionExtensions.cs` |
| Rezervované uzly | `secretReference`, `secretInlineReference`; rozhoduje `IReservedNodeGuard` (Atlas: `SecretReferenceNodeGuard`) pro aktualizaci, snapshot i seed. | `src/Atlas.Markdown.Sync/ContentGuard.cs`, `src/Atlas.Server/Features/Collaboration/SecretReferenceNodeGuard.cs` |
| Undo | y-undo + `CollaborationHistoryBoundary` (nezávislé kroky: šipky, Home/End, klik, pohyb kurzoru). `CollaborationRemoteRemoval` drží psaný text, když spolupracovník smaže blok. | `src/Atlas.Markdown/src/collab/historyBoundary.ts`, `remoteRemoval.ts` |
| Kurzory | Awareness `y-protocols`; server přepíše `user` a obarví z `CollaboratorPalette` (12 barev), čtenáři mají jen přítomnost; ≤ 16 KB, 30/s; heartbeat 15 s, vypršení 30 s. | `collab/caretAwareness.ts`, `provider/presence.ts:25-30`, `AuthorityAbstractions.cs:52-54` |
| Offline | Bez y-indexeddb. Odchozí fronta v paměti (4 MiB), po připojení sloučení a dosynchronizace, server deduplikuje přes `RecentUpdateWindow`. **Atlas má `allowOfflineEditing: false`**: offline je stránka jen ke čtení. Durable V2 s IndexedDB deníkem existuje, Atlas ho nepoužívá. | `SignalRYjsProvider.ts:870-895`, `src/Atlas.Web/src/collaboration.ts:165,205`, `collab/recovery/durableJournal.ts:82` |
| Velikost editoru | `src/Atlas.Markdown/src` ≈ 46 tis. řádků TS/Vue bez testů, 215 testových souborů; eager bundle 265 KB gzip; KaTeX, Mermaid, ECharts, Scalar a Monaco se načítají líně. | `tests/package/bundle-budget.test.mjs:20-47` |
| Dotyk | `(pointer: coarse)` 44 px cíle, `pointerType === 'touch'` v několika UI (`ui/BlockInserter.vue:58`), poznámka k Android IME (`core/kit.ts:281`). **Chybí `visualViewport`, Virtual Keyboard API a vlastní úchyty výběru.** Měření výkonu na fyzickém telefonu neproběhlo (`docs/markdown/editor-revision-snapshots.md:67`). | — |

### 3.2 Varianty

#### (a) Stávající webový editor ve WebView s nativním mostem

Aplikace otevře `https://<instalace>/…` ve WebView (`webview_flutter` nebo `flutter_inappwebview`), načte jen editor
a spolupráci bez shellu a mluví s ním přes JavaScript kanál.

- **Pro:** jeden editor. Schéma, strážce, rezervované uzly, undo, kurzory, tabulky, 13+1 pluginů, Mermaid, grafy
  i matematika fungují hned a stejně jako na webu. Editor přichází ze serveru, takže **má vždy přesně verzi
  instalace** a striktní kontrola schématu nikdy neselže. Každá oprava editoru pro mobilní web pomůže i aplikaci.
  AGENTS.md chce měnit editor ve stejném commitu jako jeho použití; tato varianta to zachovává.
- **Proti:** psaní ve WebView na telefonu je slabé místo ProseMirroru: Android IME (Gboard, Samsung, kompozice
  diakritiky, swipe, diktování), iOS výběr a lupa, posun při otevřené klávesnici. Spuštění WebView stojí
  200–500 ms (řeší předehřátí). Přechod z nativního čtení do WebView editoru nesmí být vidět (stejné písmo, metriky,
  pozice posunu).
- **Riziko:** střední. Celé se dá ověřit spikem za týden na dvou fyzických telefonech (§ 7.1).

#### (b) Nativní Flutter editor nad Dart Yjs

- **Yjs v Dartu:** `yjs_dart` je čistý port, ale cílí na yjs v14 předverzi, kdežto server je port yjs 13.6.33.
  Kompatibilita kódování se musí dokázat. `y_crdt` a `ydart` jsou ve verzi 0.0.1. Vlastní vazba na `yrs` přes C FFI
  (`yffi`) a `dart:ffi` je proveditelná, ale udržovat by ji musel Atlas.
- **Vazba na model editoru:** obdoba y-tiptap/y-prosemirror v Dartu, která zapisuje **bajtově stejně** jako y-tiptap:
  atributy, výchozí hodnoty, klíče značek `name--hash`. Jinak strážce odmítne aktualizace nebo je weboví
  spolupracovníci uvidí jinak. Server sám je proto port y-tiptap (`src/Atlas.Yjs/README.md`).
- **Editor:** Flutter nemá editor bohatého textu s ProseMirror schématem. `super_editor`, `appflowy_editor`,
  `fleather` ani `flutter_quill` neumí sloučené buňky tabulek, vnořené seznamy s úkoly, časové seznamy ani vlastní
  blokové uzly. Musel by vzniknout nový editor a pro každý z 14 pluginů nativní UI.
- **Verze:** schéma je striktní na shodu. Aplikace by musela nést schéma a editor pro každou podporovanou verzi
  serveru a každá změna editoru v Atlasu by znamenala změnu v Dartu a vydání v obchodech **dřív**, než instalace
  přejdou na novou verzi. To se se samohostovanými instalacemi, které si verzi volí samy, nedá řídit.
- **Rozsah:** řádově 6–12 osobo-měsíců, potom trvale dvojnásobná práce na editoru. **Nedoporučuji.**

#### (c) Hybrid

Nativní aplikace a nativní čtení (§ 4), editace přes WebView z varianty (a). Nativně jen věci, kde je text jednoduchý:
psaní komentáře (Markdown v inline variantě se zmínkami), přejmenování stránky (inline Markdown titulku),
případně zaškrtnutí úkolu přes REST (v1 má úpravu sekce).

### 3.3 Doporučení: (c) hybrid s editorem ve WebView

Stojí na tom, že editor je součást serveru a schéma je striktní. Jen tak aplikace funguje proti libovolné verzi
instalace bez znovuvydání. Co je potřeba:

1. **Vstup „editor“ v Atlas.Web** (Vite multi-entry, třeba `/embed/editor.html#/pages/<id>`): jen editor,
   spolupráce, stav uložení, výběrové lišty a panely komponent, bez shellu, postranního panelu a docku. Stejné
   tokeny vzhledu, akcent, tmavý režim a velikost písma podle parametrů z aplikace.
2. **Relace ve WebView.** Dvě cesty:
   - *Předání relace* (doporučuji): aplikace s bearer tokenem zavolá `POST /api/v1/device/web-session`, dostane
     jednorázový kód s platností 60 s, WebView otevře `/auth/handoff?code=…&returnUrl=/embed/editor…` a server nastaví
     `ScaleAtlas.Session` svázanou se stejnou relací zařízení. Odvolání zařízení zruší obě. CSRF, interní `/api/*`
     (lexikon, kontakty, odkazy na stránky, nahrání přílohy, YouTrack) i hub fungují jako v prohlížeči.
   - *Bearer ve WebView:* editor už umí `accessToken`, ale vše ostatní, co editor volá na interním `/api/*`, by muselo
     přijímat bearer. Větší zásah.
3. **Most (JS kanál):**
   - aplikace → editor: příkazy (tučně, seznam, nadpis, undo/redo), vložení přílohy po nahrání, výška klávesnice,
     motiv a velikost písma, „ulož a zavři“;
   - editor → aplikace: stav výběru (aktivní značky, typ uzlu) pro nativní lištu, stav spojení a uložení, otevřít
     odkaz nebo stránku nativně, požadavek na výběr souboru nebo fotky, chyby.
4. **Klávesnice a výběr.** Nativní lišta nad klávesnicí (Flutter zná `viewInsets`); editor potřebuje obsluhu
   `visualViewport`, aby kurzor nezajel pod klávesnici. To dnes chybí a pomůže to i mobilnímu webu. Výběr a lupa jsou
   systémové, to je nativní pocit zadarmo.
5. **Předehřátí:** WebView se vytvoří na pozadí při otevření stránky, editor se načte z HTTP cache (hashované assety),
   přepnutí „Upravit“ jen vymění vrstvy se stejnou pozicí posunu (kotva `?block=`).
6. **Undo, kurzory, strážce, rezervované uzly:** beze změny, je to tentýž kód.
7. **Offline:** jako web, bez připojení jen čtení (`allowOfflineEditing: false`). Offline úpravy až později přes
   durable V2 s IndexedDB deníkem (`collab/recovery/durableJournal.ts`), který ve WKWebView a Android WebView
   přetrvá. Ve fázi 4, protože vyžaduje serverovou autoritu V2 (`MarkdownSyncHub.Authority.cs`), kterou Atlas nemá
   zapnutou.
8. **Apple pravidlo 4.2** (minimální funkčnost) zamítá aplikace, které jsou jen obalem webu. Nativní shell, čtení,
   push a hledání to splní; editor ve WebView uvnitř nativní aplikace je běžný vzor.

---

## 4. Nativní vykreslení obsahu ke čtení

Zdroj: `GET /api/pages/{id}` vrací `PageDto` s `ContentJson` (obálka `atlas-rich`, ProseMirror JSON) a `Markdown`
(`Features/Pages/Contracts/PageDto.cs:7`); `GET /api/v1/pages/{id}?format=markdown` vrací Markdown se zástupnými
`⟦c:N⟧` a seznamem komponent (`Platform/Content/RichMarkdownProjection.cs`). **Server HTML nevykresluje**; statický
renderer editoru (`src/Atlas.Markdown/src/engine/staticRenderer.ts`) potřebuje DOM. Nativní renderer proto čte
`ContentJson`, ne Markdown (Markdown ztrácí sloučené buňky, popisky diagramů a atributy).

| Obsah | Nativně | Poznámka |
|---|---|---|
| Odstavec, nadpisy, seznamy, citace, čára, zalomení, značky (tučně, kurzíva, přeškrtnutí, zvýraznění, podtržení, kód), odkazy | Ano | `RichText`/`SelectableText.rich`, kotvy nadpisů pro `?heading=` |
| Blok kódu | Ano | zvýraznění (`re_highlight`/`flutter_highlight`), vodorovný posun |
| Tabulka včetně sloučených buněk (`a-table`) | Ano, vlastní layout | vodorovný posun, první sloupec přilepený; střední práce |
| Úkoly, časový seznam, callout, obsah (`toc`), emoji | Ano | zaškrtnutí úkolu je úprava, ve fázi 1 jen zobrazit |
| Obrázek, příloha | Ano | rezervovaný rozměr (Fast first), náhledy podle šířky (S6), sdílení |
| Kontakt (karta, inline), odkaz na stránku, YouTrack issue | Ano | data v atributech uzlu + resolve endpointy |
| Matematika | Ano s rizikem | `flutter_math_fork` pokrývá podmnožinu KaTeX; co neumí, jde do WebView ostrůvku |
| Diagram (Mermaid) | **WebView** | Mermaid je JS; SVG z Mermaid používá `foreignObject` pro popisky, které `flutter_svg` neumí. Ostrůvek vykreslí runtime ze serveru a výsledek se uloží do cache |
| Graf (ECharts) | **WebView** | nativní přepis konfigurací ECharts nedává smysl |
| OpenAPI (Scalar) | **WebView** po klepnutí | v textu nativní souhrn (název, verze), detail na celou obrazovku |
| Skrytý obsah, tajemství | Zástupný prvek | odhalení přes trezor až později, s opětovným ověřením |
| Požadavky Projectoru (`requirement`, `overview`, `requirementSummary`) | Později | do té doby textová projekce |
| Neznámý budoucí uzel | Textová projekce + „Otevřít ve webovém zobrazení“ | renderer musí stárnout bezpečně, verze serveru jsou různé |

**WebView ostrůvky** jsou sdílená komponenta: jeden předehřátý WebView z originu instalace (stejné předání relace),
vykreslí blok a vrátí výšku; výsledek se uloží do cache pro offline.

**Alternativa ke zvážení po spiku:** celé čtení ve WebView přes statický renderer. Levnější a vždy shodné s webem,
ale horší první vykreslení, škálování písma (Dynamic Type), nativní výběr textu, přístupnost a offline. Pro „fakt
pěkné UX“ doporučuji nativní renderer s ostrůvky; rozhodnout po spiku S-R (§ 7.1) na třech skutečných stránkách.

Pravidlo AGENTS.md „každý text každého objektu je Markdown“ platí i v aplikaci: titulky stránek, tabulí, jména
kontaktů a popisky se vykreslují inline Markdownem (tučně, kurzíva, kód, odkaz, zmínka); pro hledání, řazení
a notifikace se použije textová projekce.

---

## 5. Laťka UX

### 5.1 Navigace a gesta

- Spodní lišta: **Knihovna · Hledat · Upozornění · Já**. Prostory a strom z Knihovny, strom stránky jako spodní list
  (sheet) s plynulým přechodem.
- `go_router` se stavem záložek (každá záložka drží vlastní zásobník). iOS swipe zpět od okraje, Android prediktivní
  gesto zpět.
- Stáhnout pro obnovení, swipe na upozornění (přečteno), dlouhé podržení = nabídka „Co s tím jde dělat“
  (`docs/interaction-rules.md`, jedna nabídka akcí), haptická odezva u potvrzení.
- Toasty 4 s (chyby 8 s) se „Zpět“; mazání = koš a zpět, potvrzení jen u nevratných akcí (`docs/ux-concepts.md`).
- Tablet a iPad: dvousloupcové rozvržení podle místa (`LayoutBuilder` je obdoba container queries `workspace-content`),
  ve fázi 4.

### 5.2 Offline a rychlost („Fast first“)

- Lokální databáze (`drift` nad SQLite, šifrovaná přes SQLCipher, klíč v Keychain/Keystore): přečtené a oblíbené
  stránky, strom prostorů, Knihovna, upozornění, obrázky.
- Stale-while-revalidate: stránka se vykreslí z cache okamžitě, na pozadí se přeověří (ETag, S2) a změna se plynule
  doplní. Shell a text stránky jsou první, spojení, čtenáři, historie až potom (AGENTS.md).
- Skeleton jen po `--atlas-motion-defer` (150 ms); rychlá odpověď nikdy neblikne kostrou.
- Dlouhé seznamy a strom virtualizované (`ListView.builder`, `SliverList`).
- Synchronizace změn podle kanálu `/api/me/changes?cursor=` a živých zpráv `tree:`/`page:` z `/hubs/live`.
- Odvolání relace nebo odhlášení smaže lokální data; správce může offline obsah zakázat (§ 2.1).

### 5.3 Pohyb (motion contract ve Flutteru)

Tokeny z `src/Atlas.Web/src/motion.css` se vygenerují do Dartu (`AtlasMotion`):

| Token | Hodnota | Flutter |
|---|---|---|
| fast / base / slow | 120 / 200 / 280 ms | `Duration` |
| menu / surface / pop | 140 / 160 / 320 ms | `Duration` |
| defer / quiet-after | 150 / 2500 ms | zpoždění kostry, „ticho po úpravě“ |
| `--atlas-ease-out` | `cubic-bezier(.22,1,.36,1)` | `Cubic(.22, 1, .36, 1)` |
| `--atlas-ease-inout` | `cubic-bezier(.65,0,.35,1)` | `Cubic(.65, 0, .35, 1)` |
| `--atlas-ease-travel` | `cubic-bezier(.3,.2,.1,1)` | `Cubic(.3, .2, .1, 1)` |
| `--atlas-press` | .98 | `AnimatedScale` při stisku |

- Obsah, který přichází, vystoupá a zprůhlední se (seznamy s odstupem 40 ms, prvních osm), dialog roste z .98 za
  200 ms a mizí za 160 ms, panely vyjíždějí od okraje, záložky posouvají indikátor a obsah jen prolínají.
- Obrácená animace pokračuje odkud je (`AnimationController.reverse` z aktuální hodnoty).
- Omezený pohyb: `MediaQuery.disableAnimations` nebo volba uživatele → base/slow/pop 160 ms, lineární prolnutí,
  nikdy skok (jako `motion.css`).
- Hover pravidla na telefonu odpadají; platí stisk a viditelný fokus (2 px akcent) pro klávesnici na tabletu.

### 5.4 Vzhled, přístupnost, jazyky

- **Tokeny** jsou jen CSS proměnné, bez JSON (`src/Atlas.Web/src/styles/palettes.css`, `shell.css:35-56`,
  `styles/theme.css`): 8 akcentů se světlou paletou v hex, tmavý režim je jedna grafitová škála v OKLCH obarvená
  `--atlas-hue`. Flutter OKLCH nemá: generátor (Node skript v `tooling/`) přečte CSS a zapíše Dart `ThemeExtension`
  s přepočtem do sRGB. Test v CI hlídá, že generovaný soubor odpovídá CSS.
- Poloměry 6/10/14 px, ovládací prvky 36/32 px, dotykové cíle 44 px (`--touch-target`), ikony 18/16 px. Škála mezer
  a písma jako tokeny neexistuje; aplikace si ji odvodí z webu a zapíše jako tokeny Dartu.
- Písmo **DM Sans** (OFL, přibalené), ikony **Lucide** (balíček `lucide_icons` pro Flutter; web generuje SVG z vlastní
  sady `src/Atlas.Web/src/iconPack.ts`).
- Tmavý režim podle systému i volby v aplikaci; akcent podle uživatele (stejné nastavení jako web, pokud ho v1 vrátí).
- **Přístupnost:** Semantics pro VoiceOver/TalkBack, Dynamic Type až 200 % bez ořezu (dlouhé názvy se zalomí nebo
  zkrátí s celým textem v popisku), kontrast WCAG AA v obou režimech, cíle 44 × 44.
- **i18n:** web nemá vue-i18n; texty jsou TypeScript moduly `src/Atlas.Web/src/i18n/<oblast>.ts` a `<oblast>.en.ts`
  (≈ 80 oblastí, ≈ 9 000 klíčů na jazyk), hodnoty jsou řetězce **nebo funkce**, plurály přes vlastní
  `plural(n, { one, few, other })` nad `Intl` (`i18n/index.ts:98`). Přímo do Flutteru nejdou. Doporučuji vlastní
  soubory ARB jen pro mobilní obrazovky (stovky klíčů, ne tisíce) a malý extraktor, který převezme jednoduché řetězce
  z TS a nahlásí, co je potřeba přepsat ručně do ICU. Jazyk podle cookie `atlas-language` na serveru se v aplikaci
  nahradí jazykem zařízení s volbou v aplikaci; server dostane `Accept-Language`.

---

## 6. Inženýrství a proces

### 6.1 Kde aplikace bydlí

**Doporučuji tento monorepozitář**, adresář `mobile/` (Flutter projekt), protože:

- API v1, předání relace, vstup editoru a most se mění spolu s aplikací; AGENTS.md už vyžaduje měnit editor ve
  stejném commitu jako jeho použití;
- Dart klient se generuje z `/api/v1/openapi.json` v CI a test kontraktu odhalí rozbití v pull requestu;
- generátory tokenů a textů čtou `src/Atlas.Web` přímo.

Cena: CI s filtry cest (Flutter joby jen při změně `mobile/`, `/api/v1` nebo vstupu editoru), macOS runner pro iOS
a vlastní verzování aplikace mimo `version.json` (`release.yml` dnes kontroluje tři verze serveru a webu; aplikace
bude mít čtvrtou, nezávislou, se značkou `mobile-v1.2.0`). Samostatný repozitář by ušetřil CI, ale kontrakt by se
hlídal hůř.

### 6.2 Build a podepisování

- GitHub Actions: Android na `ubuntu-latest`, iOS na `macos-latest`. `fastlane` (`match` pro certifikáty iOS v
  šifrovaném úložišti, upload do TestFlight a Play interního testu) nebo Codemagic.
- Tajemství (klíč App Store Connect API, Play service account, keystore) jen v GitHub Secrets, nikdy v repozitáři.
- Android: App Bundle, Play App Signing, každoroční zvýšení `targetSdk` (požadavek Google Play). iOS: každoroční
  nové Xcode a SDK.
- Arm64 i x86_64 se řeší samo (Flutter); pravidla AGENTS.md pro Linux AMD64 obrazy se aplikace netýkají.

### 6.3 Obchody a recenze

- Apple Developer Program (organizace s D-U-N-S) a Google Play Console (účet organizace s ověřením). Kdo bude
  vydavatel, je otevřená otázka (§ 8): repozitář je MIT od Scalesoft s.r.o., ale podle AGENTS.md do něj nepatří nic
  firemního, takže identita vydavatele, bundle ID a výchozí adresa push relay jsou konfigurace buildu.
- **Recenze potřebuje funkční účet a server.** Aplikace se připojuje k instalaci podle URL, recenzent musí dostat
  demo instalaci s ukázkovými daty (`example.test` jen v testech; demo běží mimo repozitář).
- Apple 4.2 (minimální funkčnost), 5.1.1 (smazání účtu: u firemních účtů stačí odkaz, že účet spravuje organizace),
  App Privacy štítky a Play Data safety (co aplikace sbírá: nic mimo instalaci, pádová hlášení podle § 6.5),
  exportní šifrování (jen HTTPS, výjimka).
- Aplikace pro připojení k serveru zadanému uživatelem jsou v obchodech běžné (Mattermost, Nextcloud).

### 6.4 Verze vůči serveru

Instalace si verzi volí samy (AGENTS.md, Vydání); aplikace z obchodu bude vždy novější než část instalací.

- Aplikace vyžaduje **minimální verzi serveru** s balíky S1 a S2 (třeba 5.6). Starší instalaci řekne srozumitelně
  „Tato instalace Atlasu je příliš stará pro aplikaci (5.3.7, potřeba 5.6)“ a nabídne otevření webu.
- Funkce se zapínají podle `GET /api/v1/capabilities`, ne podle čísla verze.
- `/api/v1` je kontrakt: změny jen aditivní, odstranění až po deklarované době podpory (třeba dvě minor verze).
  Test v CI porovná nový OpenAPI dokument s posledním vydaným a selže na nekompatibilní změně (`oasdiff`).
- Editor a WebView ostrůvky jsou ze serveru, mají tedy vždy jeho verzi. Nativní renderer zachází s neznámým uzlem
  bezpečně (§ 4).
- Aplikace může zobrazit „Co je nového“ instalace z poznámek k verzi (`src/Atlas.Web/release-notes/`).

### 6.5 Testy, telemetrie, pády

- **Unit a widget testy** pro renderer (zlaté snímky pro každý typ uzlu ve světlém i tmavém režimu a při 200 % písmu),
  generátory tokenů a textů, sync cache.
- **Kontrakt:** generovaný Dart klient proti OpenAPI v CI; serverové testy nových endpointů podle AGENTS.md
  (handler test pravidel, HTTP test jen pro to, co přidává HTTP), relace zařízení a rotace obnovovacích tokenů
  v `tests/Atlas.Server.Tests`.
- **Integrační testy** (`integration_test`, Patrol pro systémové dialogy) proti Atlasu v Podmanu; existuje
  `tests/browser/e2e-podman.ps1`, stejný pod může sloužit aplikaci v emulátoru. Vývojový nástroj, ne brána CI.
- **Editor ve WebView:** Playwright už testuje editor; přidat mobilní viewport s dotykem na vstup `/embed/editor`
  a ruční testovací scénář pro IME na fyzických zařízeních (automat to spolehlivě nepokryje).
- **Pády a telemetrie:** samohostovaná filozofie říká posílat je **do vlastní instalace** (nový endpoint, zobrazení
  v `Features/AppLogs`), bez obsahu stránek. Volitelně Sentry DSN jako konfigurace instalace. Firebase Crashlytics
  jen pokud bude FCM tak jako tak (Android push), a jen s výslovným souhlasem.

---

## 7. Rozpad práce

Odhady jsou v osobotýdnech (OT) pro jednoho zkušeného vývojáře na plný úvazek, který Flutter zná; bez znalosti
Flutteru přidat 3–4 OT na zaučení. Velikosti: S ≤ 1 OT, M 1–2,5 OT, L 2,5–5 OT, XL > 5 OT. Jsou to odhady
z rozsahu, ne měření; rezerva 20–30 % na recenze obchodů, roztříštěnost zařízení a změny API platforem.

### 7.1 Spiky (nejdřív, ≈ 2–3 OT)

| Spike | Otázka | Hotovo, když |
|---|---|---|
| S-E editor ve WebView | Dá se pohodlně psát? Gboard a Samsung klávesnice s českou diakritikou, swipe, diktování, iOS výběr a lupa, posun s klávesnicí, tabulka, vložení obrázku | prototyp vstupu editoru (bez shellu) ve Flutter WebView na fyzickém iPhonu a Androidu; seznam chyb s odhadem oprav; **rozhoduje o celé strategii** |
| S-A OAuth | Projde kód + PKCE v systémovém prohlížeči s OIDC přes Keycloak a Entra (podmíněný přístup) a návrat na `atlas://`? | proof of concept s OpenIddict serverem na vývojové instanci |
| S-R renderer | Kolik stojí nativní renderer a jak rychle vykreslí tři skutečné stránky (dlouhá, tabulky, diagramy)? | čísla prvního vykreslení proti WebView statickému rendereru |
| S-P push relay | Jak málo musí relay vědět a jak ho chránit? | relay, který doručí na oba systémy obecnou zprávu s ID |

### 7.2 Server (Atlas)

| Balík | Obsah | Velikost |
|---|---|---|
| S1 Relace zařízení a OAuth | OpenIddict server (kód + PKCE, rotující obnovovací tokeny), relace zařízení s `atlas_session`, bearer na `/api/v1` a hubech (`access_token` v query), seznam zařízení v profilu, přepínač správce | L (3–4 OT) |
| S2 Doplnit `/api/v1` | `capabilities`, bundle stránky, Knihovna, kanál změn, obsah prostoru, parametry hledání, pronájem spolupráce, předvolby upozornění, ETag na stránku a strom, kontrola kompatibility OpenAPI v CI | M–L (2–3 OT) |
| S3 Předání relace do WebView | jednorázový kód → cookie svázaná s relací zařízení | S (0,5 OT) |
| S4 Vstup editoru | `/embed/editor` bez shellu, most, `visualViewport` a klávesnice, parametry motivu; podle S-E | L (3–4 OT) |
| S5 Push | registr zařízení, odesílání z `NotificationRequestedHandler`, předvolby push, relay služba | L (3–4 OT) + provoz relay |
| S6 Náhledy obrázků | zmenšení podle šířky s cache | S–M (1 OT) |
| S7 Pádová hlášení | příjem a zobrazení v AppLogs | S (0,5–1 OT) |

Celkem server ≈ 13–17 OT. S1 a S2 jsou samostatně užitečné (OAuth pro MCP, lepší v1 pro integrace) a mohou jít
v běžných vydáních Atlasu dřív, než aplikace vznikne.

### 7.3 Aplikace

| Balík | Obsah | Velikost | Závisí na |
|---|---|---|---|
| M1 Základ | projekt, architektura stavu (Riverpod), generovaný klient, výběr instalace podle URL, přihlášení, bezpečné úložiště, chyby a retry, pádová hlášení | L (3–4 OT) | S1, S2 |
| M2 Design systém | generátor tokenů, téma světlé/tmavé/akcenty, písmo, ikony, řádky seznamu, karty, listy, toasty se Zpět, kostra s odkladem, motion | L (3 OT) | — |
| M3 Texty | ARB cs/en, extraktor z TS | M (1–1,5 OT) | — |
| M4 Knihovna, prostory, strom, hledání, lidé | obrazovky ke čtení | L (4–5 OT) | M1, M2 |
| M5 Nativní renderer | všechny uzly z § 4, kotvy, WebView ostrůvky | L–XL (4–6 OT) | S-R |
| M6 Upozornění | inbox, živě přes `/hubs/live`, přečteno | M (1,5 OT) | M1 |
| M7 Offline cache | šifrovaná DB, stale-while-revalidate, kanál změn, mazání při odhlášení | M–L (2–3 OT) | M4, M5, S2 |
| M8 Editace | WebView host, nativní lišta, fotky a soubory (HEIC → JPEG, zmenšení), nová stránka, publikace, stav uložení | L (3–4 OT) | S3, S4 |
| M9 Komentáře | čtení, psaní inline Markdownem se zmínkami | M (2 OT) | M5 |
| M10 Push a odkazy | registrace, oprávnění, otevření z push, `atlas://`, sdílení odkazu | M (2 OT) | S5 |
| M11 Doladění | přístupnost, Dynamic Type, omezený pohyb, výkon na slabém Androidu | M–L (2–3 OT) | vše |
| M12 Vydávání | CI, podepisování, obchody, demo instalace, recenze | M (2–3 OT) | M1 |

Celkem aplikace ≈ 30–38 OT.

**Součet pro 1.0 (fáze 0–3):** spiky 2–3 + server 13–17 + aplikace 30–38 ≈ **45–58 OT**, pro jednoho vývojáře
zhruba rok. Samotné čtení (fáze 0–1 bez push a editace) ≈ 30–35 OT.

### 7.4 Kritická cesta

```
S-E, S-A (spiky) ─► S1 relace a OAuth ─► S2 v1 ─► M1 základ ─► M4 + M5 čtení ─► M7 offline
                                   │                                         │
                                   └► S3 + S4 vstup editoru ──────────────► M8 editace ─► M11 ─► M12 1.0
S-P ─► S5 push ─────────────────────────────────────────────────────────► M10 push ┘
M2 design systém a M3 texty běží souběžně od začátku
```

Nejdelší je S1 → S2 → M1 → M4/M5 → M8 → vydání. Push má vlastní větev; pokud se o relay nerozhodne včas, 1.0 vyjde
bez push (varianta C) a push přijde v 1.1.

### 7.5 Největší rizika

| Riziko | Dopad | Jak snížit |
|---|---|---|
| Psaní ve WebView na Androidu (IME, kompozice, diakritika) | editor nepoužitelný, celá strategie padá | spike S-E jako první úkol; opravy patří do editoru a pomůžou i mobilnímu webu |
| Firemní IdP a podmíněný přístup (Entra, správa zařízení) | přihlášení nejde u části zákazníků | spike S-A s Keycloakem a Entrou, systémový prohlížeč místo WebView |
| Push relay: kdo ho provozuje, soukromí, zneužití | bez push je aplikace poloviční | rozhodnutí vlastníka (§ 8), obsah v push jen ID |
| Instalace na staré verzi | aplikace u nich nefunguje | minimální verze + srozumitelná hláška, `capabilities` |
| Dva renderery (web a aplikace) se rozejdou | nové uzly se v aplikaci nezobrazí | bezpečný fallback na textovou projekci, zlaté testy podle manifestu schématu |
| Recenze obchodů | zdržení, zamítnutí | demo instalace, nativní hodnota nad rámec webu, TestFlight brzy |
| Data firmy na ztraceném telefonu | bezpečnostní incident | šifrovaná DB, odvolání zařízení smaže data, přepínač správce |
| Jeden vývojář a trvalá údržba | Flutter, Xcode a Android SDK každý rok, pravidla obchodů | monorepozitář, generované věci (klient, tokeny), malý povrch nativního UI |

---

## 8. Otevřené otázky pro vlastníka

1. **Pustit se do toho a kdy?** Do 5.4 se aplikace nevejde. Souhlasíte se spiky S-E a S-A jako prvním krokem v 5.5
   a s rozhodnutím o pokračování podle jejich výsledku?
2. **Editor ve WebView:** přijímáte hybrid (nativní aplikace, editor Atlasu ve WebView), nebo trváte na plně
   nativním editoru (§ 3.2 b, řádově 6–12 osobo-měsíců navíc a trvale dvojí editor)?
3. **Vydavatel:** kdo aplikaci vydá v App Store a Google Play, pod jakým názvem a ID balíku?
4. **Push:** provozovat centrální push relay (kdo, kde), nebo 1.0 bez push?
5. **Minimální verze serveru:** je v pořádku, že aplikace bude vyžadovat novou verzi Atlasu (s OAuth a doplněným
   `/api/v1`)?
6. **Offline data:** smí aplikace ve výchozím stavu ukládat obsah na telefon, nebo jen když to správce povolí?
7. **Monorepozitář:** souhlasíte s adresářem `mobile/` v tomto repozitáři a vlastní verzí aplikace?
8. **Rozsah 1.0:** tablet a iPad, tabule a Projector až v 1.x?
9. **Pádová hlášení:** jen do vlastní instalace, nebo i služba třetí strany (Sentry, Crashlytics)?
10. **OAuth server:** má Atlas rovnou nabídnout OAuth i klientům MCP (stejná práce, odstraní vkládání tokenů)?
