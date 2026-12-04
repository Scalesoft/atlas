# Atlas 5.4 — roadmapa (rozpracováno)

Stav: **otevřeno 2026-12-04**, obsah se teprve skládá. Nic se zatím nestaví.

Kódové jméno: **Woven Wolfberry** (kustovnice, goji). Značka: `wolfberry` — větvička s bobulemi a motivem diagramu
(prototyp v session `codename-54`, větev `claude/atlas-5-4-mark-8d944f`).

Obsah verze:

1. **Editor diagramů** (§ 1) — jediné téma (rozhodnutí vlastníka 2026-12-04).

## 1. Editor diagramů

### Dnešní stav (blok Diagram, Mermaid)

- Zdroj je holá textarea, náhled pod ní; při chybě zůstane poslední platný náhled.
- Chyba je surový výstup parseru Mermaid („Parse error on line 5 … Expecting 'AMP', 'COLON', … got 'PS'“): bez místa ve zdroji,
  bez lidského vysvětlení.
- Vložení textu snadno zdvojí zdroj (na snímku vlastníka se za `class D,F,M` přilepilo `Diagram (Mermaid):` a celý zdroj znovu).

### Cíl

Psát kód zůstává hlavní cestou a nic se v něm neomezuje. Kolem něj:

- zvýraznění syntaxe, chyba přímo na řádku s českým vysvětlením a návrhem opravy,
- doplňování (typy diagramů, id uzlů, šipky), náhled vedle zdroje, klik v náhledu skočí na řádek,
- ochrana proti zdvojení při vložení,
- lehká přímá manipulace („tahátka“): co jde zapsat zpět do zdroje (popisky, nové hrany a uzly, pořadí). Rozsah určí analýza.

### Mermaid a tabule: odděleně (rozhodnutí vlastníka 2026-12-04)

Podklad: [diagrams-5.4-analysis.md](diagrams-5.4-analysis.md). Mermaid (text v dokumentu, deset typů, automatické rozvržení)
a tabule (polohy, živé objekty) zůstávají dva systémy. Styk už existuje: diagram je na tabuli blok `block`, takže lepší
editor dostanou tabule bez další práce. Bez migrace dat a beze změny serveru.

### Rozsah 5.4 (analýza § 5, ≈ 12–15 dní)

1. Ochrana vložení a detekce dvou diagramů (§ 4.3).
2. Chyby na řádku česky s návrhem opravy (§ 4.2).
3. Monaco ze sdíleného `./source`, zvýraznění, sdílená historie, vzdálené změny bez skoku kurzoru; textarea na telefonu (§ 4.1, § 4.4).
4. Doplňování (§ 4.4).
5. Náhled vedle zdroje, klik → řádek (§ 4.5).
6. Tahátka pro vývojový diagram: přejmenovat, spojit, „+“, směr (§ 4.6).
7. Testy, galerie, rozhodnutí editoru a `content-modules.md`.

Rozhodnuto 2026-12-04: **Monaco**, které už máme (sdílený chunk se Zdrojem stránky a OpenAPI), žádný druhý editor kódu.
Vlastník chce, aby editor působil **rozumně hezky živě**: náhled se mění za psaní plynule (prolnutí, bez bliknutí a skoku
výšky), chyba se objeví a zmizí s animací u řádku, nic neskáče; jen tokeny z `motion.css` a omezený pohyb podle AGENTS.md.

Rozhodnuto 2026-12-04: tahátka jen pro vývojový diagram (přejmenovat, spojit, „+“, směr); v otevřeném editoru je náhled
inline SVG (kvůli kliknutí), čtenář dál dostává obrázek.

## Později

- Převod vývojového diagramu na tabuli a opačně tabule → Mermaid.
- Popisek diagramu v Markdownu.
- Souběžné psaní do jednoho zdroje po znacích (`Y.Text`).
- Kontrola syntaxe Mermaid při zápisu přes MCP.
- Tahátka pro další typy diagramů.
