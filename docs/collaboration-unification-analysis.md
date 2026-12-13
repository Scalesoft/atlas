# Jedna synchronizace pro stránky, tabule a vložené objekty (analýza)

Stav: **analýza, 2026-12-09, po nezávislé kontrole proti kódu; rozhodnuto: F0–F4 do 5.4** (§ 4.1). Je to podklad
k rozhodnutí, jak má Atlas spolehlivě synchronizovat souběžné úpravy stránek, tabulí a objektů v nich (diagram
Mermaid, graf, kontakt, poznámka) tak, aby nevznikaly další souběžné mechanismy a znovu se použilo, co funguje.

Kód je popsán podle větve 5.4 (`claude/atlas-5-4-306e26`, commit `aad4fbe1e`). Cesty serveru jsou pod
`src/Atlas.Server/`, webu pod `src/Atlas.Web/src/`, editoru pod `src/Atlas.Markdown/`.

**Doporučení v jedné větě:** Atlas má mít **dva** synchronizační mechanismy: **Yjs pro text** (všechno, co se píše
editorem: tělo stránky, obsah bloku na tabuli, později text poznámky na tabuli) a **serverem řazené změny záznamů**
pro strukturu (rozložení tabule, pole kontaktu a poznámky). Tabule jako celek zůstane na svých dávkách; **každý blok
na tabuli dostane vlastní dokument Yjs** na stejném hubu, stejném strážci obsahu a stejném klientském kódu jako
stránka. Dokument se otevře jen při úpravě a obsah se propíše zpátky do položky tabule. Jeden obsah patří vždy
právě jednomu dokumentu; co ukazuje jiný objekt (stránku, kontakt), na něj jen odkazuje a upravuje ho v jeho vlastní
relaci, takže se dokumenty nikdy nevnořují.

**Realizovatelnost:** plné řešení je ≈ 16–22 dní práce agenta a sahá do jádra spolupráce stránek. Vlastník rozhodl
(9. 12. 2026) postavit ho celé v 5.4, bez mezivarianty (§ 4.1); pořadí F1 → F2 → F3, F4 souběžně.

---

## 1. Co je dnes

### 1.1 Čtyři cesty, kterými se šíří změna

| Cesta | Co nese | Pravidlo konfliktu | Doručení ostatním |
|---|---|---|---|
| **Yjs dokument stránky** | tělo stránky včetně všech komponent | CRDT, sloučí se po znacích a uzlech; atribut uzlu vyhraje celý novější | hub `/hubs/markdown` (`MarkdownSyncHub`), awareness s kurzory |
| **Dávky tabule** | položky tabule: poloha, text, styl, `props.block`, členství | server řadí dávky, novější vyhraje **po vlastnostech** | `/hubs/live`, kanál `board:{id}` |
| **Změny objektů** | pole kontaktu a poznámky | novější vyhraje po polích; `expectedVersion` volitelně (409) | `/hubs/live`, relace zobrazení, `ObjectChanged` |
| **Signál „načti znovu“** | stránka, strom, upozornění, úlohy, logy, AI | – | `/hubs/live`, kanály `page:`, `tree:`, `user:`… |

K tomu jedna cesta bez živého signálu: **kontakt vložený do stránky** se obnovuje dotazem `POST /contacts/live`
každých 30 s (`contacts/contactApi.ts:52`, `// shortcut: no live signal reaches pages yet`). F4 (2026-12-12) ho nahradilo relací zobrazení stránky.

Typy objektů to rozdělení už pojmenovávají: `ObjectEditingModel` má `YjsText`, `YjsTable`, `Fields`, `BoardOps`
(`Platform/Objects/IObjectType.cs:27-32`). Stránka je `YjsText`, tabule `BoardOps`, kontakt a poznámka `Fields`.

### 1.2 Yjs stránek: obecná knihovna, na stránky přivázaná aplikace

- **Synchronizační knihovna je obecná.** `DocumentId` je libovolný řetězec `[A-Za-z0-9._:-]{1,200}`
  (`Atlas.Markdown.Sync/DocumentId.cs:10-24`). Hub, `IDocumentStore`, strážce obsahu a manifest schématu na stránky
  nevážou. Výjimka: limit velikosti je jeden globální `MarkdownSyncOptions.MaxDocumentBytes` (`Abstractions.cs:265`).
