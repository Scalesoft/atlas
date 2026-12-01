# Projector 5.3 — závislosti a blokace: rozbor a prototyp

Stav: **postaveno v 5.3** (2026-12-01): Kdo, závislosti a blokace (varianta A) v editoru Projectoru, příklad v galerii
`#/gallery/requirement-lines`. Co se proti návrhu změnilo, shrnuje § 7; rozhodnutí v § 5.

Vlastníkovy připomínky, ze kterých se vychází:

- Závislost mezi požadavky se zadává těžko, postup není přímočarý.
- Blokace se zadává těžko. Změnit, **kdo** blokuje, znamená otevřít ji a přepisovat text za nadpisem „Kdo:“. Ten nadpis jde smazat a
  není jak ho vrátit.
- Má zůstat rozumná volnost jako u štítků: nabízet, co už existuje, ale přijmout i to, co ještě neexistuje.
- Ovládání má být velmi dobré i z klávesnice, pěkné a hodně textové.

Rozbor vychází z kódu (`src/Atlas.Web/src/projector`, `src/Atlas.Server/Features/Projector`), z lokální instance s kopií reálné
stránky nasazení (85 požadavků; jen lokálně, do repozitáře nepatří) a z anonymizované vzorové stránky, ze které jsou snímky „dnes“.

## 1. Jak to funguje dnes (5.2.2)

| Co | Kde je uložené | Jak se zadává |
|---|---|---|
| Požadavek | Nadpis se stavem: atributy `state`, `stateLabel`, `kind`, `party`, `partyContact`, `system`, `from` | `/Požadavek`, čipy v nadpisu |
| Strana („kdo“, „od“, „pro“) | Atribut nadpisu `party` (+ `partyContact` = kontakt adresáře) | Čip druhu → výběr; volný text i „Nový kontakt“ |
| Závislost | Odstavec pod nadpisem s příznakem `dependencies`, v něm odkazy na sekce (`atlas://pages/<id>?heading=<klíč>`); popisek „Závislosti:“ kreslí CSS | Jen Ctrl+. → „+ závislost“ (výběr existujících požadavků) |
| Opačný směr („blokuje“) | Neukládá se; index ho zná (API `dependents` stránky) | Nikde se nezobrazuje u požadavku, který blokuje |
| Blokace | Stav `blocked`, volitelně vlastní slovo `stateLabel` | Čip stavu → „blokováno“ (na nic se neptá) |
| Důvod blokace | Nejnovější řádek historie „Blokováno: …“, jinak první odstavec poznámky | Ctrl+. → „Blokuje…“ nebo B na čipu stavu, jedno textové pole |
| Kdo blokuje | **Nikde.** Píše se do vlastního slova stavu nebo do poznámek | Text |
| „Kdo: …“ v poznámkách | Obyčejný odstavec s tučným „Kdo:“ (zkopírovaný z katalogu převodem) | Text, jde smazat |

## 2. Kde je to těžké a proč

![Sekce dnes](prototypes/projector-5.3/t1-dnes-sekce.png)

1. **Přidání závislosti je schované.** Jediná cesta je Ctrl+. v nadpisu a řádek „+ závislost“, v nabídce až pod Sbalit sekci, Stav,
   Druh, Službou, Čekáme na a Termínem (na snímku ani není vidět bez posunu). Žádný viditelný ovládací prvek.
   ![Ctrl+. v nadpisu](prototypes/projector-5.3/t2-dnes-ctrl-tecka.png)
2. **Výběr nabízí jen existující požadavky a jen jeden směr.** Nelze napsat požadavek, který ještě neexistuje, ani zadat
   „tohle blokuje tamto“; text dopsaný do řádku „Závislosti:“ zůstane obyčejným textem a nepočítá se.
   ![Výběr závislosti](prototypes/projector-5.3/t3-dnes-vyber-zavislosti.png)
3. **Odebrání závislosti je editace textu.** Odkaz v řádku je potřeba vybrat a smazat; klik na něj i při psaní přejde na cílový
   požadavek, takže se do něj kurzor nedostane klikem.
4. **Opačný směr není vidět.** U požadavku, který ostatní blokuje, nic nenaznačuje, na co čekají jiné. Na reálné stránce má souhrnný
   požadavek 23 závislostí v jednom řádku, opačně nevidíte nic.
5. **„Blokováno“ se na nic nezeptá.** Stav se přepne, důvod je samostatná akce „Blokuje…“ (Ctrl+. nebo B) s jedním polem.
   ![Stav](prototypes/projector-5.3/t4-dnes-stav.png)
   ![Blokuje…](prototypes/projector-5.3/t5-dnes-blokuje-duvod.png)
