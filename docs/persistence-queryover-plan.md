# Persistence přes QueryOver a LINQ (plán)

Stav: **návrh ke schválení, 2026-12-09**. Samostatná linie práce mimo vydání 5.4, větev `claude/persistence-queryover-5ba7d7`
z `develop`. Vychází z auditu z 2026-12-09 (čtyři zprávy po oblastech, čteno z kódu, nic nebylo spuštěno ani změřeno)
a z nezávislé revize tohoto plánu proti kódu.

**Doporučení v jedné větě:** nejdřív zamknout dnešní stav hlídacím testem, který umí jen ubývat, pak postavit základy
NHibernate (dialekt, typy, dávkování, futures, zámky) a pravidla přístupu v C#, a teprve potom přepisovat po malých samostatně
vydatelných dávkách od nejbezpečnějších čtení k zápisům práv; nativní SQL zůstane jen u zhruba 60 z 499 volání, každé
s důvodem a zamítnutou alternativou zapsanými v testu.

**Pravidlo vlastníka (2026-12-09):** persistence jsou mapované NHibernate entity dotazované přes QueryOver nebo LINQ
`session.Query<T>()` (včetně futures tam, kde pomohou). Ne `CreateSQLQuery`, ne HQL (`CreateQuery`), ne surové ADO.NET,
žádné triky s escapováním uvnitř SQL literálů. Nativní SQL je vzácná výjimka obhajitelná jen výkonem (změřeným) nebo funkcí
databáze, na kterou se jinak dosáhnout nedá. „Jednodušší jako SQL“ není důvod. V databázi žádné procedury, funkce ani
triggery (už hlídá `SchemaWithoutLogicTests`).

**Rozhodnutí vlastníka k otevřeným otázkám (2026-12-09):**

1. **Šablony v dialektu** smějí registrovat jen skutečné funkce a operátory databáze (pgvector `<=>`, fulltext `@@` /
   `ts_rank`, jsonb `->>` / `@>`, `unaccent`, `similarity`, `percentile_cont` …), na jednom místě a s testem. Šablona,
   která skrývá poddotaz, `EXISTS`, `JOIN` nebo řetěz výrazů, je nativní SQL v přestrojení a zakázaná je.
2. **SQL fragmenty v kritériích a mapování** (`Expression.Sql`, `Projections.SqlProjection`, `Subselect`, `Formula`) jsou
   nativní SQL: platí pro ně stejný hlídací test a stejná pravidla jako pro `CreateSQLQuery`.
3. **Pohledy s logikou práv** (`EffectivePageAccess`, `EffectiveWikiAdmin`, `EffectiveGroupMember`, `EffectiveSpaceGrant`,
   `EffectiveResourceGrant`, `EffectiveHubIdentity`) se **zruší** a jejich logika se přesune do C# jako znovupoužitelné
   poddotazy QueryOver, s měřením výkonu.
4. **`ReadRowsAsync`** zůstává jen u volajícího, kterého obhájí test s měřením; ostatní volání se převedou na projekce
   QueryOver/LINQ.
5. **Adresář přístupů** stránky (a obdobně trezoru) dál řadí „podle nejvyšší role, pak jména“. Přepis persistence nemá
   měnit, co uživatel vidí.

---

## 1. Výchozí stav

| Co | Kolik | Poznámka |
|---|---|---|
| `CreateSQLQuery` | 499 volání v 165 souborech (115 jen nativní SQL, 50 smíšených) | `src/Atlas.Server` |
| HQL `CreateQuery` | 23 volání v 17 souborech, všechna triviální | |
| Surové čtení `ReadRowsAsync` | 36 položek seznamu v hlídacím testu: definice v `SessionExtensions`, dvě metody `RelationAnchor` a 33 volajících (Skills 22, PageVerifications, Notifications, PersonalLibrary …) | |
| Surové ADO.NET | 33 použití ve 13 souborech, hlavně infrastruktura (driver, zámky, `LISTEN`, záloha) | |
| SQL fragmenty | `Expression.Sql` 23, `SqlProjection` 2, `Subselect` 10 map (3 nad pohledy práv: `GroupMembershipMap`, `PageAccessEntryMap`, `AdministrationUserViewMap` přes `EffectiveWikiAdmin`), `Formula` 0 | |
| QueryOver / LINQ už dnes | asi 410 / 47 volání; futures 0 | |
| Tabulky | 166; mapovaných 94 tabulek + 2 pohledy + 10 `Subselect` projekcí; **bez entity 72** (63 Atlas, 9 Wolverine) | |
| Pohledy | 9: šest `Effective*` s logikou práv, `SpaceGrantView`, `ResourceGrantView` (bez konzumenta v kódu), `AccessAuditView` (jen zobrazovací joiny) | |
| Odkazy na pohledy práv v C# | `EffectiveWikiAdmin` 82 v 57 souborech, `EffectivePageAccess` 66 v 36, `EffectiveGroupMember` 25 v 18, `EffectiveSpaceGrant` 21 v 14, `EffectiveResourceGrant` 9 v 7 (`EffectiveHubIdentity` jen uvnitř jiných pohledů); fragmenty `AccessSql` v 34 souborech | rozprostřeno skoro po všech oblastech |

Počty jsou z grepu volání; jeden `CreateSQLQuery` často spouští několik příkazů (`PageAccessDirectory` 5,
`GetActivitySummaryHandler` 8, `PagePurge` 25), takže práci podhodnocují. Textový grep najde `ON CONFLICT` 43× ve 28 souborech
a `RETURNING` 57× (audit počítal 30 a 39 volání, protože jedno volání nese víc výskytů).

NHibernate 5.7.1, Npgsql 11, mapping by code (`ClassMapping<T>`, sloupce v uvozovkách, `AtlasMappings`). Dialekt je holý
`PostgreSQL83Dialect` bez jediné registrované funkce, jediný vlastní typ je `JsonbText`, `adonet.batch_size` není
nastavené (driver dávkování umí a `ContentRowEffects` dávku před svými příkazy vyprázdní), futures se nepoužívají.
Zápisy entit procházejí posluchači `ContentRowEffects` a `IntegrityRules` (`Platform/Persistence/AtlasDatabase.cs`);
nativní SQL i LINQ DML je obchází.

Hlídání dnes: `tests/Atlas.Server.Tests/Conventions/SqlTextConventionTests.cs` čte IL serveru a povoluje nativní SQL jen
ve 430 vyjmenovaných metodách s kategorií (Lock 23, OutsideOrm 13, AtomicWrite 139, ReadProjection 219, ReadRows 36),
přesně oběma směry. Nevidí HQL, fragmenty v kritériích a mapování, počet volání v metodě ani SQL předané přes obal.
`docs/architecture.md` („Konvence kódu“) nativní SQL dnes povoluje v šesti kategoriích; toto pravidlo plán nahrazuje.

## 2. Cílový stav

- Čtení: QueryOver nebo LINQ nad mapovanými entitami; projekce místo `object[]`; víc nezávislých čtení jedním round tripem
  přes futures (`Future`/`FutureValue`, `ToFuture`).
- Zápisy: entity a dirty checking (projdou posluchači). Množinové změny přes LINQ DML (`Update`/`Delete`/`InsertInto`)
  jen tam, kde z řádku nic neodvozuje `ContentRowEffects`; na tabulky `Page`, `PageRevision`, `Board`, `TreeReference`
  a `Space` jen podle seznamu v testu (§ 4.1).
- Funkce a operátory databáze přes dialekt (rozhodnutí 1).
- Pravidla přístupu v C# (rozhodnutí 3, § 4.3), ne v pohledech ani v textových fragmentech `AccessSql`.
- Mimo rozsah: SQL skripty migrací FluentMigrator (DDL je SQL ze své podstaty) a seed testů tam, kde pro tabulku entita
  není.

## 3. Co zůstane nativní a proč

Každá výjimka musí patřit do jedné ze tří tříd a v testu nést důvod, zamítnutou alternativu a u výkonu odkaz na měřící test:

- **F – nedosažitelné:** příkaz, klauzule nebo tvar volání, který QueryOver ani LINQ nevydají ani s funkcí registrovanou
  v dialektu (NHibernate 5.7.1 nemá CTE, `UNION`, `LATERAL`, okenní funkce, `ON CONFLICT`, `RETURNING` u UPDATE/DELETE,
  `FOR SHARE`, `FOR KEY SHARE`, `SKIP LOCKED`, dotaz bez `FROM`, `SET`, `LISTEN`, DDL). Patří sem i `FOR UPDATE`
  bez načtení entity: kritéria s projekcí zámek potichu vynechají a LINQ `WithLock` projekci odmítne (ověřeno v dávce 2,
  `AtlasLocksTests`).
- **P – výkon:** změřený, test měření drží (rozhodnutí 4).
- **N – bez session:** v tom místě NHibernate session neexistuje (start před session factory, vyhrazené spojení).
  Tuto třídu pravidlo výslovně nejmenuje; **schválením plánu ji přijímáš**.

