# Značka 5.3 „Vivid Vanilla“ (prototyp)

Návrh animované značky vydání Atlas 5.3: drátěný vanilkový lusk ve stylu Bloom, který se vykreslí ve vanilkové barvě, promíchá se do duhy a na konci po něm jednou přejede odlesk. Vybraný směr je D · Inkoust z květu (spojení B a C, níže); A–C zůstávají v galerii pro srovnání. Je to prototyp; do produktu zatím nejde (verze 5.3 ještě nemá popis v `release-notes/`).

- Generátor: `tooling/brand/vanilla-mark.mjs` (`node tooling/brand/vanilla-mark.mjs`) zapíše `src/Atlas.Web/src/assets/brand/vanilla.svg` (výchozí varianta D) a všechny čtyři varianty pro galerii do `src/Atlas.Web/src/components/dev/assets/vanilla-mark/`.
- Galerie: `/?gallery=1#/gallery/vanilla-mark` (VanillaMarkExample.vue): varianty ve světlém a tmavém motivu, Přehrát znovu, přepínače galerie Zpomalit 3× a Omezený pohyb, malé velikosti a skutečný splash `WhatsNewPage` s vymyšleným popisem 5.3.0 (`mark: vanilla`).

## Kresba

Lusk není rotační těleso, proto má generátor vlastní (jako švestka 5.2 nebo jahoda): kvadratická osa od stopky vlevo nahoře k tupému konci vpravo dole, mírně prohnutá dolů, profil šířky štíhlý (délka asi 9× šířka), tři podélné rýhy jako poledníky, zahnutá stopka. Čárový styl, kulaté konce, třídy `wm-*` a jmenný prostor podle `id` jsou stejné jako u ostatních značek.

Duha navazuje na Bloom: od stopky fialová, modrá a tyrkysová z loga, dál zelená, zlatá, korálová a růžová. Vanilkový stav je hnědý obrys s krémovou výplní (ve tmavém motivu krémový obrys), aby začátek opravdu vypadal jako vanilka.

## Vybraný směr: D · Inkoust z květu (`bloom`)

Vlastník vybral inkoust s květem, výraznější, s luskem, který víc vystoupí, a s detailem semínek. Časová osa (s):

- 0 vanilkový lusk se vykreslí (hnědý obrys, krémová výplň), 0,45 na jeho konci rozkvete krémová orchidej;
- 0,9 lístky se jeden po druhém zbarví (fialová, tyrkysová, korálová, modrá, růžová, zlatý pysk): květ je paleta;
- 1,05 z květu vytékají kapky barev, nejbližší barva první, víří nahoru luskem a každá se usadí na své místo duhy; za nimi od konce ke stopce vyrostou semínka (tmavá „vanilková“ zrnka, v tmavém motivu světlá);
- 2,0 kapky se slijí do čisté duhy, rýhy chytí barvu, lusk se „vyloupne“: krátce se zvětší (1,07) a dostane objem (stín na odvrácené straně, bílý lesk na horní, jemná duhová záře kolem);
- 2,75 jeden odlesk, pak klid; květ zůstává.

Oproti B je barva sytější (výplň 0,4), drobných prvků je víc (semínka, lesk), takže v 16 px je květ už jen tečka; od 32 px se čte celé.

![D, časová osa](prototypes/vanilla-mark/bloom-frames.png)
![D, větší snímky: 1,6 · 2,0 · 2,4 · 4 s](prototypes/vanilla-mark/bloom-large.png)

## První varianty A–C

Všechny tři končí stejně: duhový lusk, jeden odlesk (široký pás, který na chvíli sytí barvu, a úzký bílý lesk uprostřed, od stopky ke konci) a klid. Délka 3,3–3,5 s včetně odlesku, samotné promíchání kolem 2 s. Nic dalšího se pak nehýbe (žádná smyčka), takže značka nic nestojí, když stránka zůstane otevřená.