6. **Kdo blokuje, není pole.** Na reálné stránce je to vyřešené vlastním slovem stavu „blokováno <firma>“ (3 požadavky), protože strana
   požadavku je někdo jiný („od nemocnice“, ale blokuje dodavatel). Akce „Blokuje…“ to vlastní slovo navíc přepíše na „blokováno“,
   takže informace o tom, kdo blokuje, zmizí:
   ![Po Blokuje…](prototypes/projector-5.3/t6-dnes-blokuje-vysledek.png)
7. **Čip „Blokuje: …“ čte se opačně.** Ukazuje důvod blokace („Blokuje: Stav: Šablony nejsou…“), ale zní jako „tento požadavek
   blokuje …“. Když důvod chybí, vezme první odstavec poznámky, i když jde o něco jiného.
8. **„Kdo:“ je text.** Strana už je pole (čip), ale v poznámkách je k tomu ještě „**Kdo:** Tým nasazení.“ (na reálné stránce 7×),
   zkopírované z katalogu. Smazání nebo poškození („do: Tým nasazení.“) nic nehlídá a nic neopraví; se stranou to nijak nesouvisí.
   ![Kdo vybrané](prototypes/projector-5.3/t7-dnes-kdo-vybrano.png) ![Kdo smazané](prototypes/projector-5.3/t8-dnes-kdo-smazano.png)
9. **Čip strany nepojmenuje pole.** U úkolu je jen ikona a jméno („Tým nasazení“), není zřejmé, že jde o pole, které se dá změnit,
   a proto lidé píšou „Kdo:“ do textu.

## 3. Návrhy

Všechny varianty používají kanonické prvky (ux-concepts): výběr editoru (`createSuggestionList`, pole strany `PartyInput`), čipy
editoru, kotvený popover, kreslené popisky jako dnešní „Závislosti:“. Žádná nová koncepce; texty věcné a formální.

### 3.0 Požadavek jako zvláštní nadpis (společné)

Požadavek je nadpis se zaškrtávátkem, čipy a stavem; pod ním jen to, co je napsané. Pro všechny tři návrhy platí stejně:

- **Řádky s kresleným popiskem** („Kdo“, „Závisí na“, „Blokuje“, „Blokováno“) mají popisky v jednom sloupci, takže se čtou jako
  formulář, ale píše se do nich jako do textu.
- **Poznámky** jsou obyčejné odstavce pod řádky a píšou se na místě: Enter začne další, Backspace v prázdné ji smaže a vrátí se
  do předchozí, Esc odejde; prázdná se při odchodu zahodí. Nová poznámka se objeví vysunutím.
- **Jedno „+“ na konci řádku nadpisu**, mezi stavem a rozbalovačem: nabídne jen to, co pod nadpisem ještě není (Kdo, Závisí na,
  Blokuje, Poznámka), šipkami a Enterem. Ukáže se při najetí, s kurzorem v požadavku, na dotyku vždy; místo má vyhrazené, takže
  nic neposkočí a pod nadpisem nezůstává prázdný řádek.
- **Rozbalovač** jako v produktu (`headingFold.css`): jen u požadavku, pod kterým něco je, při najetí nebo z klávesnice; sbalený je
  vidět vždy. Detail S sbalí všechny, šipka jednotlivé.

![Požadavky v M](prototypes/projector-5.3/p18-pozadavky-m.png)

### 3.1 Závislosti

Rozhodnuto s vlastníkem (2026-11-30): **jeden mechanismus ve dvou hustotách podle Detailu stránky** (dnešní přepínač Bez / S / M).
V Detailu M (výchozí, „s poznámkami“) jsou závislosti řádky pod nadpisem (dříve varianta A), v Detailu S („jen nadpisy“), kde je každý
požadavek sbalený na řádek nadpisu, je nese čip v nadpisu s panelem (dříve varianta B). Panel obsahuje **stejnou komponentu řádku**,
takže psaní, klávesy, „Nový požadavek“ i odmítnutí kruhu jsou v obou hustotách stejné; mění se jen místo. Šipka sbalení na konci
řádku nadpisu sbalí nebo rozbalí jeden požadavek (sbalený v M se chová jako v S), posunutí Detailu ruční sbalení zruší, jako dnes.