| Druh výjimky | Třída | Kde (přibližně) | Zamítnutá alternativa |
|---|---|---|---|
| Advisory zámky transakce (`pg_advisory_xact_lock`, `try_`) | F | jen `AtlasLocks`; dnes navíc v 6 souborech (`PageLinkProjection`, `PageObjectMentions`, `ProjectorIndex`, `RequirementPageConversion`, `ContentReferenceStore`, `IndexStore`), přesunou se | funkce promítnutá přes jednořádkovou tabulku: falešné čtení, zámek za každý vrácený řádek |
| Sdílené zámky řádků a fronty: `FOR SHARE`, `FOR KEY SHARE`, `SKIP LOCKED` | F | `AtlasLocks`, `JobRequests` (`FOR SHARE`), `BoardAccess`, `ProjectorIndex`, `EntityCatalog` (`FOR KEY SHARE`), fronta indexu (`IndexStore.ClaimAsync`), `ContentVerificationJob`, `ConversationStore` (`FOR UPDATE SKIP LOCKED`, dvě místa) | `LockMode` zná jen výlučné zámky; `FOR UPDATE` by čtenáře seřadil za sebe a fronta by místo přeskočení čekala. Přemapovat `LockMode.Read` v dialektu nejde: `Read` používá i obyčejný `Refresh` |
| Výlučný zámek řádku bez načtení: `FOR UPDATE` podle id | F | `AtlasLocks.LockRowsForUpdateAsync<TEntity>`: jeden pomocník pro prostor, stránku, stránky a účet; tabulka a sloupec id z mapování, id jako jeden `uuid[]` seřazené v příkazu | NHibernate zamyká jen načtením entity: kritéria s projekcí zámek potichu vynechají, LINQ `WithLock` projekci odmítne; zamykací načtení čte celý řádek a u stránky obchází `GetForUpdateAsync` |
| Session-level advisory zámky na vlastním spojení | F | `BackupRunLock`, `PagePdfExportRunner` | zámek transakce by držel transakci přes několik transakcí žurnálu nebo přes dvouminutové vykreslení PDF |
| Nastavení transakce a session (`SET LOCAL`, `set_config`, `current_setting`, savepointy, `statement_timeout`, `SET TRANSACTION READ ONLY`) | F | jedna platformní služba vedle `AtlasLocks`; dnes 18 míst v hledání a AI, `AtlasLocks` (`synchronous_commit` s kontrolou odvolané session, jeden round trip na každé čtení obsahu), `GitBackupService`, `InstallationExport` | nemají entitu ani `FROM`; vypnutí JIT má v repozitáři zapsané měření (asi 867 ms JIT v 1 s dotazu, `SearchSql`) |
| Bez session | N (+F) | `CollationVersion`, `RuntimeDatabaseRole` (start na spojení vlastníka, katalog, GRANT/REVOKE), `OidcRuntimeLoader` (před `WebApplication.Build()`), `PageChangeListener` (`LISTEN`), `DatabaseStatistics` (`ANALYZE`) | migrace FluentMigrator: závisí na nastavené roli a kolaci serveru při každém startu; líné načtení OIDC by byl redesign přihlášení |
| Bez SQL vůbec | – | `AtlasNpgsqlDriver` (driver vytváří příkaz), `NHibernateEnvelopeTransaction` (prázdný příkaz kvůli `DbTransaction`) | jen se vyjmou z hlídání |
| Záloha a obnova libovolných tabulek | F (+P) | `TableSchema`, `TableBackup`, `InstallationExport`, `InstallationRestore` (část), `BackupParts` (`xmin`) | export přes entity ztratí nemapované sloupce (vektor, tsvector) a nestreamuje; záloha musí pokrýt, co má databáze, ne co je namapované |
| Velké dotazy hledání | F | `SearchQueries` (`Hits`: 45 CTE, 9 `LATERAL`, 6 `UNION ALL`, `ts_headline`), `Similar`, `DidYouMean`, `AnswerSourceQueries.Sources`, `SemanticSuggestionQueries.LinkCandidates` | dva dotazy spojené v C# ztratí jeden snímek a vyladěný plán pod limitem plánovače 2 s (`PlannerSettings`) |
| Zápis fulltextového vektoru | F | `SearchDocuments.ExecuteAsync`, `BoardSearch`, vyhledávací půlka `CommentWrites` | tsvector umí sestavit jen databáze; `InsertInto` by potřeboval celou derivaci skrytou v šabloně |
| Vektorové sousedství top-N na zdroj | F (+P) | `IndexStore.InsertOwnNeighborsAsync`, `TopicIndexJob` (sousedé témat) | dotaz na stránku a 30 insertů s 1024rozměrnými vektory přes klienta; změří se v dávce 9 |
| jsonb funkce vracející množinu v `LATERAL` | F | `RequirementIndex` (2 dotazy) | načtení `ChangeSummary` všech revizí stránky na každý požadavek |
| Rekurzivní CTE nad velkými stromy | P | `McpPagePaths`, `ListEntitiesHandler` | smyčka po úrovních: až `MaxDepth` round tripů; zůstanou jen s měřícím testem, jinak se převedou |
| `ContentRowEffects` | F + P | `Platform/Persistence/ContentRowEffects.cs` | běží uvnitř flush posluchačů, kde dotazové API session nejde použít; `pg_notify`, uzavírání historie, jeden round trip na flush. Revize na konci (dávka 13): prosté kopie (obálka, historie) přes dětskou session, `pg_notify` zůstane |
| Signál stromu (`pg_notify`) | F | jeden nový helper `TreeSignal` místo `RETURNING pg_notify(...)` v `TitleOrder`, `BoardContent`, `TreeReferenceContent`, `ObjectPurge` | NOTIFY nemá entitu; je transakční, takže samostatný příkaz ve stejné transakci je rovnocenný |
| Retence „nejnovějších N na oddíl“ | F | `OperationalRetention` (`row_number() OVER (PARTITION BY …)`) | `Skip(N).Take(1)` funguje jen bez oddílu |
| Hrany obsahu prostoru jedním round tripem | P (k ověření) | `RelationAnchor.ReadAllAsync` (`WITH … AS MATERIALIZED`, `UNION`, `unnest`, čtení přímo z driveru) | `ContentsBudgetTests` drží rozpočet obsahu prostoru (5 000 objektů), ale materializaci NHibernate s ním neporovnává. V dávce 7 se zkusí převod; nativní zůstane jen s testem, který obě cesty porovná. Do té doby dluh, stejně jako `RelationAnchor.ReadAsync`, `RelationNodes` a `UsageReasons` |

Ráčna z dávky 0 (2026-12-09) vede jako trvalé výjimky **63 metod se 106 voláními**: vedle `CreateSQLQuery` i příkazy driveru při startu, `LISTEN`, zámky na vlastním spojení, spouštěč migrací a metody, které jen předávají výjimečný dotaz pomocné metodě (`SearchSql.Hits`, `ContentRowEffects.Command`). Metoda, která vedle výjimky dělá i převoditelný dotaz (např. fronta indexu: zámek `SKIP LOCKED` a `UPDATE … RETURNING` v jednom CTE), a výjimky čekající na měření zůstávají v dluhu (476 metod, 609 volání), dokud je jejich dávka nerozdělí nebo neobhájí.

**Co se převádí, i když to dnes vypadá jako výjimka:**

- Okenní funkce mimo retenci: `count(*) OVER ()` (`PageLinkStore`) → počítací future; běžící součet
  (`GetBoardOperationsHandler`) → seřazené čtení a zastavení v C#; `bool_or` okno (`AccountContactCommands`) a pořadí
  v `SkillStore` → složení v paměti.
- Rekurzivní CTE nad malými katalogy: dědičnost kategorií a test cyklu v `SkillStore`, řetěz předků v
  `SemanticSuggestionQueries` → průchod v paměti nad malým katalogem (`Tag`, `TagRelation`, `TopicCategory`) nebo smyčka
  rodičů s omezenou hloubkou.
- `UNION` → dva dotazy (futures) a sloučení v C#, kde nezáleží na jednom snímku.

Kandidáti, které rozhodne měření, ne předpoklad: agregační upsert notifikací (`NotificationRequestedHandler`), `ON CONFLICT`
u požadavků úloh (`JobRequests`), hromadné zápisy odvozených indexů. Bez měření se převádějí.

**Upserty nejsou kategorie výjimek.** `ON CONFLICT` se nahrazuje vzorem: advisory zámek na klíč přes `AtlasLocks`, `Get`,
`Save`; čítače LINQ `Update` s `x.N + 1`. Zachytit porušení unikátnosti nejde: PostgreSQL přeruší celou transakci
a NHibernate savepointy nemá. Nativní `ON CONFLICT` zůstane jen s měřením.

**`RETURNING`** se nahrazuje: `Save` vrací id; u UPDATE/DELETE zámek, přečtení id, DML podle id. Kde to otevře souběh nebo
zdvojí horkou cestu, platí totéž co u upsertu.

## 4. Základy

### 4.1 Hlídací test jako ráčna (dávka 0)

