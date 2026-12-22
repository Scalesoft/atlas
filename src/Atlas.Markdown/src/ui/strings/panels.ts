import { registerMarkdownStrings } from '../strings'

/** Keys of the `panels` section: the source panel, the draft confirmation and the notices of the views a host opens on purpose. */
export interface PanelsStrings {
  /** Shown in place of a view whose chunk failed to download; rendering the view again retries. */
  historyLoadError: string
  sourceLoadError: string
  reviewLoadError: string
  discardAndContinue: string
  continueEditing: string
  sourceAriaLabel: string
  fallbackAriaLabel: (label: string) => string
  preparing: string
  editorFailed: string
  readOnly: string
  saving: string
  loadFailed: string
  noticeSaved: string
  noticeUnchanged: string
  noticeInvalid: string
  noticeConflict: string
  noticeLiveEdits: string
  noticeChanged: string
  noticeError: string
  noticeUnavailable: string
  reloadCurrent: string
  mergeCurrent: string
  noticeMerged: string
  noticeMergeConflicts: string
  reloadConfirmMessage: string
  discardDraftAndLoad: string
  diagnosticsLabel: string
  errorKind: string
  warningKind: string
  diagnosticLine: (line: number, message: string) => string
  dirtyHint: string
  /** The toolbar's status of unsaved work, a few words. */
  dirtyStatus: string
  discardChanges: string
  /** A kept draft found on open (`when`: its time, or date and time): made on the page as it is, or on an older one. */
  backupFound: (when: string) => string
  backupFoundStale: (when: string) => string
  restoreBackup: string
  dropBackup: string
}

export const panelsStrings: PanelsStrings = registerMarkdownStrings('panels', {
  historyLoadError: 'Historii stránky se nepodařilo načíst. Zkontrolujte připojení a otevřete historii znovu.',
  sourceLoadError: 'Zdroj stránky se nepodařilo načíst. Zkontrolujte připojení a otevřete zdroj znovu.',
  reviewLoadError: 'Kontrolu sekcí se nepodařilo načíst. Zkontrolujte připojení a otevřete ji znovu.',
  discardAndContinue: 'Zahodit',
  continueEditing: 'Zůstat',
  sourceAriaLabel: 'Zdroj stránky',
  fallbackAriaLabel: label => `${label} (jen pro čtení)`,
  preparing: 'Připravuje se zdroj stránky…',
  editorFailed: 'Editor zdroje se nepodařilo načíst. Text zůstává dostupný jen pro čtení.',
  readOnly: 'Zdroj stránky je jen pro čtení.',
  saving: 'Ukládá se zdroj stránky…',
  loadFailed: 'Zdroj stránky se nepodařilo připravit. Zkuste to znovu; když to nepomůže, upravte stránku v editoru.',
  noticeSaved: 'Zdroj stránky byl uložen.',
  noticeUnchanged: 'Obsah stránky se nezměnil.',
  noticeInvalid: 'Zdroj obsahuje chyby. Opravte je a použijte změny znovu.',
  noticeConflict: 'Stránku mezitím uložil někdo jiný. Návrh zůstává zachovaný; slučte jej s aktuální verzí a použijte znovu.',
  noticeLiveEdits: 'Na stránce jsou neuložené živé úpravy jiných uživatelů. Návrh zůstává zachovaný; zkuste jej použít znovu později.',
  noticeChanged: 'Stránka se mezitím změnila a návrh vychází ze starší verze. Slučte jej s aktuální verzí, nebo jej zahoďte a načtěte aktuální.',
  noticeError: 'Uložení se nepodařilo. Návrh zůstává zachovaný.',
  noticeUnavailable: 'Aktuální verzi stránky se nepodařilo převést na zdroj. Zkuste ji načíst znovu.',
  reloadCurrent: 'Načíst aktuální verzi',
  mergeCurrent: 'Sloučit s aktuální verzí',
  noticeMerged: 'Sloučeno s aktuální verzí.',
  noticeMergeConflicts: 'Některé vaše změny se překrývají se změnami na stránce. Kolize jsou v textu vyznačené: v každé ponechte správný text a smažte značky.',
  reloadConfirmMessage: 'Načtení aktuální verze stránky zahodí rozpracovaný návrh zdroje.',
  discardDraftAndLoad: 'Zahodit návrh a načíst',
  diagnosticsLabel: 'Problémy ve zdroji',
  errorKind: 'Chyba',
  warningKind: 'Upozornění',
  diagnosticLine: (line, message) => `Řádek ${line}: ${message}`,
  dirtyHint: 'Použít nahradí stránku zdrojem jako novou revizi.',
  dirtyStatus: 'Neuložené změny',
  discardChanges: 'Zahodit změny',
  backupFound: when => `Našel se neuložený návrh zdroje z ${when}.`,
  backupFoundStale: when => `Našel se neuložený návrh zdroje z ${when}. Stránka se od té doby změnila: obnovený návrh před použitím sloučíte s aktuální verzí.`,
  restoreBackup: 'Obnovit návrh',
  dropBackup: 'Zahodit zálohu',
} satisfies PanelsStrings)