**Detail M · řádky pod nadpisem.** Pod nadpisem řádky „Závisí na“ a „Blokuje“. Popisek je kreslený (nejde smazat), za ním propojené
požadavky jako štítky se stavem a pole, do kterého se píše jako do štítků:

- psaní nabízí požadavky stránky (název, sekce, stav; v produktu i jiných stránek prostoru),
- jméno, které nikdo nemá, nabídne jako poslední řádek **„Nový požadavek „…““**: vznikne neřešený požadavek na konci sekce a hned se
  na něj odkáže (volnost jako u štítků),
- klávesnice: ↑/↓ výběr, Enter nebo Tab vezme, Esc vymaže a pak opustí; Backspace v prázdném poli vybere poslední štítek, druhý ho
  odebere; ←/→ mezi štítky, Delete odebere, Enter otevře,
- kruh se odmítne s vypsanou cestou („Server → Instalace → RDP → Server“); požadavek propojený opačným směrem se v nabídce vůbec
  nenabídne,
- chybějící řádek („Závisí na“, „Blokuje“) přidá „+“ na konci nadpisu (3.0); řádky pod nadpisem nesou jen to, co je napsané.

*Pohyb:* nový štítek se zvedne a objeví (`--atlas-rise`, pomalý čas), odebraný zeslábne a ostatní se plynule posunou na své místo;
nabídka se rozvine od pole (z 0,98 za 200 ms, zpět 160 ms); řádek „Závisí na“ nebo „Blokuje“ se rozbalí do výšky (`InlineReveal`), stejně
jako obsah požadavku při rozbalení šipkou; čip v S se objeví malým zvětšením; nový požadavek se zvedne do sekce a jednou rozsvítí.
Omezený pohyb nechá jen krátké zeslábnutí (tokeny `motion.css`).

![M — přehled](prototypes/projector-5.3/p1-zavislosti-a.png)
![A — psaní](prototypes/projector-5.3/p2-zavislosti-a-psani.png)
![A — nový požadavek](prototypes/projector-5.3/p3-zavislosti-a-novy.png)
![A — vybraný štítek](prototypes/projector-5.3/p4-zavislosti-a-vybrano.png)

*Data:* beze změny modelu. „Závisí na“ zůstává dnešním odstavcem s odkazy na sekce, editor ho jen vykreslí jako štítky s polem.
„Blokuje“ se počítá z indexu; přidání zapíše odkaz do řádku druhého požadavku (u jiné stránky navrhujeme jen čtení, protože by se
zapisovalo do cizí stránky). *Migrace:* žádná.

**Detail S · čip v nadpisu.** Požadavky jsou sbalené na řádek nadpisu; čip „závisí na 2 · blokuje 1“ (jen nenulové části) otevře panel
se stejnými dvěma řádky. Data a migrace jako M.

![S — přehled](prototypes/projector-5.3/p15-zavislosti-s.png)
![S — panel](prototypes/projector-5.3/p5-zavislosti-b-panel.png)

**C · Seznam závislostí v doku** (nepostaveno): přehled všech vazeb stránky v panelu vedle stránky. Hodí se spíš jako doplněk
souhrnu než jako místo zadávání.

### 3.2 Blokace

Stejný princip jako u závislostí (2026-11-30): **jeden řádek blokace ve dvou hustotách podle Detailu**. V M je řádek pod nadpisem,
v S ho nese čip v nadpisu a otevře ho v panelu; obojí je tatáž komponenta, takže psaní a klávesy jsou stejné. Dřívější varianta
„pole v panelu“ tím splynula s Detailem S a odpadla.

**A · Řádek „Blokováno“ (doporučeno).** Pod nadpisem blokovaného požadavku řádek „Blokováno: *kdo* — *co* · od *datum*“. Popisek je
kreslený (nejde smazat), *kdo* je pole strany (nabízí lidi a organizace z adresáře, přijme i libovolný text), *co* a *od kdy* jsou text a
datum. Volba „Blokováno…“ ve stavu řádek založí a dá kurzor do *kdo*; Tab přejde dál, Enter uloží, Esc vrátí původní, × odblokuje
(vrátí stav, který požadavek měl). V nadpisu čip „blokováno: Petr Dvořák“ (správně čtený směr); klik dá kurzor do řádku. Souhrn ukazuje
„Kdo blokuje“ po osobách. *Pohyb:* řádek se při zablokování rozbalí do výšky a při odblokování sbalí (`InlineReveal`), čip v S se
objeví malým zvětšením.