`SqlTextConventionTests` hlídá, aby textu SQL mohlo jen ubývat (hotovo v dávce 0, 2026-12-09):

- Čte IL serveru a vidí `CreateSQLQuery`, `ReadRowsAsync`, HQL (`CreateQuery`, `GetNamedQuery`, `CreateFilter` na
  `ISession`/`IStatelessSession`, ne `IQueryProvider.CreateQuery` LINQu), fragmenty v kritériích (`Expression.Sql`,
  `SqlProjection`, `SqlGroupProjection`, konstruktory `SQLCriterion`/`SQLProjection`), SQL v mapování (`Subselect`,
  `Formula(s)`, `Where`, `OrderBy`, podmínka filtru, `Loader`, `SqlInsert`/`SqlUpdate`/`SqlDelete`, `FilterDefinition`),
  šablony funkcí (`SQLFunctionTemplate`, `VarArgsSQLFunction`), `SqlString`/`SqlStringBuilder`, příkazy driveru
  (`CreateCommand`, `CommandText`, `NpgsqlCommand`/`NpgsqlBatch`, COPY), cokoli z Weasel (přichází s Wolverine)
  a procesor FluentMigrator mimo migrace. `Subselect` a `Formula` se volají v konstruktoru mapy, IL je vidí.
- Metoda serveru, která spouští SQL, je propust pro každý svůj textový parametr, o kterém seznam `NotSqlParameters` neříká,
  že nese hodnotu (hledaný text, název, hash): její volání se počítá i u volajícího (např. `LockRowAsync`, `SearchSql.Hits`,
  `AiProposalStore.Query(tail)`, `GuidList.In(column)`). Nová pomocná metoda se tak zařadí hned, jak vznikne.
- Vlastní `ICriterion`, `IProjection`, dialekt, driver, interceptor, `ISQLFunction`, generátor HQL a `[LinqExtensionMethod]` jen
  podle seznamu s důvodem (dnes jen `AtlasNpgsqlDriver`).
- Počítá volání v metodě, ne jen metody: metoda na seznamu nesmí potichu přibrat další příkaz.
- Druhá ráčna počítá literály, které vypadají jako SQL (příkazy, `SET`, savepointy, kurzory, DDL, fragment `{alias}`, HQL
  malými písmeny), na metodu, přesně oběma směry; chytí SQL předané jinak než výše. Konstanty `AccessSql` překladač vkládá
  do volajících, takže se započítají správně. Kód generovaný překladačem (regulární výrazy) a migrace se nepočítají.
- Dva seznamy místo kategorií:
  - `Justified` – trvalé výjimky z § 3, každá s `Why` (`NoQueryApi`, `Measured`, `NoSession`, `NoSql`), počtem volání,
    důvodem a zamítnutou alternativou; `Measured` musí ukazovat na typ měřícího testu (`typeof(...)`, takže smazání testu je
    chyba překladu); `NoSession` je zakázané v obslužných třídách Wolverine (`*Handler`, `*Consumer`).
  - `Debt` – vše ostatní k převodu, s počtem volání a **číslem dávky** z § 6, která ho nejpozději převede, takže nic
    nezůstane bez vlastníka.
- Čtyři stropy, které smějí jen klesat: součet dluhu, součet volání trvalých výjimek (výjimka nesmí přibrat převoditelný
  příkaz), součet literálů SQL a počet volání HQL (nula po dávce 2). Snížení patří do commitu, který převádí; zvýšit strop
  smí jen výslovné rozhodnutí vlastníka zapsané v commitu.
- Nový zápis textu SQL tak může vzniknout jen v `Justified`, s důvodem a u výkonu s měřením.
- LINQ DML (`Update`/`Delete`/`InsertInto`/`Into`) nad `Page`, `PageRevision`, `Board`, `TreeReference`, `Space` jen podle
  seznamu s důvodem (obchází `ContentRowEffects` stejně jako SQL); dnešní regex nad textem SQL (`BareRowWriters`) zůstává,
  dokud SQL nezmizí.
- Známé omezení: přetížené metody jednoho jména sdílí jedno místo (klíč čtečky IL `ServerIl`, kterou používají i další
  strážní testy); strop HQL a literálů to vyvažuje.
- `RowLockTextConventionTests`, `PageLockingLoadConventionTests` a `SchemaWithoutLogicTests` zůstávají a musí s ním souhlasit.
- Kapitola „Konvence kódu“ v `docs/architecture.md` je přepsaná na pravidlo vlastníka a odkaz na tento plán; `AGENTS.md`
  má sekci „Persistence“ se stejným pravidlem.

### 4.2 NHibernate (dávka 2)

| # | Co | Dní |
|---|---|---|
| 1 | `AtlasPostgreSqlDialect : PostgreSQL83Dialect`. Funkce: `unaccent`, `octet_length`, `greatest`/`least`, `statement_timestamp`/`clock_timestamp`/`current_timestamp`, `date_trunc`, `gen_random_uuid`, `jsonb_extract_path_text`, `regexp_replace`, `similarity`, `md5`, `strpos`, `concat_ws`, `random`, `normalize`, `to_tsquery`/`websearch_to_tsquery`, `ts_rank`. Operátory: `<=>`, `@@`, jsonb `->>`/`@>`/`-`, test klíče funkčním tvarem (operátor `?` by kolidoval se značkou parametru NHibernate), `= ANY(?)` pro pole (nahradí text v `GuidList.In`), `IS DISTINCT FROM`, `+ interval`. Agregace s pořadím: `percentile_cont`/`mode() WITHIN GROUP`. Každá registrace jeden řádek a jeden test, který ji vykreslí a spustí proti databázi. | 2 |
| 2 | Generátory LINQ pro tytéž funkce, aby šly volat i z `Query<T>()` | 1,5 |
| 3 | Uživatelské typy: pgvector (parametr bez typu, `NpgsqlDbType.Unknown`, nebo `real[]` s přiřazovacím přetypováním; textový parametr databáze do sloupce `vector` nepřijme a entita přetypování přidat neumí, takže nejdřív spike), `uuid[]`/`text[]`, `interval` → `TimeSpan`, `date` → `DateOnly`, neprůhledný `tsvector` jen pro predikáty | 2–3 |
| 4 | Dávkování: `adonet.batch_size` a měření. Tabulky s identitou (`KnowledgeChunk`, `AiUsage`, `SearchQueryLog`, `AppLog`, události) dávkovat inserty nemohou. Výchozí volba: identitu nechat a změřit; hromadný zápis logů (`AppLogWriter`, mimo session požadavku) přes `IStatelessSession`. Přechod na sekvenci s `pooled` optimalizérem je změna schématu: jen pokud měření ukáže potřebu, jako samostatná dávka s migrací a jejím testem (rozhodnuto pro 5.5; po něm se znovu posoudí výjimky `AppLogWriter` a hromadný `AccessAuditLog.RecordAsync`, sporné případy 4 a 6 v § 11) | 1 |
| 5 | Futures: spike a jeden platformní test (dva dotazy v jednom round tripu, s auto-prepare a po selhaném příkazu) | 0,5–1 |
| 6 | Databázový čas: helper se **dvěma** hodinami, transakční čas (`current_timestamp`, dnes HQL v `DatabaseClock`, záměrně) a čas příkazu (`statement_timestamp`, dnes samostatné `SELECT` v `SetSpaceGrantHandler`, `HubReads`); v dotazech registrovaná funkce. Kde dnes rozhoduje databázový čas (hranice grantů proti vylučovacím omezením, fronta indexu), zůstane databázový čas; aplikační hodiny jen tam, kde SQL používá „teď“ bez porovnání s uloženými hranicemi. Tím zmizí poslední HQL a HQL se plošně zakáže | 0,5 |
| 7 | Zámky: všechny advisory zámky do `AtlasLocks`, sdílené zámky řádků zůstávají jako SQL v `AtlasLocks` (§ 3); helper vzoru upsertu | 1 |
| 8 | `TreeSignal` (jediné `pg_notify`) a služba nastavení transakce (§ 3) | 0,5 |
| 9 | Jeden test všech map proti migrované databázi (tabulky, sloupce, typy, NOT NULL u hodnotových typů): hotovo v 5.4 jako `MappingSchemaTests`, vlastní porovnání metadat mapování s `information_schema` místo `SchemaValidator` NHibernate (ten nezná jsonb, pole ani vlastní typy); hned našel `Notification.LastMessageId` (long proti uuid) a nenulový `PageSourceEditEvent.ActorId` | 0,5 |

Dohromady **10–12 dní**.

### 4.3 Pravidla přístupu v C# (dávka 3, pohledy se ruší v dávce 12)

Pohledy a fragmenty `AccessSql` čte skoro každá oblast (§ 1), takže C# pravidla musí existovat **před** přepisy oblastí;
jinak by se každé takové volání přepisovalo dvakrát nebo zůstalo dluhem. Dávka 3 postaví vedle `ResourceAccessPolicy`:

