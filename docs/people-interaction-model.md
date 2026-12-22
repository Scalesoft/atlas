# Lidé v Atlasu: jeden interakční model

Návrh (prosinec 2026, po vydání 5.3.1). Nic z toho zatím není postavené. Dokument odpovídá na otázku vlastníka:

> „teď když rozklepnu člověka tak se ztratil úplně ten panel napravo... ale ty jeho data nejsou nikde... tohle není vůbec řízené...
> kde vidím např historii co člověk udělal? Na co má práva vidím. CO třeba to co umí? to nikde najednou není...“

Cíl: o člověku existuje **jedno místo, kde se na něj díváte**, **jedno místo, kde se spravuje jeho účet**, a mezi nimi vede jedna
zřejmá cesta oběma směry. Ať člověka otevřete odkudkoli a v jakékoli roli, vidíte tutéž kostru, jen s více nebo méně oddíly.

---

## 0. Shrnutí rozhodnutí

1. **Osoba = kontakt** (identita, jméno, spojení, znalosti) **+ volitelný účet** (přihlášení, práva, tokeny). Každý účet má právě
   jeden vlastní kontakt; kontakt bez účtu je externí osoba. Kontakt je klíč všeho, co se o člověku ukazuje.
2. **Dva povrchy, jedna kostra:** *dok osoby* (rychlý pohled odkudkoli, vedle obsahu) a *stránka osoby* (`#/people/<kontakt>/<oddíl>`,
   všechno o člověku v oddílech). Dok je shrnutí oddílů stránky; každý jeho blok má „Vše →“ do téhož oddílu stránky.
3. **Stránka osoby je jediná obrazovka pro všechny role.** Kolega, správce prostoru, správce wiki i člověk sám vidí tutéž stránku;
   role jen přidává oddíly. Žádná samostatná „karta účtu“ a samostatný „profil“ vedle sebe.
4. **Vlastní Profil = moje stránka osoby.** `#/profile/<oddíl>` je adresa téže stránky pro přihlášeného; navíc má soukromé oddíly
   (Zabezpečení, Předvolby AI, Vzhled, Historie návštěv, Moje žádosti).
5. **Správa účtu se děje na stránce osoby** (oddíly Účet, Skupiny, Tokeny, Záznam změn), ne na druhé kartě. Správa wiki → Lidé je
   seznam účtů, který do ní vede; dnešní karta `#/settings/people/accounts/<id>` se stává touto stránkou (adresa přesměruje).
6. **Klik na osobu kdekoli otevře dok** (jako dnes, i v Správa wiki → Lidé). Ze stránky osoby se do doku nevrací nic — stránka je
   cíl. Jediný přechod dok → stránka je tlačítko „Otevřít profil“ (u správce i „Spravovat účet“ → oddíl Účet).
7. **Tři otázky vlastníka mají každá jeden oddíl:** *co umí* → **Znalosti**, *co udělal* → **Aktivita** (práce v obsahu) a
   **Záznam změn** (účet a přístupy), *na co má práva* → **Přístupy**.
8. **Jména dvou dnešních „aktivit“ se rozdělí:** Aktivita = změny stránek a tabulí (vidí každý, kdo smí číst obsah); Záznam změn =
   audit přístupů a účtu (dnešní admin „Činnost“; vidí správce wiki, nově i člověk sám).
9. **Účet nikdy nečeká bez kontaktu.** Úloha `contacts.accounts` už dnes zakládá vlastní kontakt; nově ho založí i tam, kde dnes
   čeká na rozhodnutí správce (shoda jen podle jména, víc kandidátů) — nejistá shoda se z „čekání“ stane dvojicí v Možných
   duplicitách, kterou správce sloučí. Tím je id účtu vždy převoditelné na kontakt a **každý avatar, autor komentáře, verze nebo
   oznámení může otevřít dok** (dnes nejde, nesou jen id účtu).
10. **Jméno a e-mail člověka jsou na kontaktu.** Profilové „Contact email“ (`UserAccount.Email`) se přenese do vlastního kontaktu
    (úlohou, idempotentně, nic se nemaže) a pole v profilu zmizí; zobrazované jméno účtu sleduje jméno vlastního kontaktu.
11. **5.3.x záplata je malá a bez dat:** Správa wiki → Lidé otevírá zase dok (stav 5.3.1), dok správci ukáže jedno jasné
    „Spravovat účet“ a původ role Správce wiki ze skupiny Hub; prázdná záložka Historie u osoby zmizí; karta „Lidé“ na tabuli
    začne osobu otevírat (dnes klik nedělá nic). Vše ostatní je 5.4.

---

## 1. Dnešní stav (ověřeno v kódu)

### 1.1 Povrchy

| Povrch | Kde v kódu | Co ukazuje | Problém |
|---|---|---|---|
| **Dok osoby** | `contacts/contactDock.ts` `showContactDetail` → `objects/objectDetail.ts` `showObjectDetail` → `components/objects/ContentDetail.vue` | Záložky z `boards/boardDetail.ts` `boardDetailTabs` bez Popisu: Přehled · Vazby · Použito na · Historie · Diskuse. Přehled: `ContactCard`, „Shoda s dotazem“ a znalosti (`contacts/PersonKnowledge.vue`, `SkillBars`, `SkillListEditor`), `PersonActivity.vue` (jen kontakt účtu, `directoryId`), `settings/people/PersonAccount.vue` (jen správce wiki: stav, skupiny, prostory, „Otevřít kartu“, „Přidat přístup“, „Účet a heslo“; kontakt bez účtu „Vytvořit účet“). | Historie je pro kontakt prázdná zástupná plocha („Historie objektu zatím není“, `i18n/components-objects.ts:51`), přitom vlastník hledá „historii co člověk udělal“. Dok je úzký; přístupy ukazuje jen zkráceně. |
| **Knihovna → Lidé** | `components/contacts/ContactDirectory.vue` | Pole „Hledat podle znalostí“: shluky (`SkillClusters`), lidé podle tématu (`PeopleResults` / `PersonCandidateRow`), adresář kontaktů. Řádek adresáře = `ContactCard` editovatelná na místě, vpravo ikona osoby → dok (`:326`), koš, menu akcí; Možné duplicity, Koš. | Klik na jméno edituje, ikona otevírá — dvě různé akce na jednom řádku a ta „hlavní“ (podívat se) je schovaná v ikoně. Dva kontakty téhož člověka (dvakrát „Martin Mudra“) jsou dvě osoby (viz § 1.3). |
| **Správa wiki → Lidé** | `settings/people/AccountsPage.vue` | Seznam účtů; jméno je odkaz na kartu, prostý klik otevře dok přes `?osoba=` (`:256–275`), jen když má účet `contactId`; jinak vede na kartu. | Větev `claude/people-admin-ux-d9e59d` (nevydaná, zamítnutá) z kliku udělala kartu účtu — a tím zmizel kontakt, Znalosti i Aktivita. |
| **Karta účtu** | `settings/people/PersonCard.vue` (+ `AccountDetail.vue`, `ApiTokensPanel.vue`, `settings/AuditActivityPanel.vue`) | `#/settings/people/accounts/<id>[/tab]`: Přístupy · Účet · Skupiny · Tokeny · Činnost; „Přidat přístup“, „Odebrat vše…“. | Bez kontaktu, znalostí a aktivity v obsahu. „Činnost“ je audit přístupů, ne práce v obsahu — stejné slovo jako „Aktivita“ jinde. |
| **Vlastní Profil** | `components/ProfilePage.vue` (SettingsShell, `#/profile/<section>`) | Skupiny Účet (Účet a vzhled, Zabezpečení, Předvolby AI), Přístup (Moje přístupy `settings/access/MyAccess.vue`, Moje žádosti, Osobní API tokeny), Činnost (Aktivita `ProfileActivity.vue`, Historie návštěv). | Žádné Znalosti, žádný kontakt (e-mail v profilu je `UserAccount.Email`, jiné pole než e-mail kontaktu). Vlastní znalosti se upravují jen v doku vlastního kontaktu. |
| **Možné duplicity** (Knihovna → Lidé) a **Správa wiki → Kontakty** | `contacts/ContactDuplicates.vue` (tlačítko v `ContactDirectory.vue:300`, jen kdo smí zakládat kontakty; blok „Propojit účty s kontakty“ jen správci wiki), `settings/global/ContactLinkPage.vue` (`#/settings/spaces/contacts`: přehled propojení a úlohy) | Dvojice kontaktů (telefon, jméno + organizace, jméno) a jejich sloučení; čekající páry účet ↔ kontakt: Propojit / Není to on. | Účet, jehož kontakt čeká na rozhodnutí, je do té doby v adresáři „nikdo“ a nejde otevřít v doku. Správa kontaktů je rozdělená mezi Knihovnu a Správu wiki. |