![A — řádek](prototypes/projector-5.3/p6-blokace-a-radek.png)
![A — vyplněno a souhrn](prototypes/projector-5.3/p7-blokace-a-hotovo.png)

*Data:* beze změny, jen UI (R3). Blokace zůstává dnešním textovým záznamem „25. 11. 2026 — Blokováno: …“, který píše „Blokuje…“
a Přehled už čte jako důvod. Řádek „Blokováno“ je jen jeho lepší podoba: datum záznamu je „od“, text za „Blokováno:“ je
„kdo — co“. Kdo je to, co stojí před pomlčkou; záznam bez pomlčky („Blokováno: chybí prostup“) je jen důvod. Text jde dál volně
přepsat v Markdownu a nic se nerozbije; souhrn „Kdo blokuje“ jen čte totéž. *Migrace:* žádná, stávající záznamy se zobrazí
rovnou; vlastní slova stavu „blokováno <firma>“ zůstanou, jak jsou.

**A v Detailu S.** Požadavky jsou sbalené na řádek nadpisu, blokaci nese čip „blokováno: Petr Dvořák · od 25. 11.“; klik otevře panel se
stejným řádkem a kurzorem v „kdo“. Stav „blokováno“ v S řádek založí a panel rovnou otevře.

![A v S — panel](prototypes/projector-5.3/p8-blokace-s-panel.png)

**B · Překážka jako požadavek.** Místo stavu se přidá vnořený požadavek „čeká na vstup“ (*Překážka: …*) se stranou, která ho má
vyřešit; blokovaný na něm závisí a po zaškrtnutí překážky se uvolní. Beze změny schématu (stačí příznak překážky), ale víc nadpisů
a „blokováno“ už jen odvozené.

![B — překážka](prototypes/projector-5.3/p9-blokace-c-prekazka.png)

### 3.3 Kdo (strana)

**Návrh (doporučeno).** Stejný princip jako závislosti a blokace (2026-11-30): strana je **řádek s kresleným popiskem** „Kdo“,
„Od koho“ nebo „Komu“ a za ním jméno. Popisek smazat nejde, takže se nemůže stát, co se stalo s „Kdo:“ v poznámkách. Jméno se píše
jako text: adresář nabízí (↓, Enter, Tab), ale přijme se cokoli (R4). Enter uloží, Esc vrátí původní. Smazané jméno řádek skryje
a vrátí ho „+“ na konci nadpisu (3.0).

- **Detail M:** řádek je první pod nadpisem; čip strany v nadpisu není, řádek říká totéž.
- **Detail S:** stranu nese čip, který pojmenuje pole („kdo Tým nasazení“, „od IT nemocnice“); klik nebo Enter otevře týž řádek
  v panelu s kurzorem ve jméně.
- *Pohyb:* řádek se objeví a zmizí rozbalením (`InlineReveal`), čip v S se objeví malým zvětšením.

*Data:* beze změny modelu. Strana zůstává atributem nadpisu (`party`, `partyContact`); řádek ho jen vykresluje a zapisuje,
na rozdíl od blokace (R3) to není odstavec dokumentu, protože strana už pole je a druhé místo by se mohlo rozejít. Žádná
migrace ani úklid: stávající „Kdo: …“ zůstanou jako obyčejné poznámky, kdo chce, smaže je sám. Katalog a předvolby je jen
přestanou do nových požadavků psát.

*Rozhodnuto (2026-11-30):* v M má řádek „Kdo“ každý požadavek se stranou, i tam, kde dnes „Kdo:“ v poznámkách není.

![Dnes](prototypes/projector-5.3/p11-kdo-dnes.png)
![Návrh v M — psaní jména](prototypes/projector-5.3/p10-kdo-navrh.png)
![Návrh v S — panel](prototypes/projector-5.3/p16-kdo-s-panel.png)

### 3.4 Telefon a tmavý vzhled

Řádky se na úzké šířce zalomí pod popisek, štítky zůstávají celé, stav ukazuje jen ikonu; žádný vodorovný posuvník.

![390 px](prototypes/projector-5.3/p12-zavislosti-390.png) ![390 px, tmavý](prototypes/projector-5.3/p13-blokace-390-tmavy.png)
![Tmavý vzhled](prototypes/projector-5.3/p14-zavislosti-tmavy.png) ![Kdo, 390 px, tmavý](prototypes/projector-5.3/p17-kdo-390-tmavy.png)

## 4. Doporučení

1. **Závislosti** — psaní v řádku (M) a čip s panelem (S) z jedné komponenty, oba směry vidět, „Nový požadavek“ pro volnost. Bez migrace;
   největší přínos za nejmenší cenu.