- `ActorAccessScope` načtený jednou na požadavek (aktivní účet, wiki admin lokálně i z Hubu, ověřené skupiny).
- Kritéria QueryOver (`DetachedCriteria`) nad základními tabulkami, ne nad pohledy: „stránky čitelné aktérem s rolí ≥ n“,
  „wiki admin“, „efektivní členství ve skupině“ (včetně Hubu), „platný grant prostoru / zdroje“, „prostor v AI“, „role
  k objektu“, „smí tvořit pod stránkou“. Disjunkce `EXISTS` nad `SpaceGrant`, `ResourceGrant` a členstvím platnými
  k databázovému „teď“, s pravidly vlastního přístupu a šablon. Pořád jeden množinový dotaz na výpis.
- **Nový test rovnocennosti:** pro náhodné i hraniční stavy (časová platnost, Hub, šablony, vlastní přístup, neaktivní účty)
  dávají kritéria tytéž řádky jako dnešní pohledy. Dokud pohledy existují, je to brána každé dávky, která pravidla použije.
  (Stávající `AccessSqlParityTests` porovnává jen text `AccessSql` se zrušenými databázovými funkcemi na starém schématu;
  tuto roli nemá.)

Oblastní dávky 4–11 pak berou pravidla odsud. Dávka 12 převede zbylé přímé odkazy, zruší `Subselect` mapy nad pohledy
(`GroupMembershipMap`, `PageAccessEntryMap`, `AdministrationUserViewMap`) a pohledy samotné.

## 5. Mapování 72 nemapovaných tabulek

Mapují se **v dávce, která tabulku potřebuje**, ne dopředu: dávka pak nese entitu, mapu i přepis a dá se vydat sama.
Typy sloupců a klíče se berou z migrací, ne z odhadu podle SQL; každou novou mapu ověří `SchemaValidator` (§ 4.2, bod 9).

| Skupina | Tabulky | Dávka |
|---|---|---|
| Události a historie (append-only, `Mutable(false)`) | AccessAuditEvent, ApiActivity, PageAccessEvent (obecná entita místo `PageSourceEditEvent`), SecretReleaseEvent, HubChange, ProjectorCatalogEvent, ObjectPurgeEvent, BackupDestinationChange, SecurityConfigurationRevision, TrustedAddressRevision, UserAccountRevision, UserGroupRevision, VaultLocationRevision, HubGroupBindingRevision, PageAccessModeRevision, AppLog | 5 |
| Nastavení a drobnosti účtu | UserReleaseNotes, UserAiPreference, RevokedBrowserSession, PersonalApiTokenScope, PersonalApiTokenChannel, CollaborationSecretReference | 5, 7 |
| Obsah a odvozené indexy | PageLink, PageObjectMention, PageMentionNotice, ContentReference, ContentReferenceSource, EntityOccurrence, ContactLinkRun, PageView, Notification, NotificationPreference, ProjectorIndexedRevision, ProjectorRequirementIndex, RequirementConversionBackup, RequirementConversionUse | 7 |
| AI index a asistent | IndexGeneration, IndexTask, KnowledgePage, KnowledgeChunk, PageNeighbor, AiConversation, AiMessage, AiSourceDependency, AiToolProposal, AiFeedback, AiUsage, AiDeletedDailyUsage, AiInteractionDaily, AiDuplicateDismissal | 9 |
| Hledání, dovednosti, štítky, komentáře | SearchDocument, WorkingSearchDocument (jen mazání), BoardSearchDocument, CommentSearchDocument (tsvector jen v predikátu), SearchQueryLog, SearchQueryLogKey, SearchGapResolution, SkillRating, TagAlias, TagRelation, TopicCategory, TopicEmbedding, TopicNeighbor, CommentMention | 10 |
| Wolverine | 9 tabulek; čte se jen `wolverine_dead_letters` a `wolverine_incoming_envelopes`. Nejdřív API Wolverine; nestačí-li, dvě read-only entity | 8 |

Změny existujících map: `ResourceGrant` z `Mutable(false)` na uzavíratelný (`DynamicUpdate`, jen `ActiveTo`, jako
`SpaceGrantMap`) a `Tag` měnitelný s `MergedIntoId` a `CategoryId`. Runtime role smí v tabulkách grantů a historie měnit
jen `ActiveTo`; nové mapy historie musí projít `RuntimeDatabaseRoleTests` (dynamic update na intervalových tabulkách).

## 6. Pořadí: dávky od nejmenšího rizika

Každá dávka je samostatně vydatelná: nemění chování ani schéma (schéma mění jen dávka 12 a případná dávka klíčů z § 4.2,
bod 4), má vlastní testy, vlastní review a sníží strop dluhu. Velká dávka se dělí na víc commitů po funkcích; každý projde
sám.

| # | Dávka | Obsah | Riziko | Dní |
|---|---|---|---|---|
| 0 | Pravidlo a ráčna | § 4.1: hlídací test (volání i literály), `architecture.md`, `AGENTS.md` | žádné | 2 |
| 1 | HQL | 22 volání → LINQ DML a QueryOver (`DatabaseClock` až v dávce 2, pak HQL plošně zakázané) | nízké | 1,5 |
| 2 | Základy | § 4.2 | nízké (nic se nepřepisuje) | 10–12 |
| 3 | Pravidla přístupu v C# | § 4.3: `ActorAccessScope`, kritéria nad základními tabulkami, test rovnocennosti s pohledy | střední (bezpečnost; zatím nic nepřepíná) | 8–10 |
| 4 | Čtení nad mapovanými entitami | asi 105 volání třídy A bez zámků a bez zápisu, s pravidly z dávky 3 (např. `AiPolicyResolver` jako futures: čtyři round tripy na každý AI požadavek → jeden) | nízké | 7–9 |
| 5 | Události, historie, účet | mapy append-only a historie (§ 5), jejich zápisy a čtení: `AccessAuditLog`, `AccountHistory`, `GroupHistory`, `SecurityHistory`, `HubHistory`, `VaultLocationHistory`, `PageAccessModeHistory`, `GetPageAccessHistory`, `AppLogWriter`, `RecordApiActivityHandler`; Auth (`MarkReleaseNotesSeen`, `SaveAiPreferences`, `CurrentAiPreference`, `GetCurrentUser`, `FindDeveloperAccount`, `OidcEndpoints`), `EndReauthWindowHandler`, `BrowserSessionRevocations`, `SetSpaceGrantHandler` | nízké až střední (pořadí a čas událostí) | 10–12 |
| 6 | Fragmenty mimo práva | `Expression.Sql` a `SqlProjection` přes dialekt; `Subselect` projekce stromu, knihovny, prostoru a velikosti kolaborace a správy (`AdministrationGroupView`, `GroupMemberView`, `ProfileAccountView` s `LEFT JOIN LATERAL` → druhý dotaz) na QueryOver projekce; `Subselect` nejsou v auto-flush, nové projekce ano | střední | 4–5 |
| 7 | Obsah | Pages (včetně převodů požadavků), PageLinks, PageHistory, PageOrganization, PagePdfExports, PageTemplates, PageVerifications, Collaboration, Boards, Contacts, Projector, Entities, Linking, TreeReferences, ContentExport, Objects, Spaces, TrashCleanup, Mcp, Notifications, PersonalItems, PersonalLibrary, ExternalSharing, Platform/Linking, Platform/Objects; odvozené indexy s měřením | střední až vysoké (odvozené indexy, purge, signál stromu) | 18–24 |
| 8 | Infrastruktura | úlohy (`JobRequests`, `JobQueries`, `JobRunner`), retence, outbox, logy, převoditelné části záloh, `ObjectRelations` | střední | 6–9 |
| 9 | AI index a asistent | `IndexStore`, `IndexTasks`, `ConversationStore`, `AiProposalStore`, `AiFeedbackStore`, `AnswerSourceSql` (mimo velký dotaz), Ai, AiSuggestions (mimo `LinkCandidates`), KnowledgeMaintenance | vysoké (fronta indexu, pořadí zámků) | 14–16 |
| 10 | Hledání, dovednosti, štítky, komentáře, mezery hledání | včetně 22 `ReadRowsAsync` ve Skills; velké dotazy hledání zůstávají (§ 3) | střední | 12–14 |
| 11 | Přístupy: zápisy a adresáře | Access, PageAccess, Vaults, Hub, Administration (`SpaceAccessKind`), Platform/Identity (`ShareRevocation`, `DownloadLease`, `GrantSubjects`, `SpaceRoles`, `EffectiveWikiAdmin`): uzavírání a kopírování grantů, odvolání sdílení, Hub migrace, adresáře přístupů stránky a trezoru | vysoké (bezpečnost) | 16–20 |
| 12 | Zrušení pohledů | převést zbylé přímé odkazy na pohledy a `AccessSql`; zrušit `Subselect` mapy nad pohledy; `AccessAuditView` nahradí entity s left joiny; nová migrace s `DROP VIEW` (devět pohledů včetně `ResourceGrantView` a `SpaceGrantView`) a jejím testem. Testy, které čtou pohledy přímo, se přepíší na kritéria: `ItemAccessEquivalenceTests`, `ItemAccessListTests`, `ItemAccessSchemaTests`, `VaultAccessSchemaTests`, `HubEffectiveAuthorityTests`, `HubMembershipPersistenceTests`, `HubMigrationTests`, `PageGateLockTraceTests`, `PageReaderReadBackTests`, `PlacementSuggestionTests`, `ContentsBudgetTests`, `UsageBudgetTests`, `EntitiesBudgetTests` (tvrzení o chování se nemění) | vysoké (bezpečnost, výkon výpisů) | 10–13 |
| 13 | Závěr | revize `ContentRowEffects`, `Debt` = 0, `ReadRowsAsync` jen s měřením, dokumentace | střední | 3–4 |
| 14 | Funkce jsonb a textové funkce v dialektu (5.5) | operátory a funkce `jsonb`, které čtou Contacts, kandidáti úklidu koše a přesměrování sloučených kontaktů (`->>`, `jsonb_array_elements`, `ILIKE` nad `Data`), a `regexp_replace` jako skutečné funkce v `AtlasDialect`, každá se svým testem. `SkillStore.Fold` se pak skládá v C# s jedinou definicí (`PageTagStore.ResolveAsync`, `SkillStore.ContactsByNameAsync`, `SkillStore.OwnContactAsync`). Nakonec převod těchto míst | střední | 3–4 |