| | A · Tahy podél rýh (`strands`) | B · Inkoust v mléce (`swirl`) | C · Z květu orchideje (`orchid`) |
| --- | --- | --- | --- |
| Co se děje | Barva steče od stopky po bocích a rýhách, v čele každého tahu bílý bod; vanilka pod ní zmizí. | Do lusku kápne sedm barev v přeházeném pořadí, zavíří (rotace a protažení elips), proplétají se a usadí každá na své místo; pak se slijí do čisté duhy a rýhy chytí barvu. | Na konci lusku rozkvete krémová orchidej (lístky jako čočky Bloom), lístky se jeden po druhém zbarví, květ barvu vlije měkkou vlnou do lusku až ke stopce a odkvete; zůstane jizvička. |
| Význam | Rýhy vedou barvu; čistá čárová řeč všech značek. | Promíchání doslova: vanilka jako mléko, do kterého se míchá barva. „Vivid“. | Vanilka je plod orchideje; květ je paleta, ze které se lusk zbarví. |
| Síla | Nejklidnější, nejbezpečnější, nejlépe sedí k hrušce a švestce. | Nejvíc WOW, přitom měkké a bez efektů navíc. | Nejvíc příběhu. |
| Slabina | Nejméně překvapivá. | Měkké barevné skvrny jsou jinde v řadě značek nové (dosud jen čáry a tečky). | Nejvíc prvků; květ, který odkvete, může působit jako ztráta; nejblíž kýči. |

Původní doporučení bylo B; vlastníkovi se nejvíc líbilo B s květem z C, z toho vzniklo D.

## Snímky

Časová osa variant (nahoře světlý, dole tmavý motiv):

![A · Tahy](prototypes/vanilla-mark/strands-frames.png)
![B · Inkoust v mléce](prototypes/vanilla-mark/swirl-frames.png)
![C · Z květu orchideje](prototypes/vanilla-mark/orchid-frames.png)

Galerie, hotový stav všech čtyř:

![Varianty ve světlém motivu](prototypes/vanilla-mark/gallery-variants-light.png)
![Varianty v tmavém motivu galerie](prototypes/vanilla-mark/gallery-variants-dark.png)

Splash po aktualizaci (D), uprostřed míchání a hotový:

![Splash, míchání](prototypes/vanilla-mark/splash-mixing-light.png)
![Splash, míchání, tmavý motiv](prototypes/vanilla-mark/splash-mixing-dark.png)
![Splash, hotový](prototypes/vanilla-mark/splash-light.png)

Malé velikosti (ikona 20 px v hlášce o verzi, 16–64 px, ikona v záložce):

![Malé velikosti](prototypes/vanilla-mark/small-sizes-light.png)

Omezený pohyb: bez míchání a odlesku, jen prolnutí do hotové duhy za 160 ms:

![Omezený pohyb](prototypes/vanilla-mark/bloom-reduced.png)

## Pravidla, která značka drží

- Animuje se jen `transform`, `opacity` a `stroke-dashoffset` (`tooling/release-notes.test.mjs`); generátor to při každém běhu ověří sám. Barva se proto nemění: vanilkový a duhový lusk jsou dvě vrstvy a míchání je to, co duhovou vrstvu odkrývá (tahy, kapky v ořezu lusku, maska s měkkou hranou).
- Klidový stav každého pravidla je hotová duha, takže `prefers-reduced-motion` i `[data-still]` (Omezit animace v Atlasu, ReleaseMark) jen zastaví animace a celou značku prolnou za 160 ms.
- Přechody (gradienty) se odkazují z atributů, ne z pravidel stylu: pravidla všech kopií značky na stránce jsou jeden styl, takže `url()` v pravidle by všechny kopie navázal na přechod té poslední (ReleaseMark dává každé kopii vlastní id).
- Easingy jsou tokeny z `motion.css` (`--atlas-ease-out`, `--atlas-ease-inout`, `--atlas-ease-travel`) s hodnotou pro samostatné SVG; časy jsou časová osa kresby jako u ostatních značek.
- Tmavý motiv: vanilkové barvy přepíná předek s `data-mode="dark"`, duha je stejná, výplň o něco sytější.

## Otevřené

- Ikona 20 px: ReleaseMark ořezává okraj (160 %); lusk se do ořezu vejde, ale v 16 px je to už jen barevná čárka. Pro favicon by stálo za zvážení zjednodušení (bez rýh, silnější obrys).
- Po výběru: popis verze `release-notes/5.3.0.md` s `codename: Vivid Vanilla` a `mark: vanilla`, věta do `assets/brand/README.md` a odstranění nevybraných variant z galerie.
