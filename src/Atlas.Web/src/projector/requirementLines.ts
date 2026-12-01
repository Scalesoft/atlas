import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { historyStamp, historyText } from "./requirementHistory";
import { headingRequirements, inlineText, linkTarget, requirementSections, type RequirementSection } from "./requirementHeading";
import { dependencyCycle } from "./requirementModel";
import { blockedText, blockedWord, historyList } from "./requirementOverview";

/*
 * The lines under a requirement heading (5.3, docs/projector-interactions-5.3.md): „Kdo“ (the heading's party), „Závisí na“ (the
 * dependency line), „Blokuje“ (the other requirements' dependency lines, read backwards) and „Blokováno“ (the newest „Blokováno:“
 * record of the history, R3). Only how today's text shows and is written: the schema does not change. This file is the rules, no view.
 */

/** Who blocks a requirement, what and since when, as the „Blokováno“ line reads it. */
export interface Blocker { readonly who: string; readonly reason: string; readonly since: string }

/**
 * The history line a blocker is (R3): „25. 11. 2026 — Blokováno: kdo — co“; the date is „od“, before the first „ — “ who, after it
 * what; without a who only the reason. `time` keeps a record's clock when it is rewritten on its day.
 */
export function blockerRecord(blocker: Blocker, time?: string): string {
  const body = blocker.who ? `${blocker.who} — ${blocker.reason}`.trimEnd() : blocker.reason;
  return historyText(body ? `${blockedWord}: ${body}` : blockedWord, { date: blocker.since, ...(time ? { time } : {}) });
}

/** A history line „<date> — Blokováno: …“ read back; null for any other line. A record without a dash is only the reason. */
export function readBlocker(record: string): Blocker | null {
  const stamp = historyStamp(record), rest = stamp ? record.slice(stamp.textStart).trim() : "";
  const body = stamp ? blockedText(rest) : null;
  if (!stamp || body === null) return null;
  const dash = body.search(/\s—(\s|$)/);
  return { who: dash < 0 ? "" : body.slice(0, dash).trim(), reason: (dash < 0 ? body : body.slice(dash + 2)).trim(), since: stamp.date };
}

/**
 * The newest „Blokováno“ record of a section (by its date and time, of equal ones the first: new records go on top) and where its text is.
 * `plain`: the record is unmarked text only, so the line may rewrite it; one with a contact or marks keeps them and gets a new record on top.
 */
export interface BlockerEntry { readonly blocker: Blocker; readonly time?: string; readonly from: number; readonly to: number; readonly plain: boolean }
export function sectionBlocker(doc: PMNode, section: RequirementSection): BlockerEntry | null {
  let found: BlockerEntry | null = null, at = "";
  const start = section.headingPos + doc.nodeAt(section.headingPos)!.nodeSize;
  doc.nodesBetween(start, section.end, (node, pos) => {
    if (historyList(node.type.name)) node.forEach((item, offset) => {
      const line = item.firstChild, text = line ? inlineText(line).trim() : "", blocker = readBlocker(text), stamp = blocker && historyStamp(text);
      const when = stamp ? `${stamp.date} ${stamp.time ?? ""}` : "";
      if (!blocker || !line || (found && when <= at)) return;
      const from = pos + 1 + offset + 2;
      let plain = true;
      line.forEach(child => { plain &&= child.isText && !child.marks.length; });
      found = { blocker, ...(stamp!.time ? { time: stamp!.time } : {}), from, to: from + line.content.size, plain };
      at = when;
    });
    return false;
  });
  return found;
}

/** The requirements of this page whose dependency line names requirement `id` („Blokuje“ seen from `id`), in page order. */
export function dependentsOf(doc: PMNode, id: string, pageId?: string): RequirementSection[] {
  const page = pageId?.toLowerCase(), ids = new Set(requirementSections(doc).map(section => section.id));
  const here = (target: { pageId: string; headingId: string }) => page ? target.pageId.toLowerCase() === page : ids.has(target.headingId);
  return requirementSections(doc).filter(section => section.id !== id && section.facts.dependencies.some(dependency => dependency.headingId === id && here(dependency)));
}

/** `from` depends on `to`, or `from` blocks `to` (then `to` depends on `from`): whose line gets the link, and to what. */
export type LinkDirection = "requires" | "blocks";
export const linkEdge = (from: string, to: string, direction: LinkDirection) => direction === "requires" ? { holder: from, target: to } : { holder: to, target: from };

/** The titles of the circle a link on this page would close, or null: the line refuses it and says why. */
export function linkCycle(doc: PMNode, from: string, to: string, direction: LinkDirection, pageId?: string): string[] | null {
  const { holder, target } = linkEdge(from, to, direction), items = headingRequirements(doc, pageId), titles = new Map(items.map(item => [item.id, item.title || item.id]));
  const path = dependencyCycle(items, holder, target);
  return path && [holder, ...path].map(key => titles.get(key) ?? key);
}

/**
 * Removes the link to `target` from requirement `holder`'s dependency line with the „, “ after it (before it, for the last). Anything else in
 * the line stays; the editor's rules then remove a line left without links or make one with text a note again (requirementHeadingView.ts Rules).
 */
export function removeDependency(tr: Transaction, holder: string, target: { headingId: string; pageId: string }) {
  const section = requirementSections(tr.doc).find(item => item.id === holder);
  const line = section?.depsPos === undefined ? null : tr.doc.nodeAt(section.depsPos);
  if (!section || !line) return false;
  let at = -1, index = -1;
  line.forEach((child, offset, childIndex) => {
    const linked = at < 0 && child.type.name === "pageReference" ? linkTarget(child.attrs.id, child.attrs.url) : null;
    if (linked?.headingId === target.headingId && linked.pageId === target.pageId.toLowerCase()) { at = section.depsPos! + 1 + offset; index = childIndex; }
  });
  if (at < 0) return false;
  const next = index + 1 < line.childCount ? line.child(index + 1) : null, previous = index ? line.child(index - 1) : null;
  const size = line.child(index).nodeSize;
  if (next?.isText && next.text!.startsWith(", ")) tr.delete(at, at + size + 2);
  else if (previous?.isText && previous.text!.endsWith(", ")) tr.delete(at - 2, at + size);
  else tr.delete(at, at + size);
  return true;
}

/**
 * Where a new requirement made from a dependency goes (R5): at the end of the section the requirement is in, before the next heading
 * above its own level (its group: the requirements under one plain heading), else at the document's end.
 */
export function groupEnd(doc: PMNode, section: RequirementSection): number {
  const level = section.facts.level;
  let end = doc.content.size;
  doc.forEach((node, pos) => {
    if (end === doc.content.size && pos > section.headingPos && node.type.name === "heading" && Number(node.attrs.level) < level) end = pos;
  });
  return end;
}