Dávky 7–10 na sobě nezávisí a jejich pořadí může řídit to, kde se zrovna nepracuje jinde (dnes 5.4 mění diagramy
a tabule ve větvi `claude/atlas-5-4-306e26`; Boards a dotčené Pages přijdou na řadu až po jejím sloučení). Odstranění
pohledů je změna schématu, kterou nová verze potřebuje hned a která nekonvertuje data, takže podle
[docs/background-jobs.md](background-jobs.md#migrace-dat-mezi-verzemi) patří do migrace, ne do úlohy na pozadí.

**Rozsah 5.4 a 5.5** (rozhodnuto 9. 12. 2026). Do 5.4 jdou v tomto pořadí:
1. dávka 1;
2. z dávky 2 jen dialektové funkce, databázové hodiny, futures a zámky (klíčové typy až v 5.5; test všech map proti schématu přibyl v 5.4 během dávky 7, viz § 4.2 bod 9);
3. dávky 5, 6 a 8;
4. dávka 4 bez čtení přes pohledy přístupu;
5. dávka 7 bez Collaboration a Boards;
6. z dávky 10 štítky, komentáře a dovednosti;
7. `AiProposalStore` a `AiFeedbackStore` z dávky 9;
8. jako poslední Collaboration a Boards, až po F2 větve 5.4 (hotovo; viditelnost tabulí `Listed` a `UnderPage` patří k pravidlům přístupu, dávka 3).

Soubory, kterých se týká F2 (koš, úklidové a retenční úlohy, kopie stránky), se v dávkách 7 a 8 převádějí jako poslední. Položka se do 5.4 převede, jen když se vejde zhruba do půl dne i s testem; jinak zůstane dluhem pro 5.5 s jednořádkovým důvodem.

Odloženo z dávek 5.4 do 5.5, každé s důvodem:
- **Dávka 6:**
  - **Projekce stromu `PageTreeEntry`, `SpacePageEntry` a `LibraryPageEntry`:** ústřední čtecí modely stromu a knihovny s měřenými rozpočty (`ScaleListTests`, `ContentsBudgetTests`). Převod znamená přepsat každý dotaz nad nimi se dvěma spoji revizí a znovu měřit, což se nevejde do půl dne.
  - **Fragmenty nad pohledy přístupu** (`EffectiveWikiAdmin`, `AccessSql.SpaceInAi`, `AccessAuditView`):
    - `PageListing.Listed`;
    - `JobRunner.EndAsync`;
    - `AutomaticAccessRows.SpaceAdminsAsync`;
    - `ListMcpSpacesHandler`;
    - `ListApiSpacesHandler`;
    - `GetVaultAuditHandler`;
    - `ListObjectsHandler`;
    - `ListObjectTrashHandler`.

    Převedou se s kritérii přístupu v C#, tedy s dávkou 3 (5.5). V dluhu mají dávku 3.
- **Dávka 8:**
  - **Stav a opakování outboxu** (`GetOutboxHealthHandler`, `RetryDeadOutboxMessagesHandler`): tabulky patří Wolverine, takže je NHibernate mapovat nemá. API Wolverine (`IMessageStoreAdmin.FetchCountsAsync`, `IDeadLetters`) ale nedává počty podle fronty ani podle příznaku `replayable`. Ověřit rovnocennost se nevejde do půl dne.
  - **`OperationalRetention`:** obecný mechanismus nad více než 20 tabulkami, které konfigurace jmenuje řetězci (včetně `wolverine_dead_letters` a řady nemapovaných tabulek). Převod na LINQ DML znamená namapovat každou z nich a zavést typovanou konfiguraci. Číslování řádků po oddílech zůstane třídy F.
  - **`InstallationRestore.IsEmptyAsync`:** potřebuje operátory `jsonb` (`->>`, `-` s polem klíčů), které dialekt zatím neregistruje (§ 4.2, bod 1).
- **Dávka 7** (bez Collaboration a Boards, které přijdou po F2): co v ní zůstalo jako dluh, má jeden z těchto důvodů:
  - **Pravidla přístupu:** dotazy nad `EffectivePageAccess`, `EffectiveSpaceGrant`, `EffectiveGroupMember`, `AccessSql` a `nodes.Parameters` se převedou s dávkou 3. Patří sem například oznámení, Mcp, správci ověřování, `PageLinkStore`, statistiky knihovny, `RelationNodes` a `CrossPageRequirements`.
  - **Funkce jsonb v dialektu:** nová dávka 14 (5.5). Contacts, kandidáti úklidu koše a přesměrování sloučených kontaktů čtou `->>`, `jsonb_array_elements` a `ILIKE` nad `Data`. Každá funkce se zaregistruje v dialektu se svým testem a místa se pak převedou; v dluhu mají dávku 14.
  - **Převody požadavků** (fragmenty `Holds`, `OldShape`, `NextPages`): nejsou jednorázové, každá obnova zálohy je řadí znovu. Jsou běžným dluhem pro 5.5.
  - Exporty do PDF se převedly v 5.4: aritmetika intervalů je porovnání s parametrem `now − 30 s` spočteným v C# a nejbližší termín se počítá v C# z čekajících exportů.

Do 5.5 se odkládá:
- **Dávky 3, 11 a 12** (pravidla přístupu v C#, zápisy přístupů, zrušení pohledů): je to přepis bezpečnosti se změnou schématu, který nic nepřinese dřív než v dávce 12, a nepatří do stejného vydání jako přepis synchronizace.
- **Jádro dávky 9** (fronta `IndexStore`/`IndexTasks`, zámky `ConversationStore`): hrozí změna pořadí zámků.
- **Dávka 13** (závěr, `Debt` = 0): bez dávek 3, 11 a 12 se nedá uzavřít.
- **Exporty do PDF na hodinách databáze:** pět zápisů `NextAttemptAt` (`PagePdfExportHandler`, `PagePdfExportRunner`) a čtení k vyřízení (`now` a `now − 30 s`) přejdou na `DatabaseTime`, s testem, který posune hodiny. Dnes se „usazení“ porovnává `ActiveFrom` zapsané databází s hodinami aplikace. Je to tak už před převodem v 5.4, převod to nezhoršil; jde o změnu chování mimo převod.

**Adresáře přístupů** (rozhodnutí 5): řazení `"Role" DESC NULLS LAST` se zachová řadicím klíčem `coalesce(max role, -1)`
sestupně (QueryOver ani LINQ `NULLS LAST` neznají a sestupné řazení v PostgreSQL dává `NULL` první); `max(...) FILTER`
se stane `max(CASE …)`.

**Převody požadavků** (`ConvertRequirementsHeadings`, `ConvertRequirementsOverview`, `FillRequirementSystems`,
`RequirementPageConversion`) nejsou jednorázové: `RequirementPageConversion` opravuje stránku při otevření a volá ho asi
15 souborů a `InstallationModules` řadí převod nadpisů po každé obnově zálohy, protože obnovená záloha z doby před 3.6 ho
potřebuje. Přepisují se v dávce 7; smazat je by bylo rozhodnutí o produktu, ne součást tohoto plánu.

## 7. Odhad

| Část | Dní |
|---|---|
| Ráčna, pravidlo, HQL (dávky 0–1) | 3,5 |
| Základy (dávka 2) | 10–12 |
| Pravidla přístupu v C# a zrušení pohledů (dávky 3 a 12) | 18–23 |
| Mapování 72 tabulek (rozpuštěno v dávkách 5–10) | 12–15 |
| Přepisy: přístupy 26–30, obsah 26–34, AI a hledání 32–35, infrastruktura 6–9 (bez mapování a bez pohledů) | 90–108 |
| Závěr (dávka 13) | 3–4 |

**Celkem 130–155 člověkodní** po odečtení překryvu mapování s přepisy, tedy zhruba šest až sedm měsíců jednoho vývojáře.
Odhad je z čtení kódu, ne z měření; první dávky ho zpřesní a po dávce 4 ho aktualizuji.

## 8. Rizika a jak je hlídat

- **Výkon.** Množinové příkazy se mění na práci po řádcích (odvozené indexy, purge, fronta AI indexu), přístupové výpisy
  na jinak tvarované dotazy, identita vypíná dávkování insertů. Testy, které dnes čas skutečně měří: `ContentsBudgetTests`,
  `Entities/EntitiesBudgetTests`, `Scale/ScaleListTests`, `Projector/ProjectorPerformanceTests`,
  `Contacts/ContactLinkBudgetTests`. Pouštějí se před a po na stejném stroji; zhoršení se vyšetří a buď opraví, nebo místo
  zůstane nativní s měřícím testem (`Justified`, `Measured`). Hledání a výpisy práv měřící test nemají: **dávka 3 přidá
  měření výpisu čitelných stránek** (velký prostor, skupina se všemi uživateli) a než se kterýkoli řádek hledání v § 3
  opře o výkon, vznikne měření latence hledání; totéž pro sousedy vektorů, rekurzivní CTE a obhájená `ReadRowsAsync`.
- **Bezpečnost.** Odvolání veřejných odkazů při ztrátě práv (`ShareRevocation`), uzavírání a kopírování grantů, rozhodnutí
  o přístupu. Opatření: C# pravidla s testem rovnocennosti proti pohledům (dávka 3) dřív, než je použije první oblast;
  zápisy práv (dávka 11) až po ostatních; každá dávka s nezávislým review zaměřeným na práva.
- **Snímek.** Kontrola práv v jednom příkazu rozdělená do několika příkazů vidí pod READ COMMITTED různé snímky (ani futures
  v jednom round tripu snímek nesdílejí). Kde jeden snímek záleží (`RevalidateContentExportHandler`, `PageLinkStore`),
  zůstane jeden dotaz s poddotazy QueryOver; drží `ContentExportFinalAuthorizationTests`, `DelayedAuthorizationTests`.
- **Souběh.** Upserty → zámek, čtení, zápis (§ 3); pořadí zámků stránka → úloha v AI indexu; plot generací kolaborace;
  fronty se `SKIP LOCKED` zůstávají. Porušení unikátnosti přeruší transakci, takže bez zámku se read-then-write nepoužije.
- **Hodiny.** Transakční a příkazový čas zůstávají rozlišené (§ 4.2, bod 6); hranice grantů a vylučovací omezení
  `EX_ResourceGrant_*NoOverlap` dál počítá databáze.
- **Obcházení posluchačů a cache.** LINQ DML obchází `ContentRowEffects`, `IntegrityRules` i první úroveň cache: ráčna
  (§ 4.1) a `Flush`/`Evict` tam, kde handler drží načtenou entitu.
- **Drobné změny chování.** Pořadí `Guid` v C# není pořadí PostgreSQL (`DuplicatePageStore` řadí dvojici `LEAST/GREATEST`
  na uuid; porovnání zůstane v databázi přes registrované funkce); `strpos` → `LIKE` musí escapovat `%` a `_`;
  `NULLS LAST` (§ 6); JSON snímek Hub migrace musí mít stejný formát; nové projekce na rozdíl od `Subselect` auto-flush
  mají. Nalezené nesrovnalosti (např. `VaultManagers` počítá jen lokální wiki adminy, `AccessSql.ActorCte` i hubové) přepis
  nemění; hlásím je zvlášť.
- **Souběžná práce.** Jiné větve mění tytéž soubory: dávky malé, často rebase na `develop`, oblasti 5.4 až po jejím
  sloučení.
- **Délka.** Linie trvá měsíce; ráčna zajistí, že přerušení nikdy nezvětší dluh.

## 9. Jak se ověří každá dávka

1. **Charakterizace předem.** Metoda, kterou žádný test nevolá (audit jmenuje `ContentVerificationJob`,
   `CollaborationSecretReferences`, `BoardContent`, `BoardPurge`, `CrossPageRequirements`, `McpPagePaths`,
   `PageMentionNoticesHandler`, `PlaceNames`, `ObjectGrants` a převody požadavků), dostane test chování **před** přepisem,
   na původním SQL.
2. **Stávající testy beze změny.** Mění se jen seznamy hlídacích testů, testy, které tvrdí něco o textu SQL, a v dávce 12
   testy, které čtou rušené pohledy (§ 6); tvrzení o chování zůstávají. Kde by se změnit musela, je to změna chování a jde
   k vlastníkovi.
3. **Nejmenší kontrola, která změnu prokáže:** `pwsh tests/changed.ps1` (dotčené složky serverových testů, Smoke pro
   sdílený kód); plné sady běží v CI, lokálně ne.
4. **Ráčna:** stropy snížené ve stejném commitu; nové `Justified` jen s důvodem, u výkonu s měřícím testem; zvýšení stropu pro odůvodněnou výjimku přijímá od 11. 12. 2026 posouzení rodičovské session, ne vlastník jednotlivě (§ 11).
5. **Měření** u dávek, které se dotýkají výpisů, hledání, AI, odvozených indexů a práv: měřící testy z § 8 před a po,
   čísla v popisu commitu.
6. **Review:** nezávislý subagent porovná dávku s tímto plánem, pravidlem a kódem (u dávek 3, 11 a 12 zvlášť práva
   a souběh); nálezy se opraví před commitem.
7. **Commit** na této větvi bez atribuce; do `develop` a na push až se souhlasem vlastníka, bez pull requestu.

## 10. Ověří se během práce (nejsou to rozhodnutí vlastníka)

- Futures s `AtlasNpgsqlDriver` a auto-prepare (dávka 2): ověřeno, `FuturesTests` (LINQ a QueryOver jedním round tripem, i připravené a po selhaném příkazu).
- Zápis pgvectoru přes uživatelský typ (parametr bez typu nebo `real[]`, dávka 2).
- Chování LINQ DML s `Mutable(false)`, s `IUserType` parametry a `InsertInto` do složeného klíče (dávka 2, jeden test).
- Zda API Wolverine vrátí počty pro zdraví outboxu (dávka 8).
- Zda obnova zálohy vylučuje souběžné zapisovatele (`BackupParts`, dávka 8).

## 11. Rozhodnuté sporné případy

Vlastník svěřil rozhodování sporných případů rodičovské session plánu 5.4; každý případ s místem, možnostmi a doporučením
rozhodla ona a zvýšení stropu výjimek je součástí rozhodnutí.

1. **Seznam id jako jeden parametr `uuid[]`** (dávka 2):
   - **Řešení:**
     - operátor `any_uuid` (`(sloupec = ANY(?))`) v `AtlasDialect`;
     - typ `UuidArray` (`NpgsqlDbType` `Array | Uuid`, registrovaný pro `Guid[]`);
     - v LINQ `Uuids.In`, v QueryOver `UuidIn`, v textu SQL `= ANY(:ids)` s hodnotou `Guid[]`.
   - **Co nahrazuje:** `GuidList` (text parametru a `string_to_array`) na všech místech; poslední volání v Collaboration a Boards převedla dávka po F2 a `GuidList` je smazaný.
   - **Strop výjimek:** 106 → 107 (konstruktor dialektu).
   - **Zamítnuto:** dávkování po 30 000 id (round tripy, měnící se tvar příkazu) a odklad do 5.5 (blokoval by dávky 7 a 8).
   - **Ověřuje `UuidArrayTests`:** prázdný seznam, jedno id, 70 000 id jedním příkazem, jeden parametr ve všech třech cestách, vazba jako `uuid[]` a index scan.
2. **`FOR UPDATE` podle id bez načtení** (dávka 2): zůstává nativní, NHibernate 5.7 zamyká jen načtením entity (kritéria s
   projekcí zámek potichu vynechají, LINQ `WithLock` projekci odmítne; `AtlasLocksTests` to drží: druhý zapisovatel s `NOWAIT`
   dostane `55P03` a nic se předem neflushne). Čtyři volání sloučená do `LockRowsForUpdateAsync<TEntity>` (tabulka a sloupec id
   z mapování NHibernate, ne literály; id jako jeden `uuid[]`, `ORDER BY` id kvůli pořadí zámků); strop výjimek +1 místo +4.
   Zamítnuto: zamykací načtení celé entity (čte celý řádek, u stránky obchází `GetForUpdateAsync`).
3. **`SetActorAsync`** (dávka 2): `set_config('synchronous_commit')` čtení spolu s kontrolou odvolané session zůstává jedním
   nativním příkazem (třída F podle § 3, nastavení transakce); strop výjimek +1. Zamítnuto: LINQ `Any` a `set_config` zvlášť, tedy
   druhý round trip u každého čtení obsahu.

4. **`AppLogWriter`** (dávka 5): jeden vícehodnotový `INSERT` na dávku záznamů logu zůstává nativní (horká cesta); entity
   s identitou by znamenaly N příkazů na dávku, NHibernate inserty s identitou nedávkuje ani přes `IStatelessSession`. Strop +1.
5. **`RecordApiActivityHandler`** (dávka 5): `ApiActivity` a jeho auditní událost v jednom atomickém příkazu (CTE s `RETURNING`
   a dohledáním prostoru) při každém zápisu přes API a MCP zůstává nativní; převod by dal dva až tři round tripy a ztratil atomicitu.
   Strop +1; zůstane výjimkou i po sekvenci.
6. **Hromadný `AccessAuditLog.RecordAsync`** (dávka 5): jeden `INSERT … SELECT FROM unnest(:ids) WITH ORDINALITY` pro libovolný
   počet událostí v daném pořadí (`RevokeAll`: stovky) zůstává nativní; jednotlivá událost je entita `AccessAuditEvent` (jeden příkaz
   jako dřív, `HotPathStatementTests`). Strop +1.

Převedená místa horké cesty mají před převodem i po něm jeden příkaz na volání (měří `HotPathStatementTests` přes `SqlRecording`):
- kontrola odvolané relace;
- otevření stránky;
- jednotlivá auditní událost.

Čísla případů 4–6 plynou z toho, že NHibernate provádí inserty s identitou po jednom.

7. **Percentil, den v UTC a doba v sekundách** (dávka 8): tři šablony v `AtlasDialect` a k nim projekce v `DatabaseAggregates` (`DialectFunctionTests`):
   - `percentile(p, x)` (`percentile_cont(p) WITHIN GROUP (ORDER BY x)`), kde `p` hlídá rozsah [0, 1];
   - `utc_day(x)` (`date_trunc('day', x AT TIME ZONE 'UTC')`, půlnoc dne v UTC: typ `date` čte Npgsql jako `DateOnly`, který NHibernate nepřevede);
   - `seconds_between(a, b)` (`extract(epoch FROM b - a)`).

   Žádná z nich nemá tvar běžné funkce. Nahrazují ručně psané SQL v souhrnu úloh, v AI přehledu (p50, p95) a v mezerách hledání.
   - **Strop výjimek:** 112 → 115 (hlídací test šablony dialektu počítá přesně).
   - **Zamítnuto:** výpočet v paměti (řádků přibývá s četností úloh) a odklad.
   - **Stav:** schválila rodičovská session, vlastník potvrdil 10. 12. 2026.
8. **Fronta úloh a export zálohy** (dávka 8). Nativní zůstávají jako obhájené výjimky tato místa:
   - sloučení požadavku do čekajícího běhu (`JobRequests.QueueAsync` a `UpsertQueuedAsync`, `INSERT … ON CONFLICT DO UPDATE … RETURNING` pod `UX_JobRun_Queued`, na kterém závisí souběh);
   - `SET LOCAL TimeZone` a horizont `xmin` exportu (`InstallationExport.WriteAsync`, třída F podle § 3);
   - hromadné zástupné účty obnovy (`AccountNamesPart.RestoreAsync`).

   `FOR SHARE` řádku úlohy nedostal vlastní nativní volání. Jde přes jediný příkaz zámků řádků `AtlasLocks.LockRowsAsync<TEntity, TId>(ids, RowLock)`, jehož síla je výčet, ne text, a id je pole `uuid[]` nebo `text[]` (`AtlasLocksTests.A_shared_row_lock_holds_a_writer_off_and_lets_another_share_in`).
   - **Strop výjimek:** 115 → 120.
   - **Stav:** schválila rodičovská session, vlastník potvrdil 10. 12. 2026.

   Zrušení úlohy jsou dva LINQ DML příkazy. Spuštění běhu (`JobRunner.BeginAsync`) i zrušení berou zámek úlohy dřív, než běh čtou nebo mění, zrušení pro oba příkazy v jedné transakci. Běh se proto mezi nimi spustit nemůže (`JobRuntimeTests.A_cancel_waits_for_a_starting_runner_and_then_requests_the_stop_of_the_running_run`, který je bez zámku červený).
9. **Co v dávce 7 zůstává nativní** (rozhodla rodičovská session). Dluh pak znamená jen to, co se ještě převede (hlavně dávka 3 v 5.5); co je rozhodnuté jako nativní, je obhájená výjimka:
   - a) vypnutí druhu oznámení (`INSERT … ON CONFLICT DO NOTHING`): účet je držen jen FOR SHARE, zámek FOR UPDATE by ho povyšoval;
   - b) agregace oznámení (`ON CONFLICT DO UPDATE` s deduplikací podle id zprávy outboxu);
   - c) oznámení o zmínkách (mazání a vložení v jednom příkazu, opakované doručení nikomu nic neřekne dvakrát);
   - d) otevření stránek v Projectoru (hromadný `INSERT … SELECT FROM unnest`). Měření: jednotlivé čtení požadavku zapíše jedno otevření, katalog tolik, kolik má prostor katalogových stránek (jednotky), čtení celého prostoru (`SpaceRequirementRows`, `limit = int.MaxValue`) každou vrácenou stránku, tedy bez horní meze, stovky. Entita s identity id by znamenala round trip na stránku;
   - e) uzavírání `ResourceGrant`: mapování je záměrně jen pro čtení (`VaultAccessSchemaTests`, IntegrityRules), nativní uzavírací příkaz je součást tohoto návrhu;
   - f) přestavby odvozených indexů (`ProjectorIndex`, `EntityCatalog`, `PageLinkProjection`): zámek, smazání a hromadné vložení;
   - signál stromu v jednom příkazu (`TreeReferenceContent`, `TitleOrder`) a purge (`PagePurge`, `ObjectPurge.ForgetAsync`, `PurgeSpaceHandler`, `ProjectorPurge`).

   Čtení uvnitř těchto míst (revize indexu, stránka projekce odkazů, trezory, objekty a obálky purge prostoru, přílohy purge stránek) se předtím převedla na QueryOver. Zámek projekce odkazů jde přes `AtlasLocks`.
   - g) graf obsahu (`ContentReferenceStore`), odvozený index stejného tvaru jako f): otisky stavu zdrojů (`PageStamp`, `BoardStamp`) jsou definované jednou v SQL, se kterým porovnává úklid, a zápis je upsert zdroje, smazání a hromadné vložení. Jeho prostá čtení (karty tabule, komentáře, prostory) a zámek úklidu jdou přes QueryOver a `AtlasLocks`.
   - **Strop výjimek:** 120 → 146 (26 volání), s g) 151.
   - **Stav:** schválila rodičovská session, vlastník potvrdil 10. 12. 2026.
