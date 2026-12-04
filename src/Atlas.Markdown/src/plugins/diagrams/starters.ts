// `/diagram sekvence`: a starting diagram of that kind; matched by the Czech row title or the Mermaid word. Also the whole first
// diagram completion offers in an empty source (monacoSetup.ts).
export const diagramStarters = {
  flowchart: { names: ['tok', 'proces'], source: 'flowchart LR\n  A[Začátek] --> B[Konec]' },
  sequence: { names: ['sekvence'], source: 'sequenceDiagram\n  Klient->>Server: Požadavek\n  Server-->>Klient: Odpověď' },
  class: { names: ['tridy'], source: 'classDiagram\n  Zakaznik --> Objednavka\n  class Objednavka {\n    +cislo\n  }' },
  state: { names: ['stavy'], source: 'stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Hotovo\n  Hotovo --> [*]' },
  gantt: { names: ['harmonogram'], source: 'gantt\n  dateFormat YYYY-MM-DD\n  Návrh :a1, 2026-01-05, 5d\n  Vývoj :after a1, 10d' },
} as const
