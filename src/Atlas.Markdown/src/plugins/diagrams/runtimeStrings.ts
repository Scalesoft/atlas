import { registerMarkdownStrings, type MarkdownStrings } from '../../core'
import type { DiagramsEntryKey } from './strings'
import './strings'

/** Default (Czech) text of the `diagrams` section that only the lazy runtime renders. */
export const diagramsStrings: MarkdownStrings['diagrams'] = registerMarkdownStrings('diagrams', {
  sourceSummary: 'Zdroj diagramu',
  sourceLabel: 'Zdroj Mermaid',
  hideSource: 'Hotovo',
  sourceEditorTitle: 'Mermaid',
  captionLabel: 'Popisek',
  captionPlaceholder: 'Volitelný popisek diagramu',
  editHint: 'Náhled se mění za psaní. Esc zavře, Ctrl+Z vrátí.',
  emptySource: 'Napište zdroj Mermaid pro zobrazení diagramu.',
  invalidSource: 'Neplatný zdroj.',
  renderFailed: (message, keptPreviousImage) => `${keptPreviousImage ? 'Zobrazuje se poslední platný náhled. ' : ''}Diagram nelze vykreslit: ${message}`,
  saveFailed: 'Zdroj nelze uložit.',
  problemAt: (line, message) => `Řádek ${line}: ${message}`,
  problemTwoDiagrams: line => `Zdroj obsahuje dva diagramy, druhý začíná na řádku ${line}. Nejspíš se vložil podruhé.`,
  problemDirective: 'Konfigurační direktivy %%{…}%% Atlas nepovoluje; vzhled diagramu nastavuje sám.',
  problemFrontMatter: 'Úvodní blok „---“ (front matter) Atlas nepovoluje.',
  problemAngle: 'Znak „<“ hned před písmenem vypadá jako HTML, které diagram nesmí obsahovat. Napište ho jako #lt; nebo dejte mezeru.',
  problemUnknownType: 'První řádek neurčuje typ diagramu. Začněte třeba „flowchart LR“, „sequenceDiagram“ nebo „gantt“.',
  problemUnfinished: 'Zdroj končí uprostřed zápisu: chybí třeba cíl šipky nebo uzavírací závorka.',
  problemGeneric: 'Mermaid tomuto zápisu nerozumí.',
  problemUnexpected: (what, expected, quotable) => `Tady Mermaid nečeká ${what}${expected.length ? `; čeká třeba ${expected.length > 1 ? `${expected.slice(0, -1).join(', ')} nebo ${expected.at(-1)}` : expected[0]}` : ''}.${quotable ? ' Text se závorkou dejte do uvozovek.' : ''}`,
  fixKeepFirst: 'Ponechat jen první',
  fixQuote: 'Dát text do uvozovek',
  tokenNode: 'název uzlu',
  tokenLineEnd: 'konec řádku',
  tokenEnd: 'konec zdroje',
  tokenArrow: 'šipku',
  tokenString: 'text v uvozovkách',
  tokenText: 'text',
  tokenDiagram: 'začátek dalšího diagramu',
  pasteReplaced: 'Vložený diagram nahradil zdroj. Ctrl+Z vrátí původní.',
} satisfies Omit<MarkdownStrings['diagrams'], DiagramsEntryKey>)