10. **Co v dávce 10 zůstává nativní** (rozhodla rodičovská session):
   - a) fulltext komentářů;
   - b) pgvector: nejbližší témata, zápis vektoru tématu, přepočet sousedů a podobné stránky podle významu. Evidence generace indexu (aktivní generace, změněné texty, kontrola sousedů, úklid, čtení sousedů a dávky témat) **není** obhájená: patří do jádra dávky 9 (5.5) a v dluhu má dávku 9;
   - c) upserty, na kterých závisí souběh: nový štítek, hodnocení, vazba témat, vyřešená mezera, tajemství záznamu hledání a hromadný zápis záznamu hledání;
   - e) rekurze: kontrola cyklu a kategorie zděděná po vazbách `part_of`;
   - f) odvozené řádky komentáře (zmínky a dokument hledání);
   - g) fazeta prostorů velkého dotazu hledání (§ 3).

   K tomu dvě místa podle stejných pravidel. Mezery hledání (`mode() WITHIN GROUP`, `FILTER`) QueryOver nevyjádří. Stránkování komentářů za kurzorem je řádkové porovnání (`(CreatedAt, Id) < (…)`), které EXPLAIN ukazuje jako Index Cond na `IX_Comment_Timeline`. Forma s OR, kterou by vygeneroval QueryOver, hledá jen podle `ObjectId` a novější komentáře odfiltrovává; „Rows Removed by Filter“ roste s hloubkou stránky.

   d) Sloučení témat a přesun hodnocení při sloučení kontaktů se převedly na entity a LINQ DML. `MergeTopicsResultTests` jejich výsledek nejdřív zafixoval nad SQL a beze změny prochází i po převodu. Hodnocení se skládají jednou cestou (`FoldAsync`): vyšší úroveň, poznámka cíle napřed, abecedně nejmenší viditelnost, jak to dělalo `ON CONFLICT`.

   Přístupová místa Skills, PageTags a hledání (`AccessiblePages`, `ActorCte`, `SpaceInAi`) mají v dluhu dávku 3; `Fold`, `->>` a `regexp_replace` dávku 14.
   - **Strop výjimek:** 151 → 169 (18 volání).
   - **Stav:** schválila rodičovská session, vlastník potvrdil 10. 12. 2026.