### 1.2 Kde dnes leží odpovědi na otázky vlastníka

| Otázka | Dok osoby | Karta účtu | Profil |
|---|---|---|---|
| Kdo to je, jak ho zastihnu | ✔ `ContactCard` | ✘ | ✘ (jen vlastní jméno a „Contact email“) |
| Co umí | ✔ `PersonKnowledge` | ✘ | ✘ |
| Co udělal v obsahu | ✔ `PersonActivity` (21 týdnů + seznam) | ✘ | ✔ `ProfileActivity` (rok, jiná podoba) |
| Co se dělo s jeho přístupy a účtem | ✘ | ✔ Činnost (`AuditActivityPanel`) | ✘ |
| Na co má práva | zkratka (jen správce) | ✔ Přístupy | ✔ Moje přístupy |
| Skupiny | zkratka (jen správce) | ✔ | v Moje přístupy |
| Tokeny | ✘ | ✔ | ✔ |

Každá otázka má odpověď jinde podle toho, odkud jste přišli — to je „není to řízené“. Aktivita existuje ve třech podobách
(`PersonActivity`, `ProfileActivity`, `AuditActivityPanel`), z nichž dvě jsou totéž (změny obsahu) a třetí je něco jiného (audit).

### 1.3 Data

Cesty jsou pod `src/Atlas.Server/`.

- **Účet** = `UserAccount` (`Persistence/Migrations/001_initial.sql`, `Email` od `025_profile_account.sql`, revize triggerem).
  Žádný sloupec kontaktu.
- **Kontakt** = řádek `ContentResource` s `TypeId='atlas.contact'`, pole v `Data` (jsonb), rozsah wiki / prostor / soukromý
  (`2026102700_object_envelope.sql`); verze jsou `ObjectChange`.
- **Vazba leží na kontaktu:** `Data->>'directoryId'` = id účtu. „Vlastní kontakt“ (`Features/Contacts/AccountContacts.cs:30–34`
  `OwnContact`) je živý nesoukromý kontakt s tímto `directoryId`. Index `IX_ContentResource_ContactDirectoryId` není unikátní; jeden
  kontakt na účet hlídá aplikace pod zámkem adresáře (`ContactObjectType.cs:114–128`, `ContactDirectory.cs:84–92`).
- **Kdo vazbu zakládá:** úloha `contacts.accounts` (`LinkRun/AccountContactsJob.cs`, `AccountContacts.SweepAsync` `:52–82`) při startu,
  po založení účtu, prvním přihlášení OIDC/Hub, nastavení a reaktivaci. Pro aktivní účet bez kontaktu: jediný kandidát podle e-mailu →
  propojí; žádný kandidát → založí kontakt wiki (jméno, `directoryId`, e-mail účtu, pokud ho nemá jiný kontakt); **jinak čeká na
  správce** (jen shoda jména, víc kandidátů). „Vytvořit účet“ z kontaktu propojí hned (`CreateUserHandler.cs:70`). Kdo smí psát
  v adresáři, smí si přivlastnit kontakt nikoho; cizí vazbu mění jen správce wiki (`ContactObjectType.cs:102–112`).
- **Dvojí „Martin Mudra“** v Knihovně → Lidé jsou dva *kontakty* (adresář čte jen kontakty: `GET /api/objects?type=atlas.contact`,
  `GET /api/skills/people`). Ten, který vlastník vidí jako „účet bez kontaktních údajů“, je téměř jistě vlastní kontakt, který
  úloha založila jen se jménem a `directoryId`: druhý (plný) kontakt v tu chvíli neodpovídal e-mailem (vestavěný účet nemá e-mail,
  `CreateUserHandler.cs:48–56`). Druhá možnost jsou dva účty jednoho člověka (vestavěný + OIDC). Obojí se
  ukáže jako dvojice „stejné jméno“ v Možných duplicitách (`ContactCommands.cs:90–92`). Konkrétní řádky jsem v databázi neověřoval.
- **Sloučení** (`ContactCommands.cs:115–228`) nic neztrácí: cíl převezme chybějící pole včetně `directoryId` a sjednocení e-mailů,
  telefonů a přezdívek, zdroj jde do koše s `mergedInto`, karty tabulí a odkazy stromu se přesměrují, znalosti se přesunou
  (`SkillStore.cs:340–347`), zmínky a strany požadavků se čtou přes `mergedInto`. **Riziko:** mají-li oba kontakty *různé*
  `directoryId`, účet zdroje zůstane bez kontaktu až do příštího běhu úlohy.
- **Klíče dat osoby:** znalosti (`SkillRating`) podle kontaktu; aktivita v doku `GET /api/me/changes[/days]?author=<účet>`;
  Profil › Aktivita `/api/analytics/*` jen pro volajícího; karta › Činnost `GET /api/admin/access-audit?userId=` (jen správce wiki);
  Moje přístupy `GET /api/access/me`; Přístupy karty `GET /api/access/principals/user/{id}?spaceId=` (správce wiki, nebo správce
  prostoru pro svůj prostor bez skupin a přihlášení, `AccessQueryHandler.cs:60–65, 230`); tokeny vlastní `/api/profile/api-tokens`,
  cizí `/api/admin/api-tokens` (karta filtruje v prohlížeči). Autoři verzí stránek a komentářů jsou id účtů.
- **E-mail profilu a kontaktu se nesynchronizují** (`SaveProfileAccountHandler.cs:41–44`; přejmenování účtu správcem kontakt nemění,
  `SaveUserHandler.cs:73`). Deaktivace kontakt nechává i s vazbou (`SaveUserHandler.cs:69–74`); účty se nemažou.
- **Klient** neumí převést id účtu na kontakt: `showContactDetail` bere jen id kontaktu, `User` z `/auth/me` kontakt nenese;
  `DirectoryUser.contactId` má jen seznam Správa wiki → Lidé (`AdministrationUserViewMap.cs:18`).

---

## 2. Úlohy podle rolí (začátek → konec)

Role: **kolega** (kdokoli přihlášený), **člověk sám**, **správce prostoru** (role Admin v prostoru), **správce wiki** (`IsWikiAdmin`
nebo `EffectiveWikiAdmin` ze skupiny Hub). Stejný člověk může být ve více rolích; oddíly se sčítají.

