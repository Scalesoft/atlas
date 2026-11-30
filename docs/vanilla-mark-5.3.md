# Značka 5.3 „Vivid Vanilla“ (prototyp)

Návrh animované značky vydání Atlas 5.3: drátěný vanilkový lusk ve stylu Bloom, který se vykreslí ve vanilkové barvě, promíchá se do duhy a na konci po něm jednou přejede odlesk. Je to prototyp k výběru varianty; do produktu zatím nejde (verze 5.3 ještě nemá popis v `release-notes/`).

- Generátor: `tooling/brand/vanilla-mark.mjs` (`node tooling/brand/vanilla-mark.mjs`) zapíše `src/Atlas.Web/src/assets/brand/vanilla.svg` (výchozí varianta) a všechny tři varianty pro galerii do `src/Atlas.Web/src/components/dev/assets/vanilla-mark/`.
- Galerie: `/?gallery=1#/gallery/vanilla-mark` (VanillaMarkExample.vue): varianty ve světlém a tmavém motivu, Přehrát znovu, přepínače galerie Zpomalit 3× a Omezený pohyb, malé velikosti a skutečný splash `WhatsNewPage` s vymyšleným popisem 5.3.0 (`mark: vanilla`).

## Kresba

Lusk není rotační těleso, proto má generátor vlastní (jako švestka 5.2 nebo jahoda): kvadratická osa od stopky vlevo nahoře k tupému konci vpravo dole, mírně prohnutá dolů, profil šířky štíhlý (délka asi 9× šířka), tři podélné rýhy jako poledníky, zahnutá stopka. Čárový styl, kulaté konce, třídy `wm-*` a jmenný prostor podle `id` jsou stejné jako u ostatních značek.

Duha navazuje na Bloom: od stopky fialová, modrá a tyrkysová z loga, dál zelená, zlatá, korálová a růžová. Vanilkový stav je hnědý obrys s krémovou výplní (ve tmavém motivu krémový obrys), aby začátek opravdu vypadal jako vanilka.

## Varianty

Všechny tři končí stejně: duhový lusk, jeden odlesk (široký pás, který na chvíli sytí barvu, a úzký bílý lesk uprostřed, od stopky ke konci) a klid. Délka 3,3–3,5 s včetně odlesku, samotné promíchání kolem 2 s. Nic dalšího se pak nehýbe (žádná smyčka), takže značka nic nestojí, když stránka zůstane otevřená.

| | A · Tahy podél rýh (`strands`) | B · Inkoust v mléce (`swirl`) | C · Z květu orchideje (`orchid`) |
| --- | --- | --- | --- |
| Co se děje | Barva steče od stopky po bocích a rýhách, v čele každého tahu bílý bod; vanilka pod ní zmizí. | Do lusku kápne sedm barev v přeházeném pořadí, zavíří (rotace a protažení elips), proplétají se a usadí každá na své místo; pak se slijí do čisté duhy a rýhy chytí barvu. | Na konci lusku rozkvete krémová orchidej (lístky jako čočky Bloom), lístky se jeden po druhém zbarví, květ barvu vlije měkkou vlnou do lusku až ke stopce a odkvete; zůstane jizvička. |
| Význam | Rýhy vedou barvu; čistá čárová řeč všech značek. | Promíchání doslova: vanilka jako mléko, do kterého se míchá barva. „Vivid“. | Vanilka je plod orchideje; květ je paleta, ze které se lusk zbarví. |
| Síla | Nejklidnější, nejbezpečnější, nejlépe sedí k hrušce a švestce. | Nejvíc WOW, přitom měkké a bez efektů navíc. | Nejvíc příběhu. |
| Slabina | Nejméně překvapivá. | Měkké barevné skvrny jsou jinde v řadě značek nové (dosud jen čáry a tečky). | Nejvíc prvků; květ, který odkvete, může působit jako ztráta; nejblíž kýči. |

**Doporučení: B · Inkoust v mléce.** Nejlépe nese název (Vivid, barva se opravdu míchá), na splashi působí nejsilněji a přitom zůstává tiché: žádné jiskry, žádná smyčka, jeden odlesk. Generátor ji proto zapisuje jako výchozí `vanilla.svg`. Kdyby měla být značka v řadě konzervativnější, je náhradou A; z C lze převzít orchidej jako drobnost, ne jako hlavní pohyb.

## Snímky

Časová osa variant (nahoře světlý, dole tmavý motiv):

![A · Tahy](prototypes/vanilla-mark/strands-frames.png)
![B · Inkoust v mléce](prototypes/vanilla-mark/swirl-frames.png)
![C · Z květu orchideje](prototypes/vanilla-mark/orchid-frames.png)

Galerie, hotový stav:

![Varianty ve světlém motivu](prototypes/vanilla-mark/gallery-variants-light.png)
![Varianty v tmavém motivu galerie](prototypes/vanilla-mark/gallery-variants-dark.png)

Splash po aktualizaci (B), uprostřed míchání a hotový:

![Splash, míchání](prototypes/vanilla-mark/splash-mixing-light.png)
![Splash, míchání, tmavý motiv](prototypes/vanilla-mark/splash-mixing-dark.png)
![Splash, hotový](prototypes/vanilla-mark/splash-light.png)

Malé velikosti (ikona 20 px v hlášce o verzi, 16–64 px, ikona v záložce):

![Malé velikosti](prototypes/vanilla-mark/small-sizes-light.png)

Omezený pohyb: bez míchání a odlesku, jen prolnutí do hotové duhy za 160 ms:

![Omezený pohyb](prototypes/vanilla-mark/swirl-reduced.png)

## Pravidla, která značka drží

- Animuje se jen `transform`, `opacity` a `stroke-dashoffset` (`tooling/release-notes.test.mjs`); generátor to při každém běhu ověří sám. Barva se proto nemění: vanilkový a duhový lusk jsou dvě vrstvy a míchání je to, co duhovou vrstvu odkrývá (tahy, kapky v ořezu lusku, maska s měkkou hranou).
- Klidový stav každého pravidla je hotová duha, takže `prefers-reduced-motion` i `[data-still]` (Omezit animace v Atlasu, ReleaseMark) jen zastaví animace a celou značku prolnou za 160 ms.
- Přechody (gradienty) se odkazují z atributů, ne z pravidel stylu: pravidla všech kopií značky na stránce jsou jeden styl, takže `url()` v pravidle by všechny kopie navázal na přechod té poslední (ReleaseMark dává každé kopii vlastní id).
- Easingy jsou tokeny z `motion.css` (`--atlas-ease-out`, `--atlas-ease-inout`, `--atlas-ease-travel`) s hodnotou pro samostatné SVG; časy jsou časová osa kresby jako u ostatních značek.
- Tmavý motiv: vanilkové barvy přepíná předek s `data-mode="dark"`, duha je stejná, výplň o něco sytější.

## Otevřené

- Ikona 20 px: ReleaseMark ořezává okraj (160 %); lusk se do ořezu vejde, ale v 16 px je to už jen barevná čárka. Pro favicon by stálo za zvážení zjednodušení (bez rýh, silnější obrys).
- Po výběru: popis verze `release-notes/5.3.0.md` s `codename: Vivid Vanilla` a `mark: vanilla`, věta do `assets/brand/README.md` a odstranění nevybraných variant z galerie.