- **Atlas na ni stránku přivazuje hluboko, ne na pár místech:**
  - `WikiDocumentId` (`page:{PageId}:{Generation}`) se parsuje ve store, autentikátoru (`AtlasCollaborationAuthenticator.cs:55-60`),
    barvách (`CollaborationModule.cs:43`), plotu generací (`CollaborationGenerationFence.cs:20`),
    `SecretReferenceNodeGuard.cs:32`, `LiveSeeds`, `PrepareLiveSeed`, `OpenCollaborationHandler`, `WatchCollaboration`
    a `LivePageWrites`;
  - každé připsání a snímek zamyká řádek stránky (`Domain/LiveDocument.cs:11`);
  - autorizace čte stránku, režim publikace a odkazy na hesla (`AuthorizeCollaboratorHandler.cs:28-51`);
  - **schéma:** `PageCollaboration.PageId` je cizí klíč na `Page` a `BaseRevisionId` (NOT NULL) cizí klíč na
    `PageRevision`; `CollaborationUpdate` a `CollaborationSecretReference` ukazují na `(PageId, Generation)` s
    `ON UPDATE CASCADE` (`Persistence/Migrations/010_collaboration.sql:3,17,37`). Řádek pro jiný objekt než stránku
    do těchto tabulek nejde uložit;
  - tabulky čte i surové SQL (konverze požadavků, `GetMcpPageStatesHandler`, `PagePurge`, `ContactLinkMigration`,
    `LiveWriteCommands`) a zálohy (`Backups/Installation/InstallationModules.cs:64-66,125`). Celkem ≈ 32 souborů
    serveru a 36 testů.
- **Generace** je Guid. Mění se, když stránku přepíše něco mimo Yjs, kde živý zápis nejde: obnovení verze, náhrada
  zdroje, import, koš, přesun, selhaný živý zápis (`CollaborationCheckpoints.cs:213-230`). Klienti dostanou
  `[SUPERSEDED]` a stránkový editor jejich neodeslané úpravy vrátí do nové generace (`editor/unsentEdits.ts`,
  `DocumentEditor.vue`).
- **Zápis serveru do živého dokumentu** (MCP, Projector, vložené soubory): `LivePageWrites.RunAsync` nejdřív pod
  zámkem dokumentu uloží neuložené úpravy lidí, pak uloží revizi a převede ji na jednu aktualizaci Yjs
  (`ManagedLiveWriteAuthority`). Pořadí je vždy **zámek dokumentu, pak databáze** (`LivePageWrites.cs:32`).
- **Ukládání:** snímek Yjs každou sekundu (`DocumentFlushService`); revize stránky z klienta `PUT /pages/{id}`
  (`pageAutosave.ts:58`, po 1,5 s klidu, nejpozději za 10 s) a ze serveru kontrolním bodem 30 s po první neuložené
  změně a po odchodu posledního (`LiveCheckpoints`).
- **Naplnění:** od 3.6 dokument naplní server (`LiveSeeds.cs:19-27`) a editor se hydratuje z balíku stránky.
  Naplnění prvním klientem (`MarkdownSyncHub.cs:243-258`) je jen záloha s varováním.
- **Místní journal V2** (IndexedDB) knihovna umí, ale **Atlas ho nepoužívá**: web volá `allowOfflineEditing: false`
  bez trvalých voleb (`collaboration.ts:165,205`).

### 1.3 Tabule: vlastní dávky, Yjs jen pro kartu stránky

- **Model:** dávka 1–200 změn, vše nebo nic, server zamkne řádek tabule (`BoardAccess.cs:76`) a očísluje dávky
  bez mezer, novější vyhraje po vlastnostech (`Features/Boards/Domain/BoardEditing.cs:8-10`). Idempotence přes
  `OperationId`. Klient drží potvrzený stav a přehrává na něm své čekající dávky (`boards/boardModel.ts:191-197`).
  Dohnání přes `GET /boards/{id}/operations?after=` (log 500 dávek, 30 dní). Zpět/znovu jen v klientu.
- **Každá dávka je drahá:** řádek logu, vysílání všem divákům (blok až 64 KB), při změně hledaného textu obnova
  hledání celé tabule a úloha zmínek, kontrola rozpočtu nad celou tabulí (`ApplyBoardBatchHandler.cs:172-206`).