| # | Kdo | Úloha | Začíná | Končí |
|---|---|---|---|---|
| K1 | kolega | Kdo to je (funkce, organizace, fotka) | klik na jméno kdekoli (zmínka, karta, avatar, Ctrl K) | dok osoby, Přehled |
| K2 | kolega | Jak ho zastihnu | totéž | dok: E-mail · Telefon · Kopírovat (první fokus na E-mail, jako dnes) |
| K3 | kolega | Kdo umí X | Ctrl K „Znalosti · téma“ nebo Knihovna → Lidé | dok osoby se „Shodou s dotazem“ |
| K4 | kolega | Co umí tenhle člověk | dok | blok Znalosti v doku; celé → stránka osoby › Znalosti |
| K5 | kolega | Na čem pracoval | dok | blok Aktivita v doku (kalendář + 3 poslední změny); celé → stránka › Aktivita |
| K6 | kolega | Kde se o něm píše | dok | stránka › Výskyty (Použito na, Vazby) |
| K7 | kolega | Ohodnotit / doplnit znalost (externí kontakt, kolegu) | dok › Upravit znalosti | `SkillListEditor` v doku, toast „Zpět“ |
| J1 | já | Můj profil, jak mě vidí ostatní | avatar vlevo dole → Profil (otevře Účet a vzhled) → oddíl Přehled; nebo „Otevřít profil“ v mém doku | moje stránka osoby › Přehled (tatáž, kterou vidí kolega, plus úpravy) |
| J2 | já | Co umím (upravit) | moje stránka › Znalosti | `SkillListEditor` v oddílu |
| J3 | já | Na co mám práva, o co jsem žádal | moje stránka › Přístupy / Žádosti | — |
| J4 | já | Moje tokeny | moje stránka › Tokeny | vytvořit / odvolat |
| J5 | já | Co jsem dělal, co jsem četl | moje stránka › Aktivita / Historie návštěv | — |
| J6 | já | Kdo mi měnil přístupy | moje stránka › Záznam změn | (nové: dnes to člověk nevidí) |
| J7 | já | Heslo, přihlášení, AI, vzhled | moje stránka › Zabezpečení / Předvolby AI / Vzhled | — |
| P1 | správce prostoru | Kdo má přístup do mého prostoru | Nastavení prostoru › Přístupy (beze změny) | řádek osoby → dok |
| P2 | správce prostoru | Co smí tento člověk v mém prostoru | dok nebo stránka osoby | stránka › Přístupy zúžené na jeho prostory (`GET /api/access/principals/user/{id}?spaceId=`, `docs/access-model.md` § 3) |
| P3 | správce prostoru | Přidat/odebrat přístup do prostoru | stránka › Přístupy | dnešní editor grantů prostoru |
| A1 | správce wiki | Najít účet | Správa wiki → Lidé (seznam, filtry, Pozvat) | řádek → dok osoby |
| A2 | správce wiki | Spravovat účet (aktivní, správce wiki, heslo, API) | dok › „Spravovat účet“ nebo Ctrl/prostřední klik na jméno v seznamu | stránka › Účet |
| A3 | správce wiki | Přidat / odebrat přístup, Odebrat vše | stránka › Přístupy | `PrincipalGrantFlow`, revoke-all s reauth (beze změny) |
| A4 | správce wiki | Skupiny, tokeny | stránka › Skupiny / Tokeny | — |
| A5 | správce wiki | Audit: co dělal a co se mu dělo | stránka › Záznam změn (+ Aktivita) | odkaz na celý audit |
| A6 | správce wiki | Deaktivovat účet | stránka › Účet › Deaktivovat | osoba zůstává jako kontakt (§ 5.4) |
| A7 | správce wiki | Vytvořit účet externí osobě | dok nebo stránka externího kontaktu › „Vytvořit účet“ | `InviteAccountWizard` (beze změny) |
| A8 | správce wiki | Sloučit dva kontakty jednoho člověka | Knihovna → Lidé › Možné duplicity | `ContactDuplicates` (beze změny) |

Každá úloha začíná buď **kliknutím na člověka** (→ dok), nebo v **seznamu** (Knihovna → Lidé, Správa wiki → Lidé, Přístupy prostoru →
také dok). Do stránky osoby se vždy jde z doku nebo z vlastního avataru — nikdy ne „bokem“.

---

## 3. Model

### 3.1 Jedna osoba

```
            Osoba  ─────────────────────────────────────────────────────────
            │ klíč: Contact.Id                                              │
            │                                                                │
  Kontakt (vždy)                               Účet (volitelně, 0..1)        │
  jméno, funkce, organizace, oddělení,         přihlášení, zdroj (builtin/   │
  e-maily, telefony, fotka, přezdívky          externí/propojený), aktivní,  │
  znalosti (SkillRating)                       správce wiki (vlastní/Hub),   │
  výskyty (zmínky, vizitky, strany požadavků)  skupiny, granty, tokeny,      │
                                               změny obsahu, audit           │
            └────────────────────────────────────────────────────────────────
```

- **Interní osoba** = kontakt s účtem (`ContactData.directoryId` = id účtu). **Externí osoba** = kontakt bez účtu.
- Každý aktivní účet má **právě jeden vlastní kontakt** (§ 5). Dnes to platí „většinou“ (úloha `contacts.accounts` nechá nejistou
  shodu čekat); nově platí vždy, takže id účtu je vždy převoditelné na kontakt.
- Vše, co se o osobě ukazuje, se adresuje kontaktem. Data účtu (aktivita, přístupy, tokeny) se čtou přes `directoryId`, jako dnes
  `ContentDetail.vue` předává `person` do `PersonActivity`.

### 3.2 Dok, stránka, oddíl

| Pojem | Co to je | Komponenta |
|---|---|---|
| **Dok osoby** | Rychlý pohled vedle obsahu, odkudkoli. Nezakrývá práci, zavře se Esc. Odpovídá na K1–K5 a dává zkratky do stránky. | `WorkspaceSidePanel` přes `showContactDetail` (beze změny mechanismu) |
| **Stránka osoby** | Všechno o člověku, v oddílech. Cíl, ne mezikrok: odsud se nikam „zpátky do doku“ nechodí. | SettingsShell se sekční navigací, jako dnes Profil (`ProfilePage.vue`) a Správa wiki; obsah oddílu `SettingsPage` + `SettingsSection` |
| **Oddíl** | Jedna otázka o člověku (Přehled, Znalosti, Aktivita, Přístupy…). Má vlastní adresu `#/people/<kontakt>/<oddíl>`. | položka sekční navigace SettingsShell |
| **Záložka** | Jen uvnitř doku (Přehled · Aktivita · Výskyty · Diskuse) a uvnitř oddílu, kde jsou dva pohledy na totéž (Přístupy: Výsledné · Přímé). | dock tabs / `SettingsTabs` |

Proč stránka v SettingsShell a ne „stránka se sekcemi“ (`#/gallery/layouts`): oddíly osoby jsou samostatné úlohy s vlastními
formuláři a koncepty (Účet má SaveBar a reauth, Tokeny vlastní seznam, Přístupy `PrincipalGrantFlow`). Přesně to už dělá Profil
i karta účtu — sjednocujeme dvě existující SettingsShell plochy do jedné, nevzniká nový layout. Navigace oddílů je ta z galerie
`#/gallery/settings/networks`.

### 3.3 Oddíly stránky osoby podle role

✔ = vidí a smí měnit, 👁 = vidí, — = nevidí. Externí kontakt má jen oddíly bez účtu (první blok).

| Skupina | Oddíl | Obsah | Kolega | Já | Správce prostoru | Správce wiki | Dnes leží v |
|---|---|---|---|---|---|---|---|
| **Osoba** | **Přehled** | `ContactCard` (úprava podle `canEdit`), E-mail · Telefon · Kopírovat, krátce Znalosti, Aktivita a (správci) stav účtu | 👁 (✔ dle práv adresáře) | ✔ | 👁 | ✔ | dok › Přehled |
| | **Znalosti** | `SkillBars` + seznam záznamů; `SkillListEditor` | 👁 + hodnotit (jako dnes v doku) | ✔ | 👁 | 👁 | dok |
| | **Aktivita** | Změny stránek a tabulí: kalendář roku (`ActivityHeatmap`), filtr prostoru, seznam (`ChangeRow`); server filtruje podle čtenáře | 👁 | 👁 + „Nejčtenější stránky“ (dnes v `ProfileActivity`) | 👁 | 👁 | dok `PersonActivity`, Profil `ProfileActivity` |
| | **Výskyty** | Použito na (`UsagePanel`), Vazby (`ObjectRelations`), Diskuse o osobě (`CommentThread`); dole „Změny karty“ — kdo kdy upravil kontakt (`ObjectChange`, server je už ukládá; dnešní prázdná záložka Historie) | 👁 | 👁 | 👁 | 👁 | záložky doku |
| **Přístup** (jen s účtem) | **Přístupy** | Výsledné přístupy a odkud (`PrincipalAccess`), Přidat přístup, Odebrat vše… | — | 👁 (`MyAccess`, Hub stav) | ✔ jen jeho prostory (`?spaceId=`) | ✔ | karta › Přístupy, Profil › Moje přístupy |
| | **Skupiny** | Členství, původ (ruční / Hub) | — | 👁 | — | ✔ | karta › Skupiny |
| | **Žádosti** | Moje žádosti o přístup | — | ✔ | — | — | Profil › Moje žádosti |
| | **Tokeny** | Osobní API a MCP tokeny | — | ✔ | — | ✔ odvolat | karta › Tokeny, Profil › API a MCP |
| **Účet** (jen s účtem) | **Účet** | Uživatelské jméno, zdroj, aktivní, Správce wiki (vlastní přepínač + „Ze skupiny …“ z `EffectiveWikiAdmin`), úroveň API a MCP, výjimky a kvóty AI, reset hesla, Deaktivovat (vše dnešní `AccountDetail`) | — | 👁 (jméno a e-mail se mění v Přehledu na kontaktu) | — | ✔ | karta › Účet, Profil › Účet a vzhled |
| | **Záznam změn** | Audit přístupů a účtu, kde je osoba aktérem nebo předmětem (`AuditActivityPanel`) | — | 👁 (nové, jen záznamy, kde je předmětem) | — | 👁 | karta › Činnost |
| **Jen já** | Zabezpečení · Předvolby AI · Vzhled · Historie návštěv | beze změny z Profilu | — | ✔ | — | — | Profil |

