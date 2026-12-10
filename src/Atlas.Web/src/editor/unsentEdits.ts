import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";

/** The top-level blocks `other` changed against `base`: the base range [from, to) and what stands there now. Null when equal. */
function changeOf(base: string[], other: JSONContent[]) {
  const keys = other.map(block => JSON.stringify(block));
  let from = 0;
  while (from < base.length && from < keys.length && base[from] === keys[from]) from++;
  let tail = 0;
  while (tail < base.length - from && tail < keys.length - from && base[base.length - 1 - tail] === keys[keys.length - 1 - tail]) tail++;
  if (from === base.length - tail && from === keys.length - tail) return null;
  return { from, to: base.length - tail, blocks: other.slice(from, keys.length - tail) };
}

/** Where the blocks base[start, end) stand in `list`; with `edges`, a slice at the document's start or end stays there. */
function matches(base: string[], list: string[], start: number, end: number, edges: boolean) {
  const hits: number[] = [];
  for (let i = 0; i + end - start <= list.length; i++) {
    if (edges && ((start === 0 && i > 0) || (end === base.length && i + end - start < list.length))) continue;
    if (base.slice(start, end).every((key, j) => list[i + j] === key)) hits.push(i);
  }
  return hits;
}

/**
 * Where the base blocks [from, to) stand unchanged in `current`, as the range they cover there: found with their unchanged neighbours
 * (the document's start and end count as neighbours), nearest their old place; when the neighbours changed too, alone (a pure insertion:
 * its neighbour), if they occur once in each document. Identical blocks (empty paragraphs) are not told apart by themselves. Null when
 * that cannot be told.
 */
function locate(base: string[], current: string[], from: number, to: number) {
  const at = (index: number, start: number) => ({ from: index + from - start, to: index + to - start });
  const start = Math.max(0, from - 1), end = Math.min(base.length, to + 1);
  const around = matches(base, current, start, end, true);
  if (around.length) return at(around.reduce((best, i) => (Math.abs(i - start) < Math.abs(best - start) ? i : best)), start);
  const [first, last] = from < to ? [from, to] : from > 0 ? [from - 1, from] : [to, to + 1];
  if (last > base.length) return null;
  const alone = matches(base, current, first, last, false);
  return alone.length === 1 && matches(base, base, first, last, false).length === 1 ? at(alone[0]!, first) : null;
}

/**
 * A shared session that ended with edits the server never took (`[SUPERSEDED]`: the page started again from its revision): the blocks
 * they changed against the session's last acknowledged document, put into the next session's document as text. They go where the
 * blocks they changed still stand unchanged, whatever the server changed elsewhere; where that cannot be told (the server changed those
 * blocks too) they follow right after its change, so nothing typed is lost. Null when there is nothing to put back.
 */
export function reapplyUnsent(acknowledged: JSONContent, local: JSONContent, current: JSONContent): JSONContent | null {
  const keys = (acknowledged.content ?? []).map(block => JSON.stringify(block));
  const mine = changeOf(keys, local.content ?? []);
  if (!mine) return null;
  const now = current.content ?? [];
  const at = locate(keys, now.map(block => JSON.stringify(block)), mine.from, mine.to);
  let content: JSONContent[];
  if (at) content = [...now.slice(0, at.from), ...mine.blocks, ...now.slice(at.to)];
  else {
    const theirs = changeOf(keys, now);
    if (theirs && JSON.stringify(mine.blocks) === JSON.stringify(theirs.blocks)) return null;
    const after = theirs ? theirs.from + theirs.blocks.length : 0;
    content = [...now.slice(0, after), ...mine.blocks, ...now.slice(after)];
  }
  return JSON.stringify(content) === JSON.stringify(now) ? null : { ...current, content };
}

/** A selection as places in the top-level blocks of the document it was made in: the block's index and the offset from its start. */
export type KeptCaret = { doc: ProseMirrorNode; anchor: [number, number]; head: [number, number] };

export function keepCaret(doc: ProseMirrorNode, selection: { anchor: number; head: number }): KeptCaret {
  const place = (pos: number): [number, number] => {
    const $pos = doc.resolve(pos), index = Math.min($pos.index(0), doc.childCount - 1);
    return [index, pos - $pos.posAtIndex(index, 0)];
  };
  return { doc, anchor: place(selection.anchor), head: place(selection.head) };
}

/**
 * A kept selection in another document (a replaced page's new session): in the same block wherever it moved (found as reapplyUnsent
 * finds blocks), else in the block now at its place, as far into it as that block reaches.
 */
export function caretIn(kept: KeptCaret, doc: ProseMirrorNode) {
  const keys = (node: ProseMirrorNode) => Array.from({ length: node.childCount }, (_, i) => JSON.stringify(node.child(i).toJSON()));
  const before = keys(kept.doc), now = keys(doc);
  const pos = ([index, offset]: [number, number]) => {
    const found = locate(before, now, index, index + 1) ?? locate(before, now, index, index);
    const block = Math.min(found?.from ?? index, doc.childCount - 1);
    return doc.resolve(0).posAtIndex(block, 0) + Math.min(offset, doc.child(block).nodeSize - 1);
  };
  return TextSelection.between(doc.resolve(pos(kept.anchor)), doc.resolve(pos(kept.head)), -1);
}
