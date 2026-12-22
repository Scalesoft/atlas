import { registerMarkdownStrings, type MarkdownStrings } from '../../core'
import type { ChartsEntryKey } from './strings'
import type { ChartsDialectKey } from './markdown'
import './strings'

/** Default (Czech) text of the `charts` section that only the lazy runtime renders. */
export const chartsStrings: MarkdownStrings['charts'] = registerMarkdownStrings('charts', {
  hintBar: 'Porovnání hodnot',
  hintLine: 'Vývoj a trendy',
  hintPie: 'Podíly na celku',
  hintDoughnut: 'Podíly s volným středem',
  typeLabel: 'Typ grafu',
  kindGroupAriaLabel: 'Druh grafu',
  visualAriaLabel: (kindLabel, title) => `${kindLabel} graf: ${title}. Hodnoty jsou v tabulce dat.`,
  renderFailed: 'Graf se nepodařilo vykreslit. Data zůstávají dostupná v tabulce.',
  sourceMissing: 'Zdrojová tabulka byla odstraněna. Zobrazují se poslední platná data.',
  sourceInvalid: 'Vybrané buňky chybí, jsou sloučené nebo obsahují neplatné hodnoty. Zobrazují se poslední platná data.',
  retryRender: 'Znovu načíst graf',
  titleFieldLabel: 'Název grafu',
  showSourceButton: 'Data z tabulky na stránce',
  detachButton: 'Odpojit od tabulky',
  titleEditLabel: 'Upravit název grafu',
  draftCellRemoved: texts => `Řádek nebo sloupec mezitím někdo odebral nebo změnil. Nezapsaná hodnota: ${texts}`,
  pasteClipped: 'Vložila se jen část: graf pojme nejvýše 200 řádků, 20 datových řad a 2 000 znaků v buňce.',
  draftWaiting: texts => `Nezapsaná hodnota: ${texts}`,
  newSeriesName: index => `Řada ${index}`,
} satisfies Omit<MarkdownStrings['charts'], ChartsEntryKey | ChartsDialectKey>)