- **Kde je obsah:**
  - poznámka, text, tvar, rám, skupina: sloupec `Text` (Markdown, 4000 znaků);
  - **blok** (diagram, graf, kontakt, YouTrack, callout, požadavek…): **celý uzel editoru v `props.block`**
    (max 64 KB, ověřený pravidly stránky, `BoardProps.cs:144-169`);
  - **stránka:** jen odkaz (`TargetResourceId`), úryvek se počítá při čtení;
  - **objekt** (karta kontaktu): odkaz `objectId`/`typeId`, pole jdou cestou objektů;
  - spojnice, odkazy, členství: sloupce a props.
- **Úprava bloku:** `BoardBlock.vue` připojí holý `MarkdownEditor` k dokumentu s jedním blokem a po 1 s pauzy pošle
  `set { props: { block: <celý uzel> } }`. Atributy se před odesláním sloučí o jednu úroveň, ale **obsah se nahradí
  celý** a na serveru vyhraje novější (`BoardBlock.vue:258-270`). Dva lidé v jednom diagramu se přepisují.
  `props.block` píšou i Projector (`ProjectorMcpTools.cs:664,688`), požadavky v klidu (`BoardBlock.vue`, `ownControls`)
  a MCP `atlas_edit_board`.
- **Úprava textu poznámky:** třícestné sloučení jednoho úseku v klientu (`boards/boardText.ts:57-80`). Editor umí
  přijmout adaptér `collaboration`, ale tabule žádný nedodá; rozhraní s tím počítá (`boards/text/textBinding.ts:11-14`).
- **Karta stránky na tabuli se už upravuje přes Yjs stránky:** `BoardPageEditor.vue` připojí `DocumentEditor`
  k vlastnímu dokumentu stránky a ukládá přes `PUT /pages/{id}` (`BoardPageEditor.vue:149-168`). Do tabule nezapíše
  nic; náhled se obnoví signálem `PageChanged` (`PagePreview.vue:159-165`).
- **Chybí:** ochrana schématu bloků (`atlas-5.4-plan.md:148-150`), historie verzí tabule, trvalá fronta dávek
  (jen v paměti, `boardSession.ts:133`).

### 1.4 Objekty

- **Kontakt a poznámka:** `POST /api/objects/{id}/changes`, zámek řádku, `changeId` jako klíč idempotence,
  `expectedVersion` → 409, novější vyhraje po polích. Doručení `ObjectChanged` přes relace zobrazení.
- **Kontakt ve stránce** je snímek s `objectId` bez živého signálu. Relace zobrazení stránky objekty nezná
  (`PageObjectView.cs:5,12`) a stránka nemá tabulku svých kontaktů.
- **Graf** nemá vlastní entitu: data jsou v bloku, volitelně vázaná na tabulku téže stránky (`chartRef`). Na tabuli je
  kopie v `props.block`. Od 5.4 (charts 2) jsou buňky mřížky uzly grafu (`chartRow`, `chartCell`), viz § 3.
- **Požadavky Projectoru** jsou bloky v dokumentu stránky; REST je zapisuje živým zápisem.
- **Sloučení kontaktů** přepíše na tabuli `props.objectId` karet (`ApplyBoardBatchHandler.cs:137-171`), `props.block`
  nemění.

### 1.5 Co z toho plyne

1. **Text se dnes slučuje třemi způsoby:** Yjs ve stránce, třícestné sloučení v poznámce na tabuli, nahrazení
   celého uzlu v bloku na tabuli. Spolehlivý je jen první.
2. **Struktura se slučuje dvěma podobnými způsoby:** dávky tabule a změny objektů. Oba jsou serverem řazené,
   idempotentní, novější vyhraje po vlastnostech a doručují se přes `/hubs/live`.
3. **Uzly s jedním atributem JSON** (diagram `data.source`, graf `data.grid`) vyhrávaly celé i uvnitř Yjs. Převod
   zdroje diagramu na text uzlu (F0) to řeší pro diagram, převod mřížky grafu na řádky a buňky uzlu (5.4) pro graf.

---

## 2. Cílový stav

### 2.1 Dva mechanismy a pravidlo, kam co patří