11. **Přijetí odkazu na heslo do živé generace zůstává nativní** (`CollaborationSecretReferences.RecordAsync`, dávka Collaboration po F2): `INSERT … SELECT` z aktuální generace s `ON CONFLICT DO NOTHING`. Přijetí běží v nezávislých transakcích bez zámku stránky (`SecretReferenceNodeGuard`, jedna na každou příchozí změnu), takže dvojí přijetí téhož odkazu naráz nesmí selhat. Entita po čtení by se srazila na primárním klíči a druhou změnu odmítla; zámek `PageCollaboration` by přijímání serializoval s appendem na horké cestě. Stejný vzor jako 9a–9c a 10c.
   - **Strop výjimek:** 169 → 170 (1 volání).
   - **Stav:** odůvodněno, přijato podle pravidla vlastníka z 11. 12. 2026 (odůvodněné výjimky schvaluje posouzení, ne vlastník jednotlivě).

Strop výjimek po dávce 2: 106 → 109 (případy 1–3), po dávce 5: 112 (případy 4–6). Vlastník zvýšení 106 → 112 pro případy 1–6 potvrdil 10. 12. 2026, zvýšení 112 → 169 pro případy 7–10 tentýž den. Od 11. 12. 2026 vlastník jednotlivá zvýšení nepotvrzuje: výjimku odůvodněnou podle pravidel persistence (souběh a `ON CONFLICT`, FTS, pgvector, rekurze, zámky přes `AtlasLocks`…) přijímá senior posouzení rodičovské session, neodůvodněnou ne. `GuidList` je od dávky Collaboration a Boards (po F2) smazaný i se svou výjimkou ATLAS0001 v `.editorconfig`.