Pravidla:

- **Oddíl, který role nevidí, v navigaci není** (nezobrazuje se zamčený). Navigace je tedy pro kolegu krátká: Přehled · Znalosti ·
  Aktivita · Výskyty.
- **Správce wiki prohlížející sám sebe** vidí sjednocení „já“ a „správce wiki“; ruční Správce wiki přepínač na sobě nemění (dnešní
  ochrana, `AccountDetail.vue`).
- **Správce prostoru** nevidí účet, skupiny ani tokeny cizího člověka; v Přístupech jen řádky svých prostorů (to už server
  vynucuje). Zda má vidět i „Záznam změn“ zúžený na svůj prostor, je otevřená otázka (§ 9).
- **Názvy:** „Aktivita“ = práce v obsahu. „Záznam změn“ = audit (dnešní „Činnost“ karty). Slovo „Činnost“ jako název oddílu zmizí;
  zůstává jen jako název skupiny v navigaci Profilu, a i ta se mění na skupinu „Osoba“.

### 3.4 Dok osoby

Dok zůstává jeden pro všechny (koncept „Person dock“ v `docs/ux-concepts.md`), mění se jen jeho záložky a pata:

- **Záložky:** Přehled · Aktivita · Výskyty · Diskuse. Dnešní Historie (prázdná zástupná plocha pro kontakt) odpadá; Vazby
  a Použito na se spojují do Výskytů (oba odpovídají na „kde se o něm mluví“). Ostatní objekty (stránka, tabule) si své záložky
  `boardDetailTabs` nechávají — osoba má vlastní sadu, protože její „historie“ je aktivita, ne verze objektu.
- **Přehled:** karta kontaktu → E-mail · Telefon · Kopírovat → Shoda s dotazem (jen ze hledání) → Znalosti (pruhy, „Upravit znalosti“)
  → Aktivita v jednom řádku (souhrn roku a 3 poslední změny) → správci wiki dvě řádky účtu (stav, Správce wiki a jeho původ,
  poslední přihlášení). Seznam prostorů a skupin z `PersonAccount.vue` z doku odchází na stránku (Přístupy) — dok neukazuje
  zkrácenou kopii oddílu, který má kompletní místo.
- **Pata doku (pevná), nejvýš dvě tlačítka:** „Otevřít profil“ (→ stránka › Přehled) a podle role čtenáře jedno „Spravovat“:
  správce wiki „Spravovat účet“ (→ oddíl Účet), správce prostoru, který osobu otevřel z Nastavení prostoru, „Přístup v prostoru“
  (→ oddíl Přístupy zúžený na ten prostor). Externí osobě správce wiki „Vytvořit účet“. Dnešní tři tlačítka „Otevřít kartu /
  Přidat přístup / Účet a heslo“ (`PersonAccount.vue:121–123`) se slévají do jednoho.
- Každý blok Přehledu má v nadpisu odkaz „Vše →“ do svého oddílu stránky (Znalosti, Aktivita, Přístupy).

### 3.5 Přechody (jeden každým směrem)

```
 klik na osobu kdekoli ──► DOK OSOBY ──„Otevřít profil“──► STRÁNKA OSOBY › Přehled
                              │                              ▲  ▲
                              └─„Spravovat účet“ (správce)───┘  │
                                                                │
 avatar → Profil ───────────────────────────────────────────────┘ (moje stránka)
 Správa wiki → Lidé: klik = dok; Ctrl/prostřední klik nebo Enter na odkazu = stránka › Účet v nové kartě
 stránka osoby → zpět: šipka zpět rail (settingsPlaces.ts) vede tam, odkud jste přišli (Knihovna → Lidé, Správa wiki → Lidé, stránka)
```

Stránka osoby nemá „otevřít v doku“. Když na stránce osoby kliknete na jinou osobu (člen skupiny, autor změny), otevře se dok té
druhé osoby vedle stránky — stejně jako všude.

---

## 4. Vstupní body

Pravidlo: **prostý klik na osobu = dok osoby. Vždy, všude.** Ctrl/prostřední klik na odkaz se jménem otevře stránku osoby v nové
kartě (odkaz má skutečné `href`). Výjimky jsou jen tam, kde klik už znamená něco jiného (avatar spolupracovníka skáče na jeho kurzor,
zmínka v editoru při psaní otevírá úpravu čipu) — tam osobu otevře druhá, viditelná cesta.

Nové API klienta: `showPersonDetail({ contactId } | { accountId })` vedle dnešního `showContactDetail`; id účtu převede na vlastní
kontakt (`User` z `/auth/me` dostane `contactId`, ostatní přes `GET /api/people/by-account/{id}`). Nic jiného se nepřidává.

| Místo | Dnes (soubor) | Návrh |
|---|---|---|
| Ctrl K: Znalosti · téma, osoby, vizitky na stránkách | dok (`App.vue:3962–3989`); kontakt jen s účtem bez `objectId` se otevře jako stránka (`App.vue:3980`) | dok; účet → jeho kontakt |
| `#/library/people?contact=<id>` | dok (`App.vue:2613`) | beze změny; nově i `#/people/<id>` = stránka |
| Zmínka v textu (čtení) | čtecí karta (popover), pata vede do adresáře → dok (`Atlas.Markdown/src/plugins/contacts/runtime.ts:303, 184`) | pata „Otevřít“ = dok přímo (bez cesty přes Knihovnu); čtecí karta zůstává jako náhled |
| Zmínka v textu (psaní) | úprava čipu (`runtime.ts:300`) | beze změny (P1); dok přes „Otevřít“ v liště čipu |
| Vizitka kontaktu na stránce | čtecí karta (`runtime.ts:533`) | totéž jako zmínka |
| Karta kontaktu na tabuli | dok (`BoardCanvas.vue:1041`) | beze změny |
| Karta „Lidé“ na tabuli (odkazy) | **klik nedělá nic** (`BoardLinks.vue:135` → `App.vue:5026` zná jen tabuli) | dok (oprava v 5.3.x) |
| Uzel stromu, řádek Obsahu prostoru | dok (`App.vue:2202`, `SpacePageList.vue:176`) | beze změny |
| Knihovna → Lidé, výsledky podle tématu | dok se Shodou (`ContactDirectory.vue:91`) | beze změny |
| Knihovna → Lidé, řádek adresáře | tělo = úprava na místě, ikona = dok (`:323, :326`) | řádek = dok; úprava F2 / menu „Upravit“ / v doku |
| Dok tématu, lidé | dok (`TopicDock.vue:121`) | beze změny |
| Správa wiki → Lidé, jméno | dok přes `?osoba=`, bez kontaktu karta (`AccountsPage.vue:263–275`) | dok vždy; Ctrl-klik = stránka › Účet |
| Skupina › členové („Karta“) | karta účtu (`GroupDetail.vue:301`) | jméno = dok; „Karta“ odpadá |
| Tokeny (správce), řádek uživatele | karta › Tokeny (`ApiTokenList.vue:50`) | dok |
| Řádky přístupů (centrum přístupů, druhy přístupu) | karta účtu (`AccessEntryRow.vue:80`, `AccessKindPage.vue:75`) | dok |
| Nastavení prostoru › Přístupy, osoba | `ScopedPrincipalPage` `…/people/<účet>` (`SpaceAccessView.vue:77`) | dok s „Přístup v prostoru“; `ScopedPrincipalPage` se stává oddílem Přístupy stránky osoby zúženým na prostor |
| Dialog přístupu ke stránce | nic (`sharing/PageAccessPanel.vue:156`) | dok |
| Autor komentáře | nic (`CommentThread.vue:220`) | avatar a jméno = dok |
| Historie stránky, autor verze | nic (`HistoryVersionBody.vue:33`, `PageHistoryPanel.vue:339`) | avatar = dok (tlačítko verze dál vybírá verzi) |
| Co se změnilo | avatar je uvnitř odkazu na stránku (`ChangeRow.vue:31`) | beze změny (řádek = stránka) |
| Čtenost, nejčastější autoři | nic (`PageReadership.vue:124`, `ProfileActivity.vue:167`) | jméno = dok |
| Oznámení, aktér | řádek otevře cíl (`NotificationInbox.vue:140`) | beze změny (řádek je jedna akce); jméno aktéra bez odkazu |
| „Smazal“ v koších, schvalování konceptu, žádosti o přístup | text (`PageOrganizationPanel.vue:209`, `SpaceDraftApproval.vue:299`, `AccessRequestList.vue:78`) | jméno = dok |
| Spolupracovníci (avatary v liště) | skok na kurzor (`CollaboratorAvatars.vue:37`) | beze změny; menu avataru „Zobrazit osobu“ = dok |
| Strana požadavku (Kdo), Na co čekáme | editor strany (`requirementLineWidgets.ts:263`), záhlaví strany (`WaitingList.vue:68`) | beze změny při psaní; záhlaví strany v Na co čekáme = dok |
| Vlastní avatar (rail) | Profil `#/profile/account` (`App.vue:4772`) | beze změny: tlačítko „Profil a vzhled“ otevře Účet a vzhled, jak slibuje; Přehled moji osoby je oddíl téže stránky (`#/profile/overview`, i z „Otevřít profil“ v doku) |
| Kontakty v panelu stránky | jen `mailto` (`PageContactsCard.vue:61`) | jméno = dok |
| Prostor › Kontakty (katalog, export) | nic, odkaz do adresáře bez id kontaktu (`ContactOverview.vue:167`) | jméno = dok |
| Správa wiki → Žádosti, Přehled (dlaždice), Profil › API a MCP (správce) | text, resp. karta účtu | jméno = dok; dlaždice dál vedou do seznamů |
| Čtecí karta zmínky: „Upravit znalosti“ a „Otevřít v adresáři“ | první otevře dok, druhé odejde do Knihovny (`readerPopover.ts`, `contactLinking.ts`) | obě otevřou dok (jedna cesta, bez odchodu ze stránky) |