| Mechanismus | Pro co | Implementace |
|---|---|---|
| **Textový dokument (Yjs)** | vše, co se píše editorem a může to psát víc lidí najednou: tělo stránky, obsah bloku na tabuli, později text poznámky a tvaru na tabuli | jeden hub, jeden strážce, jeden klientský provider, jedna klientská logika relace; **druh dokumentu** dodá úložiště stavu, autorizaci, naplnění a propsání |
| **Změny záznamů** | struktura a pole: rozložení, pořadí, členství, styl, pole kontaktu a poznámky | dávky tabule a cesta objektů zůstávají; sdílejí kontrakt (§ 2.6) |
| (signál „načti znovu“) | odvozené pohledy | beze změny |

**Pravidlo:** text, který se edituje editorem, je v dokumentu Yjs. Hodnota, kterou člověk vybírá nebo posouvá
(poloha, barva, tvar, volba), je záznam. Žádný třetí způsob slučování nepřibude; třícestné sloučení i nahrazování
celého bloku zmizí.

### 2.2 Jeden obsah = jeden dokument; vložené věci jsou odkazy

| Co je kde | Kam patří obsah | Kde se upravuje |
|---|---|---|
| diagram, graf, callout, tabulka **ve stránce** | dokument stránky | v relaci stránky |
| diagram, graf, callout **na tabuli** | **vlastní dokument bloku** (nový druh) | v relaci bloku, otevřené jen při úpravě |
| text poznámky / tvaru na tabuli | později vlastní dokument položky (stejný druh) | dtto |
| **stránka na tabuli** | dokument té stránky (odkaz) | v relaci stránky, jako dnes `BoardPageEditor` |
| kontakt ve stránce / na tabuli | záznam kontaktu (odkaz `objectId`) | cestou objektů |
| odkaz na stránku | titulek patří stránce (odkaz) | – |

Kód tomu už odpovídá: `BoardPageEditor` se připojuje k dokumentu stránky, `PagePreview` jen čte, Kanban Projectoru
(`kanbanHost.ts:60-94`) je pohled nad Y.Doc stránkového editoru, ne druhý dokument. Z toho plyne:

- **Žádný dokument Yjs neobsahuje jiný dokument.** Blok na tabuli může na stránku jen odkazovat, stejně jako
  stránka. Když se v kartě stránky na tabuli píše, mění se dokument stránky, ne tabule.
- **Relace jsou vedle sebe, ne v sobě.** Kdo má otevřenou tabuli, má relaci zobrazení tabule (záznamy) a nejvýš
  jednu relaci Yjs pro to, co právě upravuje: blok, nebo kartu stránky.
- **Stejný dokument ze dvou míst je pořád jeden dokument.** Stránku lze upravovat v kartě na tabuli a zároveň
  v jiném okně; obojí je tentýž `page:{id}:{generace}`.
- **Kopie zůstává kopií.** Graf zkopírovaný ze stránky na tabuli dostane vlastní dokument bloku. Kdo chce živé
  spojení, vloží odkaz na stránku. To je dnešní chování.

### 2.3 Dokument bloku na tabuli

- **Identita:** `board-item:{ItemId:N}:{Generation:N}`; `ItemId` je Guid položky.
- **Úložiště stavu: vlastní tabulky pro tento druh** (`BoardItemCollaboration`, `BoardItemCollaborationUpdate`,
  cizí klíč na `BoardItem`). Stránkové tabulky zůstanou beze změny: jsou cizími klíči svázané s revizemi stránky
  a jejich zobecnění by znamenalo přestavbu schématu, 68 souborů a mapování starých záloh. Mechanismus je jeden
  (hub, strážce, provider, klientská logika); liší se jen to, kam druh ukládá stav. Odkazy na hesla se v bloku na
  tabuli odmítají celé, takže tabulka odkazů pro tento druh není potřeba.
- **Kdy vzniká:** při první úpravě, ne při vytvoření položky. Tabule s 5000 položkami nemá 5000 dokumentů.
  Vlastní endpoint relace (`POST /boards/{id}/items/{itemId}/collaboration`, obdoba `POST /pages/{id}/collaboration`)
  dokument **naplní na serveru** z `props.block` (`ILiveWriteAuthority.SeedAsync`, jako `LiveSeeds`).
