import { registerMarkdownStrings } from '../strings'

/** Default (Czech) text for the `source` section of `MarkdownStrings` (see ../strings.ts). */
export interface SourceStrings {
  /** Shown in the source-editor skeleton once loading Monaco takes longer than ~300 ms. */
  loadingLabel: string

  // Node-kind words used to build a protected block's label ("Chráněný blok: <kind> „<title>“").
  kindParagraph: string
  kindHeading: string
  kindBulletList: string
  kindOrderedList: string
  kindTaskList: string
  kindBlockquote: string
  kindCodeBlock: string
  kindTable: string
  kindImage: string
  kindHorizontalRule: string
  kindCallout: string
  kindChart: string
  kindContactCard: string
  kindAttachment: string
  kindOpenapi: string
  kindMathBlock: string
  kindDiagram: string
  kindTableOfContents: string
  /** A list item or table cell protected alone inside its editable list or table (P7). */
  kindListItem: string
  kindTaskItem: string
  kindTimedItem: string
  kindTableCell: string
  /** Fallback label for a node type with no dedicated word above, e.g. "Blok myNode". */
  kindUnknown: (type: string) => string

  sourceTooLarge: string
  /** `[[Název]]` that names no page the reader may link, kept as text (the server's MCP warning). */
  pageLinkMissing: (title: string) => string
  /** `[[Název]]` that names several pages, kept as text. */
  pageLinkAmbiguous: (title: string) => string
  /** `[[Název]]` whose pages could not be looked up (offline), kept as text. */
  pageLinkUnchecked: (title: string) => string
  /** "Výsledný dokument není platný: {message}" when the edited source no longer parses back. */
  invalidResultDocument: (message: string) => string
  /** "Markdown nelze načíst: {message}" for a segment that fails to parse. */
  markdownParseFailed: (message: string) => string
  /** A known protected fence id found inside another, unclosed code fence. */
  protectedBlockInsideUnclosedCode: (id: string, fenceLine: number, fenceMarker: string) => string
  /** A code fence that runs to the end of the page. */
  unclosedCode: (fenceLine: number, fenceMarker: string) => string
  /** A line opening a fence with a language inside a code fence it cannot close. */
  fenceInsideCode: (fenceLine: number, line: string, fenceMarker: string) => string
  protectedLanguageReserved: string
  /** An `md-protected` fence id in the text that the session never protected. */
  unknownProtectedBlock: (id: string) => string
  /** A protected item or cell's marker that no longer stands as the whole item or cell of a list or table (P7). */
  protectedItemMisplaced: (id: string) => string
  /** The line of a protected item or cell changed beside its marker: a task's box, a cell's span. */
  protectedItemStateChanged: (id: string) => string
  /** A protected fence id repeated a second time in the text. */
  duplicateProtectedBlock: (id: string, firstLine: number) => string
  /** A protected fence whose label line no longer matches the block. */
  protectedBlockContentChanged: (id: string, label: string) => string
  /** A protected fence missing its closing line. */
  protectedBlockMustClose: (id: string) => string
  unknownHeadingId: (id: string) => string
  /** The marker lines of a merge conflict (`<<<<<<< Váš návrh`, `>>>>>>> Aktuální verze`): the reader's draft and the current page. */
  mergeYours: string
  mergeCurrent: string
  /** A conflict marker left in the text: Apply refuses it. */
  mergeConflict: string
  duplicateHeadingId: (id: string) => string
  headingNameRemoved: (id: string) => string

  /** Rejection message/live-region announcement, e.g. "…Vyberte celý blok (Ctrl+Shift+B) a smažte…". */
  protectedEditRejectedMessage: (shortcut: string) => string
  selectProtectedBlockLabel: string
  /** Hover/glyph-margin tooltip markdown for a protected block. */
  protectedBlockHover: (label: string, shortcut: string) => string
  /** Words of the page source's suggestion list (Ctrl+Space, after a fence, `> [` or `[[`). */
  completion: SourceCompletionLabels
}

/** Words of the page source's suggestion list (source/markdownCompletion.ts keeps the same Czech defaults for hosts without a dictionary). */
export interface SourceCompletionLabels {
  codeBlock: string; language: string; table: string; chart: string; contact: string; overview: string; toc: string; diagram: string
  math: string; callout: string; note: string; tip: string; important: string; warning: string; caution: string; heading: string
  bulletList: string; orderedList: string; taskList: string; timedList: string; quote: string; rule: string; page: string
  openapi: string; concealed: string
}

