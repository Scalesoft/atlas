import type { Editor } from "@tiptap/core";
import { DOMSerializer, type Node as PMNode } from "@tiptap/pm/model";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import { dispatchMarkdownHistoryOperation, parseMarkdownContent } from "@atlas/markdown/core";
import { onScopeDispose, type Component } from "vue";
import type * as Y from "yjs";
import { escapeInlineMarkdown } from "../../components/boards/text/boardMarkdownText";
import { caretAwareness } from "../../collaborationPresence";
import { partySource } from "../partySource";
import type { PartySuggest } from "../partySuggestions";
import { isReasonNote } from "../requirementOverview";
import { isDependencyLine, isFactsLine, requirementSections } from "../requirementHeading";
import { blockHeading, setHeadingParty, setHeadingState } from "../requirementHeadingView";
import { sectionBlocker, type Blocker } from "../requirementLines";
import { isRemote } from "../remoteChange";
import { openVuePopover } from "../openVuePopover";
import { runtimeOf } from "../requirementRuntime";
import type { RequirementState } from "../requirementTypes";
import type { Awareness } from "y-protocols/awareness";

/**
 * What the Kanban (RequirementKanban.vue) does to the page: every move writes the heading's state as its state chip does
 * (`setHeadingState`, the word of a custom state included), a blocker is the „Blokováno“ line's record (`blockHeading`, read back by
 * `sectionBlocker`), quick add writes a requirement heading. Nothing else changes (data, editor and server stay as they are).
 */
export interface KanbanHost {
  editable(): boolean;
  setState(id: string, state: RequirementState, word?: string): void;
  /** „Čeká na vstup“ with the party it waits on (the state menu's question). */
  setParty(id: string, state: RequirementState, party: string, contactId: string): void;
  /** „Blokováno“ with its record as the „Blokováno“ line writes it; `was`: the state before the move that asked (kept for „Odblokovat“). */
  block(id: string, blocker: Blocker, was: { state: RequirementState; stateLabel: string }): void;
  /** Who blocks a blocked requirement, what and since: its newest „Blokováno“ record, as the line reads it; null for none. */
  blocker(id: string): Blocker | null;
  /** A new requirement heading after the section of `after` (its level), its title read as inline Markdown; with a party when given. False: not written. */
  add(after: string, title: string, state: RequirementState, party?: string): boolean;
  /** The heading's title as the page shows it (its inline Markdown: bold, code, links as text), or null for one gone. */
  title(id: string): DocumentFragment | null;
  /** The notes under the heading (its paragraphs that are no facts or dependency line), for the preview. */
  notes(id: string): string[];
  readonly suggest: PartySuggest;
  /** The page's shared awareness (pointers of the others), none for a page read without collaboration. */
  readonly awareness?: Awareness;
  /** Whether the last change of the document came from someone else, and from which Yjs client (an agent writes as its presence's). */
  lastChange(): { remote: boolean; client?: number };
  /**
   * The editor's anchored popover (its menus and panels: Esc, focus return, outside click) at a card's control, as the heading's chips
   * open theirs; `anchor` is read anew, the card may be redrawn meanwhile. The returned function closes it.
   */
  popover(options: { anchor: () => HTMLElement | null | undefined; title: string; variant: "menu" | "panel"; component: Component; props: Record<string, unknown>; closed?: () => void;
    className?: string }): () => void;
}

const headingOf = (doc: PMNode, id: string) => {
  let found: { node: PMNode; pos: number } | undefined;
  doc.forEach((node, pos) => { if (!found && node.type.name === "heading" && node.attrs.headingId === id) found = { node, pos }; });
  return found;
};

export function editorKanbanHost(editor: Editor): KanbanHost {
  const editable = () => editor.isEditable && runtimeOf(editor).editable.value;
  let last: { remote: boolean; client?: number } = { remote: false };
  // The Yjs client whose update is being applied (its clock moved): an agent writes as the client of its presence (live/agentReveal.ts).
  let writer: number | undefined, doc: Y.Doc | undefined;
  const before = (transaction: Y.Transaction) => {
    writer = [...transaction.afterState.keys()].find(client => (transaction.afterState.get(client) ?? 0) > (transaction.beforeState.get(client) ?? 0));
  };
  const onTransaction = ({ transaction }: { transaction: Parameters<typeof isRemote>[0] }) => {
    const next = (ySyncPluginKey.getState(editor.state) as { binding?: { doc: Y.Doc } } | undefined)?.binding?.doc;
    if (next !== doc) { doc?.off("beforeObserverCalls", before); doc = next; doc?.on("beforeObserverCalls", before); }
    if (transaction.docChanged) last = isRemote(transaction) ? { remote: true, client: writer } : { remote: false };
  };
  editor.on("transaction", onTransaction);
  onScopeDispose(() => { editor.off("transaction", onTransaction); doc?.off("beforeObserverCalls", before); });
  return {
    editable,
    setState: (id, state, word = "") => { if (editable()) setHeadingState(editor, id, state, word); },
    setParty: (id, state, party, contactId) => { if (editable()) setHeadingParty(editor, id, party, contactId, state); },
    block: (id, blocker, was) => { if (editable()) blockHeading(editor, id, blocker, was); },
    blocker(id) {
      const section = requirementSections(editor.state.doc).find(each => each.id === id);
      return section ? sectionBlocker(editor.state.doc, section)?.blocker ?? null : null;
    },
    add(after, title, state, party = "") {
      const text = title.trim(), section = requirementSections(editor.state.doc).find(each => each.id === after);
      if (!editable() || !text || !section) return false;
      const parsed = parseMarkdownContent(editor, escapeInlineMarkdown(text)).firstChild;
      const heading = editor.schema.nodes.heading!.create({ level: editor.state.doc.nodeAt(section.headingPos)!.attrs.level, state, party: party.trim(), partyContactId: "" },
        parsed?.isTextblock ? parsed.content : editor.schema.text(text));
      // The caret stays where the writer had it (the insert maps it): quick add is the board's, the page keeps its place.
      dispatchMarkdownHistoryOperation(editor, editor.state.tr.insert(section.end, heading));
      return true;
    },
    title(id) {
      const heading = headingOf(editor.state.doc, id);
      if (!heading) return null;
      const fragment = DOMSerializer.fromSchema(editor.schema).serializeFragment(heading.node.content) as DocumentFragment;
      // A link is text on a card (its title is a button); what it links to opens from the heading.
      fragment.querySelectorAll("a").forEach(link => link.replaceWith(...link.childNodes));
      return fragment;
    },
    notes(id) {
      const section = requirementSections(editor.state.doc).find(each => each.id === id);
      if (!section) return [];
      const found: string[] = [];
      editor.state.doc.nodesBetween(section.headingPos, section.end, (node, pos) => {
        if (pos === section.headingPos) return false;
        if (node.type.name === "paragraph" && !isDependencyLine(node) && !isFactsLine(node) && isReasonNote(node.textContent.trim())) found.push(node.textContent.trim());
        return false;
      });
      return found.slice(0, 6);
    },
    suggest: partySource(editor),
    awareness: caretAwareness(editor),
    lastChange: () => last,
    popover: ({ anchor, ...options }) => openVuePopover({ ...options, editor, anchor: editor.view.dom, returnFocus: anchor,
      positionAnchor: { contextElement: editor.view.dom, getBoundingClientRect: () => (anchor() ?? editor.view.dom).getBoundingClientRect() } }),
  };
}