Kde je avatar uvnitř většího odkazu (řádek změny, oznámení), dostane vlastní cíl jen tehdy, když řádek nese i jméno osoby jako
samostatný prvek; jinak by klik na řádek měl dvě různé odpovědi podle toho, kam přesně padl.

---

## 4a. Scénáře (5.3.2)

Pravidlo vlastníka: **uživatel vždy vidí to, co od místa, odkud přišel, čeká.** Z administrace správu, ze správy prostoru
přístup v prostoru, z vyhledávání osobu. Každý řádek je jedno místo × jedna role. „Dok“ je dok osoby (`WorkspaceSidePanel`,
záložky Přehled · Aktivita · Výskyty · Diskuse, pata Otevřít profil / Spravovat účet), „stránka“ je stránka osoby
(`#/people/<kontakt>/<oddíl>`, plocha nastavení jako Profil a Správa wiki: oddíly v railu, rail vede zpět, odkud čtenář přišel).

| # | Odkud (role, záměr) | Co uživatel čeká | Co Atlas ukáže | Jak se vrátí | Co tam záměrně není a proč |
|---|---|---|---|---|---|
| S1 | Správa wiki → Lidé, klik na jméno (správce wiki, spravuje účet) | člověka a cestu ke správě | dok nad seznamem: karta, znalosti, krátce aktivita a stav účtu (role i ze skupiny Hub), pata **Spravovat účet** → stránka › Účet (role, aktivní, API, AI, heslo) | Esc zavře dok, fokus zpět na jméno; ze stránky rail „Zpět do správy wiki“ | seznam prostorů a skupin v doku: mají úplné místo na stránce (Přístupy, Skupiny) |
| S2 | Správa wiki → Lidé, Ctrl/prostřední klik na jméno | účet v nové kartě | stránka › Účet v nové kartě | zavřít kartu | — |
| S3 | Správa wiki → Lidé (správce wiki, chce jen vědět, kdo to je) | kdo to je, jak ho zastihnout | týž dok (S1), fokus na E-mail | Esc | — |
| S4 | Nastavení prostoru → Přístupy → osoba (správce prostoru) | co ten člověk smí v **mém** prostoru | `ScopedPrincipalPage` v nastavení prostoru: přístupy osoby jen v tomto prostoru, změna úrovně | odkaz zpět na Přístupy prostoru | přístupy jinde, skupiny, tokeny, účet: správce prostoru je nespravuje (server je ani nevydá) |
| S5 | Stránka osoby, oddíl Přístupy (správce prostoru, ne správce wiki) | kde tomu člověku mohu měnit přístup | seznam spravovaných prostorů, každý odkaz do S4 | rail zpět | přístupy mimo spravované prostory |
| S6 | Ctrl K podle jména (kdokoli) | ta osoba | výsledek „Osoby“ → dok, fokus na E-mail | Esc zavře dok, stránka zůstane | — |
| S7 | Ctrl K podle tématu („Znalosti · téma“) | kdo to umí | dok se **Shodou s dotazem** a úrovní | Esc | — |
| S8 | Knihovna → Lidé, adresář (kdokoli) | otevřít osobu | klik na řádek → dok; F2 nebo menu „Upravit“ upraví kartu na místě | Esc | úprava na prostý klik (dvojí význam kliku) |
| S9 | Knihovna → Lidé, výsledky podle tématu | kdo umí téma | řádek → dok se Shodou s dotazem | Esc | — |
| S10 | Zmínka nebo vizitka ve stránce, čtenář | kdo to je, rychle | čtecí karta u textu (náhled), „Otevřít osobu“ → dok vedle stránky se záložkami osoby (Ctrl+klik: stránka osoby v nové kartě) | Esc zavře kartu / dok | odchod ze stránky (dřív „Otevřít v adresáři“ odcházelo do Knihovny) |
| S11 | Zmínka ve stránce, pisatel | upravit, koho zmiňuji | úprava kontaktu na místě (P1, beze změny): karta kontaktu, znalosti, „Upravit znalosti“ | Esc | dok na prostý klik: pisatel upravuje; osobu otevře v režimu čtení (S10) |
| S12 | Karta kontaktu na tabuli; karta „Lidé“ na tabuli | ta osoba | dok vedle tabule | Esc | — |
| S13 | Autor komentáře | kdo to napsal | jméno/avatar → dok | Esc | — |
| S14 | Autor verze v historii stránky | kdo to změnil | jméno autora v hlavičce vybrané verze (a podíly autorů u verze více lidí) → dok; historie se zavře, aby byl dok vidět | Esc | odkaz uvnitř tlačítka verze v seznamu: klik na řádek vybírá verzi |
| S15 | Avatar spolupracovníka v liště (přítomnost) | kde právě je | skok na jeho kurzor (beze změny) | — | dok: avatar přítomnosti znamená „kde je“, osobu otevře jeho komentář nebo verze |
| S16 | Řádek „Co se změnilo“ | tu změnu | stránku (řádek je jedna akce) | zpět v prohlížeči | dok z avataru uvnitř řádku: dva různé cíle v jednom řádku |
| S17 | Správa wiki → Žádosti, žadatel; skupina › člen; API tokeny › vlastník | kdo to je | jméno → dok (u správce wiki s „Spravovat účet“) | Esc | — |
| S18 | Vlastní avatar vlevo dole / Profil | já, jak mě vidí ostatní, a moje nastavení | Profil = moje stránka osoby; tlačítko „Profil a vzhled“ ji otevře na **Účtu a vzhledu**, jak slibuje, „Otevřít profil“ z mého doku na **Přehledu**; oddíly Osoba · Přístup · Účet a navíc jen moje (Zabezpečení, AI, Vzhled, Historie návštěv, Moje žádosti, Záznam změn) | rail „Zpět…“ | správa vlastního účtu správcem (role, API, AI): ta je na stránce osoby (S20) |
| S19 | Staré odkazy `#/settings/people/accounts/<id>[/tab]`, `#/people/account/<id>`, `#/profile/<tab>`, holé `#/profile` | to, co odkaz dřív otevíral | stránka osoby s oddílem bývalé záložky (Činnost → Záznam změn); `#/profile/<tab>` beze změny, holé `#/profile` → Přehled | rail zpět | — |
| S20 | Odkaz pro MCP `…/accounts/<já>/account?oddil=api` (správce wiki o sobě) | nastavit si úroveň API | stránka osoby › Účet, posunutá na „API a MCP“ (vlastní účet správce zůstává na stránce osoby, Profil tyto volby nemá) | rail zpět | — |
| S21 | Telefon (≤ 760 px), kterýkoli vstup | totéž v jednom sloupci | dok přes celou obrazovku s pevnou patou; stránka osoby: oddíly jako nabídka, jméno v hlavičce | ✕ / zpět | souběžný pohled vedle obsahu (není místo) |