- **Kdo se připojí:** jen ten, kdo blok upravuje (právo zápisu na tabuli). Diváci čtou `props.block` jako dnes.
- **Propsání zpátky v rytmu kontrolních bodů, ne každou sekundu:** dávka `set { props: { block } }` s původem
  „server, autor = poslední pisatel“ po klidu (jako `pageAutosave`: 1,5 s klidu, nejpozději 10 s), při odchodu
  posledního a na serverový kontrolní bod. Není to víc dávek, než dnes posílá klient. Propsání dokument zredukuje na
  jeden uzel (`asStoredNode`) a jinak ho odmítne; limit 64 KB se kontroluje na výsledném uzlu, ne na stavu Yjs.
  Diváci vidí změnu se zpožděním 2–10 s, pisatelé okamžitě.
- **Zápis zvenku do otevřeného bloku je živý zápis, ne nová generace.** Zpět/znovu tabule, Projector, MCP
  `atlas_edit_board` i požadavky v klidu píšou `props.block`. Když má blok otevřený dokument, `BoardBatchWriter`
  takovou změnu provede jako živý zápis po vzoru `LivePageWrites`: **nejdřív zámek dokumentu, pak databáze**, uloží
  neuložené úpravy, provede dávku a převede nový obsah na aktualizaci Yjs (`ManagedLiveWriteAuthority`). Nová
  generace jen jako záloha, když převod selže. Tak se neztratí rozepsaný text kolegy.
- **Zámky:** pořadí je všude zámek dokumentu → databáze. Cesta dávky bez otevřeného dokumentu zámek dokumentu
  nebere. Připisování aktualizací zamyká **řádek položky**, ne řádek tabule, aby psaní v bloku nečekalo na tažení
  jiných položek.
- **Zpět/znovu:** během úpravy krokuje Yjs (`UndoManager`). Po zavření bloku klient zapíše jeden krok do historie
  tabule (stav při otevření → stav při zavření) jako lokální záznam, ne jako novou dávku. Krok zpět se pak provede
  dávkou na `props.block`, tedy živým zápisem, pokud je blok mezitím otevřený jinde. Serverová propsání do historie
  zpět nepatří (klient je nevydal).
- **Smazání, obnova, kopie, vyčištění:** smazaná položka svůj dokument zahodí, obnova začne z `props.block`. Kopie
  dostane nové `ItemId`, tedy nový dokument. Vyčištění tabule smaže i řádky dokumentů.
- **Ochrany:** stejný strážce obsahu a vazba schématu při připojení (zavře díru bez SCHEMA_MISMATCH u bloků).
  Potřebné úpravy knihovny: **limit velikosti podle druhu** (dnes globální) a strážce rezervovaných uzlů, který pro
  tento druh odmítne každý odkaz na heslo. Odvolání práva přes `DocumentAccessChanged` jako u stránek.
- **Web: jedna klientská logika relace.** Připojení, `[SUPERSEDED]`, vrácení neodeslaných úprav
  (`reapplyUnsent`) a uložení při skrytí karty dnes žijí ve stránkovém `DocumentEditor.vue` (1422 řádků). Vytáhnout
  je do jednoho composable (např. `useLiveDocument`), které použije `DocumentEditor` i `BoardBlock.vue`. Tím se nic
  nezdvojí a `BoardBlock` dostane kurzory i spolehlivost stránky. Ruční slučování (`mergeChange`) zmizí.

### 2.4 Text poznámky a tvaru na tabuli

Stejný druh dokumentu, profil editoru inline nebo bohatý podle druhu položky, propsání do `Text`. Nahradí třícestné
sloučení (`boardText.ts`) a splní záměr v `textBinding.ts:11-14`. Poznámky jsou krátké a souběžné psaní do jedné
poznámky je vzácné, proto samostatná pozdější fáze.

### 2.5 Co je potřeba změnit v jádru

- **Druh dokumentu** (server): rozhraní, které pro prefix id dodá autorizaci, úložiště stavu, naplnění, propsání,
  limit a pravidla rezervovaných uzlů. `PageDocumentKind` obalí dnešní stránkový kód **beze změny chování a schématu**;
  `BoardItemDocumentKind` je nový.
- **Store, autentikátor, barvy, plot generací, strážce rezervovaných uzlů** vyberou druh podle prefixu místo pevného
  `page:`. Ostatní stránková místa (`LiveSeeds`, `LivePageWrites`, `OpenCollaborationHandler`…) zůstanou stránková
  a jen se přesunou pod `PageDocumentKind`.
