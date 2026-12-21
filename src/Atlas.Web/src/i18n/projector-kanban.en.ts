import { plural } from ".";
import type { ProjectorKanbanMessages } from "./projector-kanban";

const en: ProjectorKanbanMessages = {
  board: "Requirements by state",
  switcher: "Kanban column",
  custom: state => `Custom state, counts as ${state}`,
  dropHere: "Drop here",
  add: "Requirement",
  addLabel: column => `New requirement in the column ${column}`,
  addPlaceholder: "Requirement title, Enter",
  addPaused: "The page cannot be edited right now. The title stays here; press Enter to save it once it can.",
  card: title => `${title}. Open; arrows between cards, Alt+arrow moves to the next column`,
  stateChip: state => `State: ${state}. Change…`,
  deadline: "Deadline",
  overdue: "Overdue",
  due: date => `by ${date}`,
  late: date => `due ${date}`,
  where: (title, column) => `“${title}” is in the column ${column}.`,
  changedMeanwhile: (title, column) => `Someone else changed “${title}” meanwhile; it stays in the column ${column}.`,
  cards: n => plural(n, { one: "# card", other: "# cards" }),
  noNotes: "No notes.",
  today: "today",
  inDays: days => `in ${days}`,
  lateDays: days => `${days} overdue`,
  dock: "Requirement",
  showInPage: "Show in the page (M)",
  dockNote: "State, party, dependencies, blockers and notes are edited in the requirement heading on the page.",
  gone: "The requirement is no longer on the page.",
};

export default en;