Kritické scénáře mají testy: S1/S20 (`people/personRoute.test.ts`, `PersonPage.test.ts` správce wiki), S4/S5 (`PersonPage.test.ts`
správce prostoru), S6/S7 (`App.test.ts` Ctrl K → dok), S19 (`settingsRoutes.test.ts`, `personRoute.test.ts`, `AppProfile.test.ts`).

---

## 5. Datové důsledky

Model stojí na tom, co už je: vazba `directoryId` na kontaktu, úloha `contacts.accounts`, Možné duplicity a sloučení. Nová tabulka
ani sloupec nevznikají.

### 5.1 Invariant „aktivní účet má vlastní kontakt“

- **Změna pravidla úlohy `contacts.accounts`** (`AccountContacts.SweepAsync`): jediný kandidát podle e-mailu → propojit (beze změny);
  jinak → **založit vlastní kontakt hned** (dnes jen při žádném kandidátovi). Kandidát podle jména, který dnes čeká na správce, se tím
  stane dvojicí „stejné jméno“ v Možných duplicitách; správce ji sloučí jako každou jinou (cíl převezme `directoryId`, nic se
  neztratí). Blok „Propojit účty s kontakty“ v `ContactDuplicates.vue` se tím slévá s dvojicemi duplicit — jedna fronta místo dvou.
- **Na vyžádání:** `GET /api/people/by-account/{id}` pro účet, který kontakt ještě nemá (okno mezi založením účtu a během úlohy),
  provede totéž zajištění pro ten jeden účet pod zámkem adresáře. Idempotentní, stejný kód jako úloha.
- **Sloučení dvou kontaktů s různým `directoryId`** (dva účty jednoho člověka): dnes cíl ponechá svůj a účet zdroje osiří.
  Nově to sloučení odmítne s vysvětlením („Oba kontakty patří různým účtům …“) — dva účty jednoho člověka jsou otázka účtů
  (deaktivovat jeden), ne kontaktů. Zda Atlas má umět sloučit i dva účty, je otevřená otázka (§ 9).
- Neaktivní účet si kontakt nechává (beze změny); externí kontakt bez účtu zůstává externím.
- **Do koše** kontakt aktivního účtu přesune jen správce wiki (403 `account_contact`): úloha by místo něj založila prázdný a tento by
  nešel obnovit. Úklid koše ho nebere, ani když ho nikdo neuvádí. Externí kontakt a kontakt neaktivního účtu smaže jako dosud každý, kdo píše do wiki.

### 5.2 Jméno a e-mail

- **E-mail:** `UserAccount.Email` se přidá do e-mailů vlastního kontaktu, když tam ještě není a nepatří jinému kontaktu (pravidlo,
  které už úloha používá při zakládání, `AccountContacts.cs:88–98`). Pole „Contact email“ v profilu zmizí; sloupec zůstává (revize,
  zálohy, starší klienti), jen ho UI přestane psát. Žádná data se nemažou.
- **Jméno:** jméno osoby je jméno kontaktu. Uložení jména vlastního kontaktu (kýmkoli, kdo smí kontakt upravit) zapíše ve stejné
  transakci i `UserAccount.DisplayName` (revize účtu triggerem jako dnes); úprava jména účtu správcem (`SaveUserHandler`) zapíše i
  kontakt. Tím zmizí dvojí „jak se jmenuje“. Jméno účtu z OIDC, které se při přihlášení přepisuje, je otevřená otázka (§ 9).

### 5.3 Migrace (podle `docs/background-jobs.md`)

- **FluentMigrator migrace** jen zařadí `JobRun` úlohy `contacts.accounts` (už existuje, je idempotentní přestavbou ze současného
  stavu a zůstává v produktu; správce ji může spustit z Úloh). Žádná změna schématu.
- **Úloha** v jednom běhu: zajistí vlastní kontakt každému aktivnímu účtu (nové pravidlo § 5.1) a doplní e-mail účtu do kontaktu
  (§ 5.2), po dávkách s checkpointem. Kód čte obě podoby: účet bez kontaktu (do konce úlohy) otevře dok jen jménem účtu s poznámkou
  „Kontakt se zakládá“.
- **Server test** nad existujícími řádky: účet s jediným e-mailovým kandidátem, účet s kandidátem jen podle jména (5.2 nechávala
  čekat → nyní vlastní kontakt + dvojice duplicit), účet s e-mailem, který už má jiný kontakt (nepřidá), neaktivní účet (nic);
  druhý běh nic nemění. Data z 5.2/5.3 zůstávají: nic se nemaže ani nepřepisuje, jen přidává.

### 5.4 Deaktivace

Deaktivace účtu nemění kontakt (beze změny). Účet deaktivovaný dřív, než dostal kontakt, ho dostane, když osobu někdo otevře
(`GET /api/people/by-account/{id}`): převezme jediný nikomu nepatřící kontakt se svou adresou nebo jménem, jinak založí vlastní, takže jeho karta účtu zůstane dosažitelná jako v 5.3.1. Stránka osoby deaktivovaného člověka ukazuje kontakt, znalosti a aktivitu, oddíly
účtu správci wiki se stavem „Neaktivní“ a „Aktivovat“. Kolega vidí u jména štítek „Neaktivní účet“, aby nepsal do prázdna.

---

## 6. Náčrty

### 6.1 Dok osoby, 1280 px (dok ~380 px vedle článku)

```
┌──────────────────────────────── článek ───────────────────────┐┌─ Přehled · Aktivita · Výskyty · Diskuse ─ ✕ ┐
│                                                               ││ (JN)  Jana Nováková                         │
│  … text stránky, zmínka @Jana Nováková …                      ││       Vedoucí provozu · Example s.r.o.      │
│                                                               ││ [E-mail] [Telefon] [Kopírovat e-mail]       │
│                                                               ││─────────────────────────────────────────────│
│                                                               ││ Shoda s dotazem: Zálohy · ●●●●○ (jen hledání)│
│                                                               ││ Znalosti                            Vše →   │
│                                                               ││  Provoz ████████ 6   Produkty ███ 2         │
│                                                               ││  [Upravit znalosti]                         │
│                                                               ││ Aktivita                            Vše →   │
│                                                               ││  142 změn za rok · naposledy včera · Ops    │
│                                                               ││  ▪ Nasazení KBN · před 1 dnem               │
│                                                               ││  ▪ Zálohy · před 3 dny                      │
│                                                               ││ Účet (jen správce wiki)                     │
│                                                               ││  jnovakova · Hub · Aktivní · Správce wiki   │
│                                                               ││  ze skupiny Global-Admin · přihl. 30. 11.   │
│                                                               ││─────────────────────────────────────────────│
│                                                               ││ [Otevřít profil]   [Spravovat účet]         │
└───────────────────────────────────────────────────────────────┘└─────────────────────────────────────────────┘
```

### 6.2 Stránka osoby, 1280 px (kolega)

```
┌ rail ──────────────┐┌──────────────────────────────── --atlas-page-max ───────────────────────────────┐
│ ← Knihovna · Lidé  ││ (JN) Jana Nováková                                                            │
│                    ││      Vedoucí provozu · Example s.r.o. · [E-mail] [Telefon]                    │
│ OSOBA              ││───────────────────────────────────────────────────────────────────────────────│
│ ▸ Přehled          ││ Znalosti                                                                      │
│   Znalosti         ││  Provoz a infrastruktura                                                      │
│   Aktivita         ││   Zálohy ●●●●○  · PostgreSQL ●●●○○ · Kubernetes (úroveň neuvedena)            │
│   Výskyty          ││  Produkty a systémy                                                           │
│                    ││   KBN ●●●●● …                                     [Ohodnotit]                 │
│                    ││                                                                               │
└────────────────────┘└───────────────────────────────────────────────────────────────────────────────┘
```

Správce wiki vidí v railu navíc:

```
│ OSOBA              │
│   Přehled          │
│   Znalosti         │
│   Aktivita         │
│   Výskyty          │
│ PŘÍSTUP            │
│ ▸ Přístupy    12   │   ┌ hlavička oddílu: [Přidat přístup] [Odebrat vše…] ───────────────┐
│   Skupiny      3   │   │ Výsledné · Přímé                                                │
│   Tokeny       2   │   │ Ops        Zápis   přímo                                        │
│ ÚČET               │   │ Engineering Čtení  ze skupiny Vývoj                             │
│   Účet             │   │ …                                                               │
│   Záznam změn      │   └─────────────────────────────────────────────────────────────────┘
```

Moje stránka (Profil) přidá skupinu **JEN JÁ** (Zabezpečení, Předvolby AI, Vzhled, Historie návštěv) a v Přístupu Žádosti; rail
říká „← zpět do wiki“ jako dnes.

### 6.3 Telefon (≤ 760 px)

```
Dok = celá obrazovka            Stránka osoby                 Oddíl
┌──────────────────────┐       ┌──────────────────────┐      ┌──────────────────────┐
│ ✕  Jana Nováková     │       │ ← Lidé               │      │ ← Jana Nováková      │
│ Přehled Aktivita …   │       │ (JN) Jana Nováková   │      │ Znalosti             │
│ (JN) Vedoucí provozu │       │ Vedoucí provozu      │      │ Zálohy ●●●●○         │
│ [E-mail] [Telefon]   │       │ [E-mail] [Telefon]   │      │ PostgreSQL ●●●○○     │
│ Znalosti      Vše →  │       │ ─────────────────    │      │ …                    │
│ Aktivita      Vše →  │       │ Přehled            › │      │                      │
│ …                    │       │ Znalosti           › │      │                      │
│ ──────────────────── │       │ Aktivita           › │      │                      │
│ [Otevřít profil]     │       │ Výskyty            › │      │                      │
└──────────────────────┘       └──────────────────────┘      └──────────────────────┘
```

Na telefonu je rail seznamem oddílů (jako dnešní Profil a Správa wiki na telefonu), oddíl se otevře přes celou šířku se šipkou zpět.

---

## 7. Co se mění oproti dnešku

| Dnes | Návrh |
|---|---|
| Karta účtu `#/settings/people/accounts/<id>[/tab]` (`PersonCard.vue`) | Stránka osoby › oddíly Přístupy, Skupiny, Tokeny, Účet, Záznam změn. Stará adresa přesměruje na `#/people/<kontakt>/<oddíl>`. Komponenty oddílů (`AccountDetail`, `ApiTokensPanel`, `AuditActivityPanel`, `PrincipalAccessEditor`) zůstávají, mění se jen jejich hostitel. |
| Profil `#/profile/<section>` (`ProfilePage.vue`) | Moje stránka osoby. Adresa zůstává (alias), oddíly Moje přístupy, API a MCP, Aktivita se stávají společnými oddíly; Účet a vzhled ztratí jméno a „Contact email“ (jsou na kontaktu, Přehled). |
| Dok: Přehled · Vazby · Použito na · Historie · Diskuse | Přehled · Aktivita · Výskyty · Diskuse; pata Otevřít profil / Spravovat účet. |
| `PersonAccount.vue` v doku (stav, skupiny, prostory, 3 tlačítka) | Dvě řádky stavu účtu + „Spravovat účet“. Seznam prostorů a skupin je na stránce. |
| Knihovna → Lidé: klik na jméno = úprava na místě, ikona = dok | Klik na řádek (jméno) = dok osoby; úprava pole na místě zůstává, ale až z karty v doku / na Přehledu nebo přes F2 a menu „Upravit“ na řádku (koncept „List of items“: F2 upravuje řádek). Ikona osoby odpadá. |
| `PersonActivity` (dok) a `ProfileActivity` (Profil) | Jedna komponenta oddílu Aktivita s volitelným blokem „Nejčtenější stránky“ pro vlastní stránku; dok ukazuje její souhrnný řádek. |
| „Činnost“ (audit) jen správci wiki | Oddíl „Záznam změn“; člověk vidí záznamy, kde je předmětem. |
| Účet, jehož kontakt čeká na správce (shoda jen podle jména), není v adresáři ani v doku; dva kontakty jednoho člověka („Martin Mudra“ dvakrát) | Účet má vlastní kontakt vždy (§ 5.1); dvojici řeší jedna fronta Možných duplicit a sloučení, které nic neztrácí. |
| `UserAccount.Email` v profilu | Přenese se do vlastního kontaktu; pole v profilu zmizí. |

Odstraňuje se: `PersonCard.vue` jako samostatná stránka (obsah se rozloží do oddílů), dvojice „Otevřít kartu / Účet a heslo“
v doku, prázdná záložka Historie u osoby, ikona „otevřít osobu“ v řádku adresáře, pole „Contact email“ v profilu.

---

## 8. Fáze

### 8.1 Záplata 5.3.x (bez datové změny, malá)

Cíl: vrátit ztracené a přestat mást, nic nového nestavět.

1. **Správa wiki → Lidé otevírá dok** (chování 5.3.1 zůstává; zamítnutá změna z `claude/people-admin-ux-d9e59d` se nevydává).
   Účet, jehož kontakt čeká na správce, vede dál na kartu, dokud § 5.1 nezajistí kontakt každému účtu.
2. **Původ správce wiki ze skupiny Hub** (serverová část `7b1147eb7`/`5e3e2afe6`, na `hotfix/5.3.1` jako `bcc6bc314`/`233cf87d3`: `WikiAdminGroups`, `IsHubWikiAdmin` v seznamu,
   filtru a počtech, „Ze skupiny …“ u přepínače). Je to oprava zobrazení nezávislá na zamítnutém kliknutí; převzít cherry-pickem
   jen tyto části.
3. **Dok správci ukáže jedno „Spravovat účet“** místo tří tlačítek (`PersonAccount.vue`), odkaz na kartu.
4. **Záložka Historie u osoby zmizí** (prázdná zástupná plocha).
5. **Karta „Lidé“ na tabuli otevře dok** (`BoardLinks.vue:135` dnes emituje `atlas.contact`, který `App.vue:5026` zahodí).

Žádná migrace, žádné nové adresy. Test: `peopleSettings.test.ts`, `PersonAccount.test.ts`, guard testy Hub, test odkazů tabule.

### 8.2 Atlas 5.4

1. **Vlastní kontakt pro každý účet** (§ 5): nové pravidlo úlohy `contacts.accounts`, migrace ji zařadí; přenos `UserAccount.Email`;
   synchronizace jména; `GET /api/people/by-account/{id}`, `contactId` v `/auth/me`, `showPersonDetail`. Server test nad
   existujícími řádky včetně druhého běhu bez změn.
2. **Každé jméno osoby otevírá dok** (§ 4): komentáře, historie, přístupy, skupiny, tokeny, koše, žádosti.
3. **Stránka osoby** `#/people/<kontakt>/<oddíl>` v SettingsShell: oddíly Osoba (Přehled, Znalosti, Aktivita, Výskyty).
4. **Oddíly účtu** na stránce osoby (Přístupy, Skupiny, Tokeny, Účet, Záznam změn) z dnešních komponent karty; přesměrování
   `#/settings/people/accounts/<id>`; Správa wiki → Lidé „Spravovat účet“ vede sem.
5. **Profil = moje stránka osoby** (alias `#/profile/<oddíl>`), přesun jména a e-mailu na kontakt, „Záznam změn“ pro sebe.
6. **Dok osoby**: nové záložky a pata, odkazy „Vše →“.
7. **Knihovna → Lidé**: klik na řádek = dok, úprava F2/menu.
8. **Galerie a dokumenty:** příklad stránky osoby ve třech rolích (kolega, já, správce wiki) a dok s patou; `docs/ux-concepts.md` řádky (§ 10).

Kroky 2–5 závisí na 1 (převod účtu na kontakt); 4 a 5 až po 3. Kroky 6 a 7 nezávisí na ničem a mohou jít první. Každý krok jde vydat samostatně.

---

## 8a. Rozhodnutí vlastníka (1. 12. 2026) a vydání

Návrh vychází celý jako **5.3.2** (ne 5.4): § 8.1 i § 8.2 najednou, protože 5.3.1 se dostala do rozporu a oprava musí být
jedna srozumitelná změna. Odpovědi na otázky § 9 (přijaté výchozí návrhy):