## 12. Stav po 5.4

Shrnutí pro revizi vlastníka. Čísla jsou ráčny `SqlTextConventionTests` na začátku (dávka 0) a teď.

| Co | Dávka 0 | Po 5.4 |
|---|---|---|
| Dluh (volání SQL textu k převodu) | 609 | 345 |
| Obhájené výjimky (volání) | 106 | 170 |
| HQL | 23 | 0 |
| Literály SQL textu | 969 | 727 |

Z 715 volání SQL textu jich zůstává 515. Asi 200 se převedlo na QueryOver, LINQ, LINQ DML, futures a mapované entity. Dalších 64 přešlo z dluhu mezi obhájené výjimky: rozhodnutí sporných případů 7–11 (§ 11), u každého místa s důvodem a odmítnutou alternativou.

### Převedeno v 5.4

- **Základy:**
  - dialekt se skutečnými funkcemi a operátory, každá s testem (`DialectFunctionTests`);
  - `uuid[]` a `text[]` jako jeden parametr (`UuidArray`, `TextArray`);
  - hodiny databáze (`DatabaseTime`) a futures;
  - jeden příkaz zámků řádků se silou z výčtu (`AtlasLocks.LockRowsAsync`);
  - `TemporalHistory` pro historie;
  - test všech map proti schématu (`MappingSchemaTests`), který hned našel dvě chybné mapy.
- **Dávky 1, 2, 5, 6 a 8:** podle § 6, pokryté testy a probami.
- **Dávka 7 bez Collaboration a Boards:**
  - oznámení, katalog Projectoru, důvody použití, katalog entit, čtenost a návštěvy;
  - odkazy, historie stránky, koš prostorů, převody požadavků (průběh běhu přes `JobRunProgress`);
  - exporty do PDF, čtení uvnitř purge a přestaveb indexů, trvalé smazání objektu a jeho audit (`ObjectPurgeEvent`).
- **Dávka 10:**
  - počty komentářů a štítky;
  - kategorie témat a hodnocení dovedností;
  - text výsledků hledání a tajemství záznamu hledání;
  - sloučení témat a přesun hodnocení při sloučení kontaktů: celé v entitách, výsledek zafixoval `MergeTopicsResultTests` nad SQL.
- **Collaboration a Boards (po F2):**
  - HQL je pryč: čítače appendu, prořezání logu, smazání při resetu a značka uložení živého zápisu jsou LINQ DML;
  - velikosti logu jsou projekce `octet_length` nad logem samotným místo `Subselect`, hlava aktualizace čte aktivní revizi druhým future;
  - reset více stránek losuje generaci v databázi (`Uuids.Random`, `gen_random_uuid` s testem);
  - koš, obnova a přesun tabulí zapisují entity (obálku a token stromu dopíše `ContentRowEffects`), purge tabulí maže LINQ DML a entity;
  - dohnání operací tabule čte nejdřív velikosti a pak jen prefix, který se vejde (místo okenní funkce), projekce tabule odstraňuje odkazy na hesla v C#;
  - `GuidList` je smazaný.
- **Z dávky 9:** návrhy nástrojů asistenta a čtení zpětné vazby (`AiToolProposal` a mapy jen pro čtení).
- **Z dávky 4:** AI politika jedním round tripem místo čtyř (`AiAccessPolicyTests`). Jinou položku dávky 4 už dluh nemá.

Horké cesty se měřily testy, které počítají dotazy na databázi (`SqlRecording`):
- otevření stránky, audit a kontrola zneplatněné relace, jeden příkaz každé;
- souhrn aktivity, jeden round trip;
- návštěva stránky, 13 a 14 round tripů místo 14 a 14;
- AI politika, 1 místo 4.

### Obhájené výjimky podle důvodu

- **Zámky** (`AtlasLocks`: advisory zámky, FOR UPDATE, FOR SHARE, FOR KEY SHARE, SKIP LOCKED; zámky běhu zálohy a exportu PDF). QueryOver s projekcí zámek tiše nevezme a LINQ `WithLock` projekci odmítne (případy 2 a 8).
- **Souběh přes `ON CONFLICT`:**
  - fronta úloh (sloučení požadavku do čekajícího běhu);
  - oznámení (preference, agregace, zmínky);
  - nový štítek, hodnocení a vazba témat;
  - vyřešené mezery a tajemství záznamu hledání;
  - přijetí odkazu na heslo do živé generace.

  Čtení a pak uložení by v souběhu narazilo na unikátní index (případy 8, 9a–c, 10c, 11).
- **Hromadné zápisy a odvozené indexy:**
  - otevření stránek v Projectoru (bez horní meze na volání);
  - index požadavků, katalog entit, odkazy stránek a graf obsahu;
  - odvozené řádky komentářů;
  - hromadné zápisy na horkých cestách (aplikační log, aktivita API, audit přístupů).

  Entity by znamenaly příkaz na řádek (případy 9d, 9f, 9g, 10f).
- **Signál stromu a purge** (`TreeReferenceContent`, `TitleOrder`, purge stránek, objektů, prostorů a Projectoru). Jeden příkaz mění řádky i token stromu s notifikací, nebo maže tucet tabulek; z těchto řádků `ContentRowEffects` odvozuje (případ 9).
- **Hledání, fulltext a pgvector** (velké dotazy hledání, plánovač a timeouty, podobné stránky a témata podle významu, fulltext komentářů). QueryOver je nevyjádří nebo by změnil plán (§ 3, případ 10a–b, g).
- **Rekurze** (kontrola cyklu témat, zděděná kategorie). Alternativa je dotaz na úroveň (případ 10e).
- **Co QueryOver nevyjádří:**
  - `mode() WITHIN GROUP` a `FILTER` mezer hledání;
  - řádkový kurzor stránkování komentářů (EXPLAIN: forma s OR ztrácí Index Cond);
  - `SET LOCAL` a horizont `xmin` exportu;
  - zálohy tabulek.
- **Bez session** (migrace, role databáze, kolace, posluchač změn stránek, načtení OIDC při startu) a **dialekt** (registrace šablon a funkcí).

### Co zbývá na 5.5, podle dávek

| Dávka | Volání | Co |
|---|---|---|
| 3 | 35 | Pravidla přístupu v C#: čtení nad `Effective*`, `AccessSql` a `nodes.Parameters` (Skills, PageTags, hledání, AI politika skupin, viditelnost tabulí `Listed` a `UnderPage`) |
| 7 | 86 | Místa nad pohledy přístupu (oznámení, Mcp, ověřování, `PageLinkStore`, statistiky knihovny, `RelationNodes`, `CrossPageRequirements`) a převody požadavků (každá obnova zálohy je řadí znovu) |
| 9 | 104 | Jádro: `IndexStore`, `IndexTasks`, zámky `ConversationStore`, evidence generace indexu (včetně `TopicIndexJob` a čtení sousedů) |
| 11 | 70 | Zápisy přístupů (granty, uzavírání `ResourceGrant` v `SetPageGrant` a `VaultGrant`) |
| 14 | 35 | Funkce jsonb a textové funkce v dialektu: Contacts, kandidáti úklidu koše, sloučené kontakty, `Fold` |
| 6 | 3 | Projekce stromu a knihovny (`Subselect` map `PageTreeEntry`, `LibraryPageEntry`, `SpacePageEntry`) |
| 8 | 7 | Outbox, `OperationalRetention`, `InstallationRestore.IsEmptyAsync` (§ 6) |
| 12, 13 | 5 | Zrušení pohledů a závěr |

Mimo převod je zapsaná jedna změna chování pro 5.5: exporty do PDF na hodinách databáze (§ 6).