- **Knihovna `Atlas.Markdown.Sync`:** limit velikosti podle dokumentu místo globálního.
- **Nový kód úložiště** (tabulky dokumentu bloku, zámky, propsání) přes NHibernate QueryOver nebo LINQ
  `session.Query<T>()`, ne HQL ani ADO.NET. Nativní SQL jen jako vzácná výjimka obhájená výkonem nebo funkcí
  databáze, ke které se jinak nedostaneme. Zámek řádku položky přes `LockMode.Upgrade`.
- **Web:** composable relace (§ 2.3), parametrizovaný endpointem relace místo `pageId`.

### 2.6 Záznamy: sdílený kontrakt, ne přepis

Dávky tabule a změny objektů zůstanou dvě implementace jednoho kontraktu: id změny pro idempotenci, pořadí ze
serveru, novější vyhraje po vlastnostech, doručení přes `/hubs/live`. Sloučit je by znamenalo přepsat fungující
tabule kvůli úspoře, kterou uživatel neuvidí. **Doporučení: nesjednocovat teď**, kontrakt sepsat do
`docs/architecture.md` a nový záznamový typ stavět jen na cestě objektů. Sepsáno v 5.4: `architecture.md` § 4.4.3.

Jedna věc ze záznamů sem patří: **kontakt ve stránce dostane živý signál.** Relace zobrazení stránky bude znát
objekty, které stránka ukazuje (`PageObjectView`), jako to umí tabule (`BoardObjectView`). Stránka nemá tabulku svých
kontaktů, takže se odvodí z revize, kterou divák čte (pracovní, nebo publikovaná). Tím zmizí dotaz každých 30 s.

---

## 3. Co tím nevyřešíme

- ~~**Graf:** data jsou jeden atribut i v Yjs, souběžná úprava buněk téhož grafu vyhraje celá.~~ Hotovo v 5.4
  (vlastník 13. 12. 2026): mřížka grafu jsou řádky a buňky uzlu (charts 2, `gridField`), každá buňka je prvek Yjs.
  Změny různých buněk se sloučí, u jedné buňky vyhraje poslední zápis celý; panel dat zapíše jen změněné buňky,
  dávka tabule a sloučení bloku (`mergeGrid`, `BoardProps.MergeGrid`) také. Uložená data převádí úloha
  `pages.chart-grid`, živé dokumenty server při otevření. Markdown `a-chart` se nemění.
- **Ostatní atomové komponenty** (kontakt-snímek, přehled) mají JSON atribut, ale mění se výběrem, ne psaním.
- **Historie tabule:** dokument bloku verze nepřidá.
- **Práce bez připojení:** místní journal V2 Atlas nepoužívá ani pro stránky. Neodeslané úpravy po výpadku drží
  jen paměť karty a `reapplyUnsent`. Zapnutí journalu je samostatné rozhodnutí pro stránky i bloky najednou.
- ~~**Trvalá fronta dávek tabule** zůstává zkratkou.~~ Hotovo v 5.4: neodeslané dávky drží prohlížeč po účtu a tabuli
  (`boardBatchStore`, localStorage jako koncept zdroje stránky) a další návštěva je pošle se stejným id; journal V2 to není.
- **Titulky stránek a tabulí** jsou textarea, ne inline editor Markdownu (rozpor s AGENTS.md); se synchronizací
  nesouvisí.

---

## 4. Fáze a odhad

Odhady jsou dny práce agenta včetně testů a review, ne kalendář.

