import { plural, translate } from ".";

/** The requirements Kanban (level K of the overview, plan 5.3 § 7c): its texts load with the board, not with every page. The Czech source. */
const cs = {
  board: "Požadavky podle stavu",
  switcher: "Sloupec Kanbanu",
  custom: (state: string) => `Vlastní stav, počítá se jako ${state}`,
  dropHere: "Sem přetáhnout",
  add: "Požadavek",
  addLabel: (column: string) => `Nový požadavek ve sloupci ${column}`,
  addPlaceholder: "Název požadavku, Enter",
  card: (title: string) => `${title}. Otevřít; šipky mezi kartami, Alt+šipka přesune do sousedního sloupce`,
  stateChip: (state: string) => `Stav: ${state}. Změnit…`,
  deadline: "Termín",
  overdue: "Po termínu",
  due: (date: string) => `do ${date}`,
  late: (date: string) => `po ${date}`,
  blocked: "blokováno",
  blockedBy: "blokováno: ",
  askBlocked: (title: string) => `Kdo a co blokuje „${title}“?`,
  blockerWho: "Kdo blokuje",
  blockerReason: "Co blokuje",
  blockerHint: "Enter uloží, Esc přesun vrátí",
  where: (title: string, column: string) => `„${title}“ je ve sloupci ${column}.`,
  cards: (n: number) => plural(n, { one: "# karta", few: "# karty", other: "# karet" }),
  noNotes: "Bez poznámek.",
  today: "dnes",
  inDays: (days: string) => `za ${days}`,
  lateDays: (days: string) => `${days} po termínu`,
  since: (date: string) => `od ${date}`,
  dependsOn: "Závisí na",
  waitedBy: "Čeká na něj",
  dock: "Požadavek",
  showInPage: "Ukázat ve stránce (M)",
  dockNote: "Stav, strana, závislosti, blokace a poznámky se upravují v nadpisu požadavku ve stránce.",
  gone: "Požadavek už na stránce není.",
};

export type ProjectorKanbanMessages = typeof cs;

export default translate(cs, { en: () => import("./projector-kanban.en") });