1. Stránka osoby ano (`#/people/<kontakt>/<oddíl>`), ne jen širší dok.
2. Vlastní adresa; rail vede zpět tam, odkud čtenář přišel.
3. Správa wiki → Lidé: klik otevře dok jako všude; Ctrl/prostřední klik na odkaz otevře stránku v nové kartě.
4. Člověk vidí svůj Záznam změn (jen záznamy, kde je předmětem); správce prostoru audit v tomto vydání nedostává.
5. Jméno z OIDC/Hub platí jen při založení účtu, potom vyhrává jméno kontaktu.
6. Účty se neslučují.
7. Vazby a Použito na jsou jedna záložka Výskyty.
8. Knihovna → Lidé: klik na řádek otevře dok; úprava přes F2, menu nebo v doku.
9. Zobrazení správce wiki ze skupiny Hub ano, bez zamítnuté změny kliku.

Při procházení scénářů (§ 4a) se opravilo: dok osoby nad otevřenou stránkou měl záložky stránky (stejně jako každý jiný detail
objektu nad stránkou, chyba z dřívějška); záložky stránky teď patří jen panelu stránky a asistentovi. Avatar přítomnosti dál skáče na
kurzor (S15), nabídka „Zobrazit osobu“ z § 4 se nestavěla: osobu otevře jeho komentář nebo verze.

Odchylky stavby od návrhu: správce prostoru má v oddílu Přístupy odkazy na osobu v nastavení každého prostoru, který spravuje
(stávající `ScopedPrincipalPage`), místo vlastního editoru na stránce osoby; „Změny karty“ (historie kontaktu) zatím nemají
v klientu rozhraní, Výskyty ukazují Použito na, Vazby a Diskusi. Profil zachovává pole jména (ukládá se i do kontaktu),
kontaktní e-mail z profilu odešel do kontaktu.

## 9. Otevřené otázky pro vlastníka (zodpovězeno v § 8a)

1. **Stránka osoby, nebo jen dok?** Návrh přidává stránku `#/people/<kontakt>` a slévá do ní kartu účtu i Profil. Menší varianta:
   žádná stránka, jen širší dok (záložky Přístupy a Účet pro správce) a karta účtu zůstane. Doporučuji stránku: dok je na přístupy
   a audit úzký a právě dvojice „Profil“ a „karta“ je to, v čem se ztrácíme.
2. **Kde stránka osoby žije v navigaci.** Návrh: vlastní adresa; rail ukazuje cestu zpět tam, odkud jste přišli (jako Profil).
   Alternativa: pro správce uvnitř Správy wiki, kde mu zůstane levá navigace Správy. Jedna adresa je jednodušší; dva hostitelé
   jedné stránky by byli druhý mechanismus.
3. **Správa wiki → Lidé: klik = dok, nebo rovnou stránka › Účet?** Návrh: dok, jako všude (karta bez kontextu byla zamítnutá).
   Stránka osoby už má kontakt, znalosti i aktivitu, takže by šlo i „klik = stránka › Účet“ bez ztráty. Porušilo by to ale
   pravidlo „klik na osobu = dok“.
4. **Záznam změn pro člověka samého:** má každý vidět, kdo a kdy mu měnil přístupy? Návrh: ano, jen záznamy, kde je předmětem.
   Má ho vidět i správce prostoru, zúžený na svůj prostor?
5. **Jméno účtu z OIDC/Hub** se při přihlášení může přepsat od poskytovatele. Má vyhrát jméno kontaktu (ruční úprava), nebo
   poskytovatel? Návrh: poskytovatel jen při založení, potom kontakt.
6. **Dva účty jednoho člověka** (vestavěný + OIDC): stačí odmítnout sloučení jejich kontaktů a jeden účet deaktivovat, nebo má
   Atlas umět sloučit účty (granty, tokeny, autorství)? Návrh: v 5.4 ne.
7. **Vazby a Použito na v jedné záložce „Výskyty“:** souhlasíte, nebo nechat obě záložky?
8. **Úprava v Knihovně → Lidé:** klik na řádek přestane editovat na místě a otevře dok. Stačí úprava přes F2, menu nebo v doku?
9. **Co vzít do 5.3.x:** návrh jsou body § 8.1 (bez dat). Patří tam i serverová část zobrazení Správce wiki ze skupiny Hub
   (`7b1147eb7`, `5e3e2afe6`; na `hotfix/5.3.1` `bcc6bc314`, `233cf87d3`, bez změny kliku), nebo počká na 5.4?

---

## 10. Soulad s AGENTS.md a `docs/ux-concepts.md`

- **Žádný nový mechanismus:** dok je `WorkspaceSidePanel` (koncept „Panel beside the page“), stránka osoby je SettingsShell se
  sekční navigací jako Profil a Správa wiki (galerie `#/gallery/settings/networks`), seznamy `SettingsList` / `SettingsListRow`,
  přístupy `PrincipalAccessEditor` a `PrincipalGrantFlow`, audit `AuditActivityPanel`, znalosti `SkillBars` / `SkillListEditor`.
  Vzniká jen hostitel (stránka osoby), který skládá existující oddíly; jeho příklad patří do galerie ve stejné změně.
- **Jedna plocha místo dvou:** karta účtu a Profil se slévají do stránky osoby — odstraňuje se druhý mechanismus pro tentýž koncept.
- **Pohyb:** oddíly se střídají jako v Správě wiki (`settings/pageSwap.ts`), bloky doku se odkrývají `InlineReveal`/disclosure hooks,
  dok vyjíždí od okraje; vše tokeny z `motion.css`. Přesměrování staré adresy nesmí bliknout prázdnou stránkou (oddíl se ukáže
  až s daty, skeleton po `--atlas-motion-defer`).
- **Šířky:** stránka osoby je rámec stránky (`--atlas-page-max`, `--atlas-page-gutter`), oddíly mají kontejnerové dotazy
  `workspace-content`; dok podle pravidla 600 px. Kontrola na 1280, 1440, 1920, 2560, 3440 a 390 px, s railem a dokem otevřeným
  i zavřeným, se sníženým pohybem.
- **Markdown:** jméno, funkce, organizace jsou Markdown kontaktu (už dnes `ContactCard`); `<title>` stránky osoby je prostá
  projekce jména.
- **Rychlost:** hlavička osoby (kontakt) se vykreslí první, znalosti, aktivita a přístupy dobíhají (`lazyComponent` jako dnes
  v `ContentDetail.vue`).
- **Migrace dat:** podle `docs/background-jobs.md` (rychlá část v migraci, obsahová konverze úlohou, idempotentní, server test).

### Navrhované řádky `docs/ux-concepts.md` (přijdou s kódem 5.4, ne teď)

| Concept | Canonical component | Behaviour rules |
|---|---|---|
| Person dock (a person clicked anywhere) | `showContactDetail(id, store, { match, edit })` → `ContentDetail` with `PersonKnowledge` | One dock for every person: search results, Knihovna → Lidé, Správa wiki → Lidé, a board card, a tree node, a mention, an avatar. Tabs Přehled · Aktivita · Výskyty · Diskuse (no Historie). Each block's heading links „Vše →“ to its section of the person page. Fixed footer: „Otevřít profil“; a wiki administrator also „Spravovat účet“ (section Účet), or „Vytvořit účet“ for an external contact. E-mail first (`data-autofocus`). |
| Person page (everything about one person) | `PersonPage` in `SettingsShell`, `#/people/<contactId>/<section>`; `#/profile/<section>` is the reader's own | One page for every role; a role only adds sections (Osoba: Přehled, Znalosti, Aktivita, Výskyty; Přístup: Přístupy, Skupiny, Žádosti, Tokeny; Účet: Účet, Záznam změn; own: Zabezpečení, Předvolby AI, Vzhled, Historie návštěv). A section the reader may not see is not listed. Replaces the account card (`#/settings/people/accounts/<id>` redirects). A person clicked on the page opens their dock. |
| Activity of a person | `PersonActivity` (section Aktivita; its summary line in the dock) | Changes of pages and boards the reader may read; „Nejčtenější stránky“ only on one's own page. Not the audit. |
| Account and access audit of a person | `AuditActivityPanel` (section Záznam změn) | Wiki administrator: as actor or subject; the person: as subject. Never called „Aktivita“ or „Činnost“. |
