import type { ContactSkill, SkillItem, SkillVisibility } from "./skillApi";

/** One row of the knowledge editor (plan §4.4): the reader's own record of a topic, in general or in a product. */
export interface EditorRow {
  key: string; topic: string; context: string; level: number | null; note: string; visibility: SkillVisibility; categoryId?: string | null;
  /** What the server holds, null for a row added here. */
  saved: { topic: string; context: string; level: number | null; note: string; visibility: SkillVisibility } | null;
}

let next = 0;
const keyOf = () => `row-${++next}`;

/** The reader's own records of the person as rows: every topic they recorded, with or without a level. */
export const rowsOf = (skills: readonly ContactSkill[]): EditorRow[] => skills.filter(skill => skill.mineRecorded).map(skill => {
  const saved = { topic: skill.name, context: skill.contextName ?? "", level: skill.mine ?? null, note: skill.myNote ?? "", visibility: skill.myVisibility ?? "shared" };
  return { key: keyOf(), ...saved, categoryId: skill.categoryId, saved };
});

export const newRow = (topic: string, level: number | null, visibility: SkillVisibility, categoryId?: string | null): EditorRow =>
  ({ key: keyOf(), topic, context: "", level, note: "", visibility, categoryId, saved: null });

/** „C# 4, Docker 3, Scrum“ or pasted lines: each part a topic with an optional trailing level 1–5. */
export function parseTopics(text: string): { topic: string; level: number | null }[] {
  return text.split(/[,;\n]+/).map(part => part.trim()).filter(Boolean).map(part => {
    const match = /^(.*\S)\s+([1-5])$/.exec(part);
    return match ? { topic: match[1]!, level: Number(match[2]) } : { topic: part, level: null };
  });
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
const changed = (row: EditorRow) => !row.saved || !same(row.topic, row.saved.topic) || !same(row.context, row.saved.context) || row.level !== row.saved.level
  || row.note.trim() !== row.saved.note || row.visibility !== row.saved.visibility;

/** The rows to send: changed and new rows, and removals of the saved rows that went (or were renamed: the old record goes, the new comes). */
export function changesOf(rows: readonly EditorRow[], removed: readonly EditorRow[]): SkillItem[] {
  const items: SkillItem[] = [];
  const gone = [...removed.filter(row => row.saved), ...rows.filter(row => row.saved && (!same(row.topic, row.saved.topic) || !same(row.context, row.saved.context)))];
  for (const row of gone) items.push({ topic: row.saved!.topic, context: row.saved!.context || null, remove: true });
  for (const row of rows.filter(changed)) items.push({ topic: row.topic.trim(), context: row.context.trim() || null, level: row.level, note: row.note.trim() || null, visibility: row.visibility });
  return items;
}

/** The items that put the saved state back (the toast's „Zpět“): the saved rows as they were, the added and renamed ones removed. A row whose
 *  level, note or visibility changed is only written back, so the record stays the same one (its place among the anonymous ratings too). */
export function undoOf(rows: readonly EditorRow[], removed: readonly EditorRow[]): SkillItem[] {
  const items: SkillItem[] = [];
  const moved = (row: EditorRow) => !row.saved || !same(row.topic, row.saved.topic) || !same(row.context, row.saved.context);
  for (const row of rows.filter(row => changed(row) && moved(row))) items.push({ topic: row.topic.trim(), context: row.context.trim() || null, remove: true });
  for (const row of [...rows, ...removed].filter(row => row.saved && (changed(row) || removed.includes(row)))) {
    const saved = row.saved!;
    items.push({ topic: saved.topic, context: saved.context || null, level: saved.level, note: saved.note || null, visibility: saved.visibility });
  }
  return items;
}