2. **Blokace A** — řádek „Blokováno: kdo — co · od“ s kresleným popiskem. Řeší „Kdo:“, které jde smazat, i ztrátu vlastního slova.
3. **Kdo** — řádek s kresleným popiskem v M, čip, který pojmenuje pole, v S. Beze změny modelu a bez migrace.

Pořadí implementace: 3 (nejmenší), 1, 2. Žádný z návrhů nemění data ani schéma; mění se jen to, jak se dnešní text ukazuje a píše.

## 5. Rozhodnutí pro vlastníka

- **R1** ~~Závislosti: A, nebo B?~~ Rozhodnuto: obojí podle Detailu (M řádky, S čip s panelem).
- **R2** ~~„Blokuje“ na požadavek jiné stránky?~~ Rozhodnuto (2026-12-01): jen číst, do cizí stránky se nezapisuje. Editor se ptá
  jednou za stránku (`GET /projector/pages/{pageId}/dependents`: požadavky jiných stránek, které čtenář smí číst a které závisí na
  kterémkoli požadavku stránky, každý s klíčem, na kterém závisí), až se kreslí první požadavek, a stránku tím nezdrží. Dotaz na jeden
  požadavek (`…/requirements/{blockId}/dependents`) zůstává pro klienty API jako filtr téhož čtení.
- **R3** ~~Blokace A: jak ukládat?~~ Rozhodnuto (2026-11-30): jako dnes, textový záznam „Blokováno: …“; mění se jen UI. Cíl je, aby
  vše zůstalo volně upravitelné, jen lépe se to ovládalo.
- **R4** ~~Blokace: jedna strana, nebo víc?~~ Rozhodnuto (2026-11-30): jedno volné pole bez typování. Adresář jen nabízí, napsat jde
  cokoli („Ministerstvo zdravotnictví“, „MZ a Dodavatel NIS“) a tak to zůstane; vazba na kontakt vznikne, jen když si ho vyberete.
  Enter po začátku známého jména („Petr“) dál doplní kontakt jako všechna pole strany (3.5.1 B9); text nechá Esc a Enter.
- **R5** ~~„Nový požadavek“ ze závislosti?~~ Rozhodnuto (2026-12-01): na konci sekce (prototyp).
- **R6** ~~Úklid textů „Kdo:“~~ Odpadá: model se nemění, stávající poznámky zůstanou, jak jsou.
- **R7** Co z toho do 5.3 a co později.

## 6. Prototyp

Prototyp sloužil k posouzení; v galerii ho nahradil příklad se skutečným editorem `/?gallery=1#/gallery/requirement-lines` (Detail M/S
v kartě souhrnu, Úpravy/Čtení, řádky samostatně). Prototypy (i Kanbanu, § 7c plánu) jsou v 5.3 smazané.

Kód prototypu (smazán v 5.3, nahradily ho `projector/requirementLines.ts` a příklad `RequirementLinesExample.vue`): `projector53` (`data.ts` s pravidly a testem, `DependencyLine.vue`,
`BlockerLine.vue`, `BlockerForm.vue`, `ProtoRequirementRow.vue`, `ProjectorPrototype.vue`). Řádek
požadavku je napodobenina nadpisu s čipy editoru (`requirementHeading.css`), ne skutečný editor: produktový kód se nemění. Zaškrtávátko a
stavová nabídka používají pravidla a komponentu produktu (`toggleState`, `RequirementStateMenu`): odškrtnutí vrátí předchozí stav,
chybějící prerekvizity se zeptají.

## 7. Jak to dopadlo (5.3)

Postaveno v `src/Atlas.Web/src/projector`: pravidla řádků `requirementLines.ts` (záznam blokace `blockerRecord`/`readBlocker`, nejnovější
záznam `sectionBlocker`, závislí `dependentsOf`, kruh `linkCycle`, odebrání odkazu, konec sekce pro nový požadavek), řádek závislostí
`dependencyLine.ts` (jeden pro M i S), widgety a panely `requirementLineWidgets.ts`, pole `RequirementPartyLine.vue` a
`RequirementBlockerLine.vue`, „+“ jako výběrové menu editoru. Každá změna je jeden krok editoru (Ctrl+Z); data ani schéma
se nemění. Odchylky od návrhu jsou v [atlas-5.3-plan.md § 7b](atlas-5.3-plan.md#7b-požadavky-kdo-závislosti-a-blokace).
