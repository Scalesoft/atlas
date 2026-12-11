# Značka 5.4 „Woven Wolfberry“ (prototyp)

Návrh animované značky vydání Atlas 5.4: růst kustovnice (goji) nakreslený jako technický výkres, „jako by konstruktér motorů kreslil diagram do učebnice biologie“. Je to prototyp; do produktu zatím nejde (verze 5.4 ještě nemá popis v `release-notes/`).

Značka má dvě podoby, výkres a hotovou věc:

| Místo (`ReleaseMark`) | Kde | Co ukáže |
|---|---|---|
| `hero` | úvodní obrazovka po aktualizaci, obálka vydání | A, výkres po krocích (`wolfberry.svg`) |
| `watermark` | záznam v „Co je nového“ | C, hotová větvička (`wolfberry-icon.svg`) |
| `icon` | 20 px v hlášce o nové verzi | C, hotová větvička (`wolfberry-icon.svg`) |

`ReleaseMark` bere pro vodoznak a ikonu `assets/brand/<značka>-icon.svg`, pokud existuje, jinak `<značka>.svg` jako u ostatních značek. `tooling/release-notes.test.mjs` hlídá obě (jen povolené vlastnosti animace, omezený pohyb, shodu s generátorem: `mark()` a `icon()`).

- Generátor: `tooling/brand/wolfberry-mark.mjs` (`node tooling/brand/wolfberry-mark.mjs`) zapíše `src/Atlas.Web/src/assets/brand/wolfberry.svg` (A), `wolfberry-icon.svg` (C) a všechny varianty pro galerii do `src/Atlas.Web/src/components/dev/assets/wolfberry-mark/`.
- Galerie: `/?gallery=1#/gallery/wolfberry-mark` (WolfberryMarkExample.vue): všechna tři místa se skutečnými soubory, varianty ve světlém a tmavém motivu, Přehrát znovu, přepínače galerie Zpomalit 3× a Omezený pohyb, malé velikosti včetně ikony 20 px.

## A · Výkres po krocích (`steps`, velká značka)

Vlasové čáry v jedné modré (ve tmavém motivu světlejší), konstrukční osy přes políčka, rohové značky, pozice s čísly kroků na odkazové čáře (číslice jsou tahy, ne písmo), přípojné body na šipkách, kóty pod bobulemi. Zralá bobule je kreslená v řezu: šrafovaná dužina a bílá semínka podél jádra, žádná barva navíc.

Vždy jsou vidět dva kroky diagramu. Časová osa (s, celkem asi 6,5 s):

- 0 políčko 1 s poupětem;
- 0,45 šipka doroste k políčku 2, to ukáže úchyty jako v editoru, objeví se v něm poupě a 1,3 se na místě rozvine v květ;
- 1,8 diagram popojede o krok, políčko 1 se zmenší a zmizí;
- 2,35 šipka, políčko 3: květ a na jeho místě zelená bobule; 3,7 další posun;
- 4,25 šipka, políčko 4: zelená bobule na místě dozraje (řez se semínky);
- 5,45 po obou políčkách přejede odlesk (ve světlém motivu s modrým závojem), 5,7–6,4 tři záblesky; zůstanou kroky 3 a 4.

Klidový stav každého pravidla je hotový výkres, takže omezený pohyb (`prefers-reduced-motion` nebo `[data-still]`) jen 160 ms prolne kroky 3 → 4.

![A, časová osa](prototypes/wolfberry-mark/steps-frames.png)
![A, větší snímky: 1,5 · 3,3 · 6,05 · 7 s](prototypes/wolfberry-mark/steps-large.png)
![A, tmavý motiv](prototypes/wolfberry-mark/steps-dark.png)

## B · Barevná smyčka (`cycle`, předchozí kolo, nepoužije se)

Tři barevná políčka ve smyčce (fialový květ, zelená a červená bobule), šipky s lístky; obsah se mění na místě, poslední šipka uzavře smyčku. Vlastník po ní chtěl vždy dva kroky najednou a technický, méně barevný výkres: z toho vzniklo A.

![B, časová osa](prototypes/wolfberry-mark/cycle-frames.png)
![B, větší snímky](prototypes/wolfberry-mark/cycle-large.png)

## C · Diagram, z něhož vyroste větvička (`diagram`, malá značka)

Vývojový diagram shora dolů se promění ve větvičku se čtyřmi bobulemi (uzly v bobule, šipky v kalichy, kosočtverec v rozvětvení). Jako první návrh neprošel, protože motiv diagramu měl zůstat vidět po celou dobu; jako hotová věc k výkresu A se ale vrátil do malých míst: větvička s bobulemi je čitelná i ve 20 px, dvě políčka výkresu ne.

![C, časová osa](prototypes/wolfberry-mark/diagram-frames.png)

## Malé velikosti

![Malá značka C: ikona 20 px v hlášce o nové verzi (oříznutá jako v ReleaseMark), celá 16–64 px; světlý a tmavý motiv](prototypes/wolfberry-mark/small-20.png)

## Úvodní obrazovka „Co je nového“ 5.4

Čtyři živé ukázky v kartách (`src/Atlas.Web/src/components/release/demos/`, texty v `i18n/components-release*.ts`), stejně jako u 5.1–5.3:

- `mermaid` (první, široká): zdroj vlevo, kresba vpravo. Tažení z bodu rozhodnutí do volného místa přidá uzel, jeho název se napíše na místě a ve zdroji přibude řádek. Jana do něj dopíše popisek `|ne|` a kresba ho hned ukáže. Klik vybere šipku, vyjede její lišta a udělá ji tečkovanou; `-->` ve zdroji se změní na `-.->`. V úzké kartě (telefon, malá karta webu) zůstane jen kresba.
- `sequence`: zpráva se natáhne od serveru ke klientovi ve výšce, kam patří, napíše se její text a lišta vedle ní z ní udělá čárkovanou odpověď.
- `routing`: kartu někdo táhne dolů a zase nahoru, lomené spojnice se průběžně přetrasují, konce na jedné straně karty se rozprostřou a v křížení má pozdější čára přeskok.
- `source`: ve zdroji stránky po <code>```</code> vyjede nabídka komponent, šipkami se dojde k Diagramu, Enter vloží kostru a přepínač Dokument ukáže tentýž text jako nakreslený diagram s popiskem.

Galerie `#/gallery/whats-new` ukazuje celou obrazovku s pracovními texty (`demos: mermaid sequence routing source -`). Do `release-notes/5.4.0.md` je převezme popis verze; nahrávky pro web (`node tooling/site-demos.mjs`) vzniknou, až bude popis hotový.

![Úvodní obrazovka 5.4 s živými ukázkami](prototypes/wolfberry-mark/splash-5.4.png)
![Ukázka mermaid v čase: snímky po 0,7 s, tmavý motiv webu](prototypes/wolfberry-mark/demo-mermaid.png)