export const sourceStrings: SourceStrings = registerMarkdownStrings('source', {
  loadingLabel: 'Načítá se editor zdroje…',

  kindParagraph: 'Odstavec',
  kindHeading: 'Nadpis',
  kindBulletList: 'Seznam',
  kindOrderedList: 'Číslovaný seznam',
  kindTaskList: 'Seznam úkolů',
  kindBlockquote: 'Citace',
  kindCodeBlock: 'Blok kódu',
  kindTable: 'Tabulka',
  kindImage: 'Obrázek',
  kindHorizontalRule: 'Oddělovač',
  kindCallout: 'Zvýraznění',
  kindChart: 'Graf',
  kindContactCard: 'Kontakty',
  kindAttachment: 'Příloha',
  kindOpenapi: 'API',
  kindMathBlock: 'Matematický vzorec',
  kindDiagram: 'Diagram',
  kindTableOfContents: 'Obsah dokumentu',
  kindListItem: 'Položka seznamu',
  kindTaskItem: 'Úkol',
  kindTimedItem: 'Časová položka',
  kindTableCell: 'Buňka',
  kindUnknown: type => `Blok ${type}`,

  sourceTooLarge: 'Zdroj stránky je příliš velký (nejvýše 5 MiB).',
  pageLinkMissing: title => `Odkaz [[${title}]] nebyl převeden: stránka nebyla nalezena. Zůstane textem.`,
  pageLinkAmbiguous: title => `Odkaz [[${title}]] nebyl převeden: názvu odpovídá více stránek. Zůstane textem; vložte odkaz přes nabídku po [[.`,
  pageLinkUnchecked: title => `Odkaz [[${title}]] nebyl převeden: stránky se nepodařilo vyhledat. Zůstane textem; zkuste Použít znovu.`,
  invalidResultDocument: message => `Výsledný dokument není platný: ${message}`,
  markdownParseFailed: message => `Markdown nelze načíst: ${message}`,
  protectedBlockInsideUnclosedCode: (id, fenceLine, fenceMarker) =>
    `Chráněný blok „${id}“ je uvnitř neuzavřeného bloku kódu z řádku ${fenceLine}. Uzavřete blok kódu řádkem ${fenceMarker}.`,
  unclosedCode: (fenceLine, fenceMarker) =>
    `Blok kódu z řádku ${fenceLine} není uzavřený, takže kódem je i text za ním. Uzavřete ho řádkem ${fenceMarker}.`,
  fenceInsideCode: (fenceLine, line, fenceMarker) =>
    `Řádek ${line} blok kódu z řádku ${fenceLine} neuzavře (uzavírací řádek nemá jazyk), takže text za ním zůstane kódem. Uzavřete blok kódu řádkem ${fenceMarker} před ním, nebo má-li ukázka obsahovat ohraničení, ohraničte ji delším ${fenceMarker[0]!.repeat(fenceMarker.length + 1)}.`,
  protectedLanguageReserved: 'Jazyk „md-protected“ je vyhrazen pro chráněné bloky. Chráněný blok začíná na začátku řádku přesně jako ```md-protected <id>; pro ukázku kódu zvolte jiný jazyk.',
  unknownProtectedBlock: id => `Neznámý chráněný blok „${id}“. Chráněné bloky nelze vytvářet ani přejmenovávat.`,
  protectedItemMisplaced: id => `Chráněná položka „${id}“ smí stát jen sama jako celá položka seznamu nebo buňka tabulky nejvyšší úrovně stejného druhu. Vraťte ji tam, nebo smažte celou položku.`,
  protectedItemStateChanged: id => `Chráněná položka „${id}“ se mění jen celá: její zaškrtnutí ani rozpětí buňky nelze upravit v textu. Vraťte je, nebo položku smažte a napište znovu.`,
  duplicateProtectedBlock: (id, firstLine) => `Chráněný blok „${id}“ je v textu podruhé (poprvé na řádku ${firstLine}). Chráněný blok lze přesunout nebo smazat, ne duplikovat.`,
  protectedBlockContentChanged: (id, label) => `Obsah chráněného bloku „${id}“ byl změněn. Vraťte původní řádek „${label}“, nebo smažte celý blok.`,
  mergeYours: 'Váš návrh',
  mergeCurrent: 'Aktuální verze',
  mergeConflict: 'Nevyřešená kolize sloučení: ponechte správný text a smažte značky <<<<<<<, ======= a >>>>>>>.',
  unknownHeadingId: id => `Nadpis s ID „${id}“ na stránce není. Nový nadpis pište bez {#…}; ID existujícího nadpisu neměňte.`,
  headingNameRemoved: id => `Nadpis „${id}“ by přišel o své ID a s ním o stav požadavku nebo dřívější názvy: vraťte {#${id} …}, nebo smažte celý nadpis.`,
  duplicateHeadingId: id => `ID nadpisu „${id}“ je v textu dvakrát. Každý nadpis má své ID; kopii pište bez {#…}.`,
  protectedBlockMustClose: id => `Chráněný blok „${id}“ musí končit řádkem \`\`\` hned za svým textem; jeho obsah nelze upravovat.`,

  protectedEditRejectedMessage: shortcut => `Chráněný blok nelze upravovat po částech. Vyberte celý blok (${shortcut}) a smažte nebo přesuňte ho vcelku.`,
  selectProtectedBlockLabel: 'Vybrat chráněný blok',
  protectedBlockHover: (label, shortcut) => `**Chráněný blok** · ${label}\n\nLze ho jen celý smazat nebo přesunout. ${shortcut} vybere celý blok.`,
  completion: {
    codeBlock: 'Blok kódu', language: 'Jazyk bloku kódu', table: 'Tabulka', chart: 'Graf', contact: 'Kontakt', overview: 'Přehled',
    toc: 'Obsah dokumentu', diagram: 'Diagram', math: 'Vzorec', callout: 'Informační box', note: 'Poznámka', tip: 'Tip',
    important: 'Důležité', warning: 'Upozornění', caution: 'Pozor', heading: 'Nadpis', bulletList: 'Odrážky',
    orderedList: 'Číslovaný seznam', taskList: 'Úkoly', timedList: 'Časová odrážka', quote: 'Citace', rule: 'Vodorovná čára',
    page: 'Odkaz na stránku', openapi: 'Specifikace OpenAPI', concealed: 'Skrytý obsah',
  },
} satisfies SourceStrings)