| Fáze | Obsah | Odhad | Závisí na |
|---|---|---|---|
| **F0** | Zdroj diagramu jako text uzlu (běží v session `diagram-source-ytext`) | probíhá | – |
| **F1** | Druhy dokumentů: rozhraní, výběr podle prefixu ve store, autentikátoru, barvách, plotu a strážci; stránkový kód pod `PageDocumentKind` beze změny schématu; limit podle dokumentu v knihovně. Testy spolupráce stránek beze změny. | 3–4 | – |
| **F2** | Dokument bloku: tabulky, endpoint relace, serverové naplnění, propsání v rytmu kontrolních bodů, jeden uzel a limit, živý zápis zvenku v `BoardBatchWriter`, zámek položky, smazání/obnova/kopie/vyčištění, odkazy na hesla. Web: composable relace vytažený z `DocumentEditor`, `BoardBlock` s adaptérem a kurzory, zpět/znovu, vložení a požadavky v klidu. Testy handleru (propsání, živý zápis, zámky) a prohlížeče (dvě okna, jeden diagram, zpět během úpravy kolegy). | 9–12 | F0, F1 |
| **F3** | Text poznámky a tvaru na stejném druhu; konec třícestného sloučení. Hotovo 2026-12-12 pro poznámku, text a tvar (naplnění z Markdownu v prohlížeči, propsání do `Text`); řádkové názvy a popisky a pole objektů slučují dál třícestně (stav: `atlas-5.4-plan.md` § 5). | 2–3 | F2 |
| **F4** | Kontakt ve stránce živě: objekty v relaci zobrazení stránky odvozené z čtené revize, konec 30s dotazu. | 2–3 | – |
| **F5** | Kontrakt záznamů v `architecture.md`, trvalá fronta dávek a graf na uzlech hotové v 5.4 (vlastník 13. 12. 2026: žádný dluh dál); journal V2 se v 5.4 nedělá (§ 6). | – | – |

**Celkem F1–F4: ≈ 16–22 dní.** F4 je nezávislé a může běžet souběžně. Kritická cesta je F1 → F2.

### 4.1 Do 5.4, nebo do 5.5?

**Rozhodnutí vlastníka (9. 12. 2026): všechno do 5.4** — F0 až F4, bez mezivarianty. F5 zůstává na později.
Původní doporučení pro záznam:

**Doporučuji F1–F4 jako první linii 5.5** a do 5.4 jen dvě věci:

1. **F0 dokončit** (diagramy na stránkách se slučují po znacích).
2. **Mezivarianta pro diagram na tabuli, ≈ 1–2 dny:** klient k `set props.block` pošle i stav, ze kterého vyšel,
   a server zdroj diagramu sloučí třícestně (pomocí nové `textEdits.ts`) místo nahrazení. Bez kurzorů, ale většina
   přepisů zmizí. V F2 ji nahradí dokument bloku a zase se odstraní.

F1+F2 do 5.4 přímo nedoporučuji: jsou to 2–3 týdny práce v jádru spolupráce stránek těsně před vydáním.

---

## 5. Rizika

| Riziko | Ochrana |
|---|---|
| Dva zdroje pravdy pro obsah bloku (`props.block` a dokument) | jediná cesta zápisu `BoardBatchWriter`: při otevřeném dokumentu živý zápis pod zámkem dokumentu; test handleru |
| Uváznutí mezi zámkem dokumentu a zámkem tabule | jedno pořadí všude (dokument → databáze); cesta dávky bez otevřeného dokumentu zámek dokumentu nebere; test souběhu |
| Psaní v bloku brzdí práci na tabuli | připisování zamyká řádek položky, ne tabule; propsání v rytmu kontrolních bodů |
| F1 rozbije spolupráci stránek | F1 nemění schéma ani chování stránek; celá sada testů spolupráce stránek beze změny |
| Ztráta rozepsaného textu při zápisu zvenku | živý zápis místo nové generace; generace jen jako záloha s vrácením neodeslaných úprav ve sdíleném composable |
| Mnoho dokumentů na velké tabuli | dokument vzniká až úpravou, připojuje se jen pisatel; vyčištění maže řádky |
| Bezpečnost nového druhu | stejný strážce a manifest; jeden uzel a limit na výsledku; každý odkaz na heslo odmítnut; autorizace z práva zápisu na tabuli, odvolání jako u stránek |

## 6. Otázky pro vlastníka

1. ~~F1–F4 v 5.5 a do 5.4 mezivariantu, nebo F1+F2 ještě do 5.4?~~ Rozhodnuto: F0–F4 do 5.4.
2. ~~Text poznámek na tabuli na Yjs (F3)?~~ Rozhodnuto: ano, je součástí 5.4.
3. ~~Data grafu na uzly (souběžná úprava buněk) zařadit, nebo stačí vazba na tabulku?~~ Rozhodnuto (13. 12. 2026): do
   5.4; hotovo (charts 2, § 3).
4. Zapnout místní journal V2 (práce bez připojení) pro stránky i bloky, samostatně později?
