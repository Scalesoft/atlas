import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { Decoration } from "@tiptap/pm/view";
import { createIconElement, createMarkdownChip, historyStampText, openMarkdownContextPopover, openMarkdownRowMenu, pragueNow } from "@atlas/markdown/core";
import { h, render, type AppContext, type Component } from "vue";
import t from "../i18n/projector";
import { collapseHeight, glow } from "../motion/aiMotion";
import { createDependencyLine, type DependencyCandidate, type DependencyChip } from "./dependencyLine";
import { lazyVueComponent, openVuePopover } from "./openVuePopover";
import { partySource } from "./partySource";
import type { RemoteRequirement } from "./requirementLinks";
import { dependentsOf, sectionBlocker, type Blocker, type LinkDirection } from "./requirementLines";
import { directionIcons } from "./requirementLook";
import { storageOf } from "./requirementRuntime";
import { partyLabel, stateText } from "./requirementSummary";
import type { RequirementState } from "./requirementTypes";
import { linkTarget, requirementSections, sectionTarget, sectionUrl, type RequirementSection } from "./requirementHeading";
import { blockHeading, chipAnchor, createLinkedRequirement, goToHeading, linkHeadings, redrawMarks, setHeadingParty, unblockHeading, unlinkHeadings, addNote } from "./requirementHeadingView";

/*
 * The lines under a requirement heading in the editor (5.3, docs/projector-interactions-5.3.md): „Kdo“, „Závisí na“, „Blokuje“ and
 * „Blokováno“, decoration widgets beside the document (the party is the heading's attribute, the dependency line the page's paragraph,
 * the blocker its newest history record; nothing is stored anew). An open requirement (Detail M) shows them under its heading; a folded
 * one (Detail S, or its chevron) shows chips in the heading that open the same lines in a panel. A widget is drawn once and kept (its
 * key names the requirement and the line), `refresh` redraws its content when the document changes, so a field keeps the keys while
 * a pick changes the page. The fields are mounted on the first use: a page of many requirements mounts none of them.
 */

export type LineKind = "party" | "requires" | "blocks" | "blocked";
interface LineWidget { readonly id: string; readonly kind: LineKind | "add"; refresh(): void; focus(): void; destroy(): void }

const widgets = new WeakMap<Editor, Map<HTMLElement, LineWidget>>();
/** Lines asked for by the „+“ (or the kind chip) before they hold anything; an empty one goes again when left. */
const asked = new WeakMap<Editor, Map<string, Set<LineKind>>>();
/** The line that takes the keys once it is drawn (the „+“'s pick, a new requirement's link, „blokováno“ chosen). */
const focusNext = new WeakMap<Editor, { id: string; kind: LineKind }>();

const pageOf = (editor: Editor) => storageOf(editor)?.host?.pageId() ?? undefined;
const sectionOf = (doc: PMNode, id: string) => requirementSections(doc).find(section => section.id === id);
const remoteOf = (editor: Editor): ReadonlyMap<string, RemoteRequirement> => storageOf(editor)?.links.value.remote ?? new Map();
const today = () => pragueNow().date;

export const isAsked = (editor: Editor, id: string, kind: LineKind) => !!asked.get(editor)?.get(id)?.has(kind);
function setAsked(editor: Editor, id: string, kind: LineKind, value: boolean) {
  const all = asked.get(editor) ?? asked.set(editor, new Map()).get(editor)!, own = all.get(id) ?? all.set(id, new Set()).get(id)!;
  if (own.has(kind) === value) return;
  if (value) own.add(kind); else own.delete(kind);
  redrawMarks(editor);
}

/** The caret back to the requirement's title end (Esc and Enter of a line), the editor focused. */
function caretToTitle(editor: Editor, id: string) {
  const section = sectionOf(editor.state.doc, id);
  if (!section || editor.isDestroyed) return;
  const end = section.headingPos + editor.state.doc.nodeAt(section.headingPos)!.nodeSize - 1;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, end)).setMeta("addToHistory", false));
  editor.view.focus();
}

// ——— Vue on demand ———

const loadParty = () => import("./RequirementPartyLine.vue"), loadBlocker = () => import("./RequirementBlockerLine.vue");
const partyPanel = lazyVueComponent(loadParty), blockerPanel = lazyVueComponent(loadBlocker);
/** The lines' fields are chunks of their own: an editable editor fetches them when the page idles (as the state menu). */
export const warmLines = () => { partyPanel.prefetchWhenIdle(); blockerPanel.prefetchWhenIdle(); };

/** A Vue component drawn into a widget's element with the editor's app context; `draw` again patches its props. */
function vueIn(editor: Editor, element: HTMLElement, load: () => Promise<{ default: Component }>) {
  let component: Component | undefined, props: Record<string, unknown> | undefined, gone = false;
  const paint = () => {
    if (!component || !props || gone) return;
    const vnode = h(component, props), appContext = (editor as Editor & { appContext?: AppContext | null }).appContext;
    if (appContext) vnode.appContext = appContext;
    render(vnode, element);
  };
  return {
    get mounted() { return !!props; },
    draw(next: Record<string, unknown>) {
      // The text drawn in its place goes once the component stands (Vue mounts beside what a container holds).
      const first = !props;
      props = next;
      const show = () => { if (first && !gone) element.replaceChildren(); paint(); };
      if (component) show(); else void load().then(module => { component = module.default; show(); });
    },
    unmount() { if (props) { props = undefined; render(null, element); } },
    destroy() { gone = true; if (props) render(null, element); },
  };
}

function register(editor: Editor, element: HTMLElement, widget: LineWidget) {
  (widgets.get(editor) ?? widgets.set(editor, new Map()).get(editor)!).set(element, widget);
  return element;
}
const destroyWidget = (editor: Editor) => (element: Node) => {
  const all = widgets.get(editor), widget = all?.get(element as HTMLElement);
  widget?.destroy();
  all?.delete(element as HTMLElement);
};

/** After the marks were drawn anew (the document or a fold changed): every kept line redraws, and the one asked for takes the keys. */
export function refreshLines(editor: Editor) {
  const all = widgets.get(editor);
  all?.forEach(widget => widget.refresh());
  const next = focusNext.get(editor), target = next && [...all?.values() ?? []].find(widget => widget.id === next.id && widget.kind === next.kind);
  if (target) { focusNext.delete(editor); target.focus(); }
}

// ——— What a line shows and offers ———

/** The title of the plain heading a requirement stands under, for the candidates' descriptions. */
function groupTitles(doc: PMNode) {
  const titles = new Map<string, string>();
  let group = "";
  doc.forEach(node => {
    if (node.type.name !== "heading") return;
    if (node.attrs.state == null) group = node.textContent.trim(); else titles.set(String(node.attrs.headingId ?? ""), group);
  });
  return titles;
}

/** What typing offers: the page's requirements not linked to `id` either way (the other way would close a circle of two). */
function candidates(editor: Editor, id: string): DependencyCandidate[] {
  const doc = editor.state.doc, own = sectionOf(doc, id), page = pageOf(editor), groups = groupTitles(doc);
  if (!own) return [];
  const linked = new Set([...own.facts.dependencies.filter(dependency => !page || dependency.pageId === page.toLowerCase()).map(dependency => dependency.headingId),
    ...dependentsOf(doc, id, page).map(section => section.id)]);
  return requirementSections(doc).filter(section => section.id !== id && !linked.has(section.id))
    .map(section => ({ id: section.id, title: section.facts.title || section.id, state: section.facts.state,
      description: [groups.get(section.id), stateText(section.facts)].filter(Boolean).join(" · ") }));
}

/** Typed text in „Závisí na“ finds the space's other deployment pages' requirements too (the server's search). */
function searchOthers(editor: Editor, id: string) {
  const host = storageOf(editor)?.host, page = pageOf(editor), spaceId = host?.spaceId();
  if (!host?.api.searchRequirements || !page || !spaceId) return undefined;
  return async (query: string, signal: AbortSignal): Promise<DependencyCandidate[]> => {
    const taken = new Set(sectionOf(editor.state.doc, id)?.facts.dependencies.map(dependency => `${dependency.headingId}@${dependency.pageId}`));
    const rows = await host.api.searchRequirements!(spaceId, query, signal, page);
    return rows.filter(row => row.pageId !== page && row.requirement.key && !taken.has(`${row.requirement.key}@${row.pageId.toLowerCase()}`)).slice(0, 8)
      .map(row => ({ id: `${row.requirement.key}@${row.pageId}`, title: row.requirement.title || row.requirement.key, description: t.heading.otherPage(row.pageTitle),
        ...(row.requirement.state ? { state: row.requirement.state as RequirementState } : {}) }));
  };
}

function take(editor: Editor, id: string, direction: LinkDirection, candidate: DependencyCandidate) {
  const at = candidate.id.indexOf("@");
  const why = at > 0 ? linkHeadings(editor, id, { headingId: candidate.id.slice(0, at), title: candidate.title, pageId: candidate.id.slice(at + 1) }, direction)
    : linkHeadings(editor, id, { headingId: candidate.id, title: candidate.title }, direction);
  if (!why) { focusNext.set(editor, { id, kind: direction }); setAsked(editor, id, direction, false); }
  return why;
}
function create(editor: Editor, id: string, direction: LinkDirection, title: string) {
  focusNext.set(editor, { id, kind: direction });
  const made = createLinkedRequirement(editor, id, title, direction);
  setAsked(editor, id, direction, false);
  // The new requirement glows once where it is (the product's accepted-change glow).
  if (made) queueMicrotask(() => { const heading = editor.view.dom.querySelector(`[data-heading-id="${CSS.escape(made)}"]`); if (heading) glow(heading); });
}

/** „Závisí na“ as chips (the panel of Detail S): each dependency with its state now; another page's as the server read it. */
function requiresChips(editor: Editor, id: string): DependencyChip[] {
  const doc = editor.state.doc, section = sectionOf(doc, id), page = pageOf(editor)?.toLowerCase(), remote = remoteOf(editor);
  return (section?.facts.dependencies ?? []).map(dependency => {
    const here = !page || dependency.pageId === page, own = here ? sectionOf(doc, dependency.headingId) : undefined, other = here ? undefined : remote.get(`${dependency.headingId}@${dependency.pageId}`);
    const readable = other?.remote.readable;
    return { key: `${dependency.headingId}@${dependency.pageId}`, title: own?.facts.title || (readable ? other!.title : "") || dependency.title || dependency.headingId,
      ...(own ? { state: own.facts.state } : readable ? { state: other!.attrs.state } : {}),
      ...(here ? {} : { page: other?.remote.pageTitle || storageOf(editor)?.host?.titleOf?.(dependency.pageId) || t.heading.anotherPage }),
      open: () => here ? goToHeading(editor, dependency.headingId) : editor.view.dom.ownerDocument.defaultView?.location.assign(sectionUrl(dependency.pageId, dependency.headingId)),
      remove: () => { unlinkHeadings(editor, id, dependency); } };
  });
}

/**
 * Other pages' requirements that depend on one of this page, as the server reads them; asked once per requirement (R2: read only).
 * `drawn` runs when an answer with any arrives.
 */
const remoteDependents = new WeakMap<Editor, Map<string, { rows: DependencyChip[] } | Promise<void>>>();
function othersBlocked(editor: Editor, id: string, drawn: () => void): DependencyChip[] {
  const host = storageOf(editor)?.host, page = pageOf(editor), all = remoteDependents.get(editor) ?? remoteDependents.set(editor, new Map()).get(editor)!;
  const known = all.get(id);
  if (known && !(known instanceof Promise)) return known.rows;
  // shortcut: one request per open requirement, kept for the editor's life; a page-wide answer when pages grow.
  if (!known && host?.api.dependents && page) all.set(id, host.api.dependents(page, id).then(answer => {
    const rows = answer.rows.filter(row => row.pageId.toLowerCase() !== page.toLowerCase()).map(row => ({ key: `${row.requirement.key}@${row.pageId}`,
      title: row.requirement.title || row.requirement.key, state: row.requirement.state as RequirementState, page: row.pageTitle,
      open: () => editor.view.dom.ownerDocument.defaultView?.location.assign(sectionUrl(row.pageId, row.requirement.key)) }));
    all.set(id, { rows });
    if (rows.length && !editor.isDestroyed) drawn();
  }, () => { all.set(id, { rows: [] }); }));
  return [];
}

/** „Blokuje“ as chips: the requirements of this page whose dependency line names this one (unlinked from there), then other pages' (read only, R2). */
function blocksChips(editor: Editor, id: string, drawn: () => void): DependencyChip[] {
  const page = pageOf(editor), doc = editor.state.doc;
  return [...dependentsOf(doc, id, page).map(other => ({ key: other.id, title: other.facts.title || other.id, state: other.facts.state, open: () => goToHeading(editor, other.id),
    remove: () => { if (page) unlinkHeadings(editor, other.id, { headingId: id, pageId: page }); else unlinkLocal(editor, other.id, id); } })),
  ...othersBlocked(editor, id, drawn)];
}
/** Without a host page (the gallery) a link to this page's heading is any link with its id. */
function unlinkLocal(editor: Editor, holder: string, target: string) {
  const dependency = sectionOf(editor.state.doc, holder)?.facts.dependencies.find(item => item.headingId === target);
  if (dependency) unlinkHeadings(editor, holder, dependency);
}

/** Whether other pages' requirements depend on `id`: asked on its first drawing, an answer with any draws its „Blokuje“ line. */
const remoteBlocks = (editor: Editor, id: string) => othersBlocked(editor, id, () => redrawMarks(editor)).length > 0;
const hasBlocks = (editor: Editor, id: string) => dependentsOf(editor.state.doc, id, pageOf(editor)).length > 0 || remoteBlocks(editor, id);

/** How many it depends on and how many depend on it, for the folded requirement's chip. */
export function dependencyCounts(editor: Editor, doc: PMNode, section: RequirementSection) {
  return { requires: section.facts.dependencies.length, blocks: dependentsOf(doc, section.id, pageOf(editor)).length };
}

function dependencyLine(editor: Editor, id: string, direction: LinkDirection, own: { chips: boolean; edge?: () => void; leave?: (how: "escape" | "away") => void }, drawn: () => void = () => undefined) {
  const editable = editor.isEditable;
  return createDependencyLine({ document: editor.view.dom.ownerDocument, label: direction === "requires" ? t.lines.requires : t.lines.blocks, editable,
    ...(own.chips ? { chips: () => direction === "requires" ? requiresChips(editor, id) : blocksChips(editor, id, drawn) } : {}),
    candidates: () => candidates(editor, id), ...(direction === "requires" ? { search: searchOthers(editor, id) } : {}),
    take: candidate => take(editor, id, direction, candidate), create: title => create(editor, id, direction, title),
    ...(own.edge ? { edge: own.edge } : {}), ...(own.leave ? { leave: own.leave } : {}) });
}

// ——— The widgets of Detail M ———

/** A line's element; one asked for just now (it takes the keys) rises in. */
const block = (editor: Editor, id: string, kind: LineKind) => {
  const element = editor.view.dom.ownerDocument.createElement("div"), next = focusNext.get(editor);
  element.className = `rq-line rq-line--${kind}`;
  element.contentEditable = "false";
  if (next?.id === id && next.kind === kind) element.classList.add("is-entering");
  return element;
};
/** A line leaves as it came: its height and opacity fold, then `remove` writes what takes it away (the widget goes with the redraw). */
function foldAway(editor: Editor, element: HTMLElement, remove: () => void) {
  // A line the change did not take after all (the editor locked meanwhile, an answer that keeps it) comes back.
  const done = () => { if (!editor.isDestroyed) remove(); queueMicrotask(() => { if (element.isConnected) animation?.cancel(); }); };
  const animation = element.isConnected ? collapseHeight(element, undefined, false) : null;
  if (animation) void animation.finished.then(done, done); else done();
}
const widgetSpec = (editor: Editor, key: string, side: number) => ({ key, side, ignoreSelection: true, stopEvent: () => true, destroy: destroyWidget(editor) });

/**
 * A line's field left: the field goes back to text and what it saved is written then, in one step (a heading's attribute written while
 * the field stands redraws the widgets beside the heading and took the field away before it said it was left), the caret back in the title
 * after Enter and Esc.
 */
function leaving(editor: Editor, id: string, vue: ReturnType<typeof vueIn>, widget: () => LineWidget, write: { pending?: () => void }, after?: () => void) {
  return (how: string) => queueMicrotask(() => {
    vue.unmount();
    const pending = write.pending;
    write.pending = undefined;
    pending?.();
    widget().refresh();
    after?.();
    if (how !== "away") caretToTitle(editor, id);
  });
}

/** „Kdo“: the name as text until it is clicked (or asked for), then the party field (RequirementPartyLine). */
function partyWidget(editor: Editor, id: string) {
  const element = block(editor, id, "party"), vue = vueIn(editor, element, loadParty), write: { pending?: () => void } = {};
  const facts = () => sectionOf(editor.state.doc, id)?.facts;
  function activate() {
    const now = facts();
    if (!now || !editor.isEditable) return;
    let kept = now.party, left = false;
    const leave = leaving(editor, id, vue, () => widget, write, () => setAsked(editor, id, "party", false));
    vue.draw({ label: partyLabel(now.direction, now.state), party: now.party, contactId: now.partyContactId, suggest: partySource(editor), editable: true, autofocus: true,
      onSave: (party: string, contactId: string) => { kept = party; write.pending = party !== now.party || contactId !== now.partyContactId ? () => setHeadingParty(editor, id, party, contactId) : undefined; },
      // Left without a name (asked for and left empty, or cleared): the line folds away before the change that takes it.
      onLeave: (how: string) => { if (left) return; left = true; if (kept) leave(how); else foldAway(editor, element, () => leave(how)); } });
  }
  // What the text shows: a redraw of the marks (typing in a title) leaves an unchanged line alone.
  let drawn = "";
  const widget: LineWidget = { id, kind: "party", focus: activate, destroy: vue.destroy,
    refresh() {
      const now = facts(), shows = now && `${now.party}\n${now.direction}\n${now.state}\n${editor.isEditable}`;
      if (!now || vue.mounted || (shows === drawn && element.childElementCount)) return;
      drawn = shows!;
      const name = now.party || "", doc = element.ownerDocument;
      const line = doc.createElement("span"), value = doc.createElement(editor.isEditable ? "button" : "span");
      line.className = "rq-party-line"; line.dataset.label = partyLabel(now.direction, now.state);
      value.className = "rq-party-name"; value.textContent = name;
      if (value instanceof HTMLButtonElement) {
        value.type = "button"; value.tabIndex = -1; value.title = line.dataset.label;
        value.addEventListener("mousedown", event => event.preventDefault());
        value.addEventListener("click", activate);
      }
      line.append(value);
      element.replaceChildren(line);
    } };
  widget.refresh();
  return register(editor, element, widget);
}

/** „Blokováno: kdo — co · od“: the newest record as text until it is clicked, then its fields (RequirementBlockerLine). */
function blockerWidget(editor: Editor, id: string) {
  const element = block(editor, id, "blocked"), vue = vueIn(editor, element, loadBlocker), write: { pending?: () => void } = {};
  const blocker = () => { const section = sectionOf(editor.state.doc, id); return section ? sectionBlocker(editor.state.doc, section)?.blocker ?? null : null; };
  let drawn = "";
  function activate() {
    if (!editor.isEditable) return;
    // Unblocked: the line folds away first; a field left meanwhile (its removal) saves nothing.
    let ended = false;
    const leave = leaving(editor, id, vue, () => widget, write);
    vue.draw({ blocker: blocker(), today: today(), suggest: partySource(editor), editable: true, autofocus: true,
      onSave: (next: Blocker) => { if (!ended) write.pending = () => blockHeading(editor, id, next); },
      onUnblock: () => { ended = true; write.pending = undefined;
        queueMicrotask(() => foldAway(editor, element, () => { vue.unmount(); unblockHeading(editor, id); caretToTitle(editor, id); })); },
      onLeave: (how: string) => { if (!ended) leave(how); } });
  }
  const widget: LineWidget = { id, kind: "blocked", focus: activate, destroy: vue.destroy,
    refresh() {
      const now = blocker(), shows = `${JSON.stringify(now)}\n${editor.isEditable}`;
      if (vue.mounted || (shows === drawn && element.childElementCount)) return;
      drawn = shows;
      const doc = element.ownerDocument, line = doc.createElement(editor.isEditable ? "button" : "span");
      line.className = "rq-blocker-line"; line.dataset.label = t.lines.blocked;
      const who = doc.createElement("strong");
      who.textContent = now?.who || t.summary.unknownParty;
      line.append(who, ...(now?.reason ? [` — ${now.reason}`] : []), Object.assign(doc.createElement("span"), { className: "rq-blocker-sep",
        textContent: ` ${t.lines.sinceWord} ${historyStampText({ date: now?.since || today() })}` }));
      if (line instanceof HTMLButtonElement) {
        line.type = "button"; line.tabIndex = -1; line.title = t.lines.blockerQuestion;
        line.addEventListener("mousedown", event => event.preventDefault());
        line.addEventListener("click", activate);
      }
      element.replaceChildren(line);
    } };
  widget.refresh();
  return register(editor, element, widget);
}

/** „Závisí na“ before the requirement has a dependency line (asked by the „+“), and „Blokuje“: a line of their own under the heading. */
function lineWidget(editor: Editor, id: string, direction: LinkDirection) {
  const element = block(editor, id, direction);
  // Left as asked, with nothing in it: it folds away before it goes.
  const holds = () => direction === "requires" ? sectionOf(editor.state.doc, id)?.depsPos !== undefined : hasBlocks(editor, id);
  const leave = (how: "escape" | "away") => {
    const go = () => { setAsked(editor, id, direction, false); if (how === "escape") caretToTitle(editor, id); };
    if (!isAsked(editor, id, direction) || holds()) go(); else foldAway(editor, element, go);
  };
  const line = dependencyLine(editor, id, direction, { chips: direction === "blocks", leave }, () => line.refresh());
  element.append(line.element);
  return register(editor, element, { id, kind: direction, refresh: line.refresh, destroy: line.destroy, focus: line.focus });
}

/** The field at the end of the document's „Závisí na“ (its paragraph shows the links): Backspace or ← in it selects the last link. */
function requiresField(editor: Editor, id: string) {
  const element = editor.view.dom.ownerDocument.createElement("span");
  element.className = "rq-dep-inline";
  element.contentEditable = "false";
  const edge = () => {
    const section = sectionOf(editor.state.doc, id), line = section?.depsPos === undefined ? null : editor.state.doc.nodeAt(section.depsPos);
    let last = -1;
    line?.forEach((child, offset) => { if (child.type.name === "pageReference") last = section!.depsPos! + 1 + offset; });
    if (last < 0) return;
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, last)).setMeta("addToHistory", false));
    editor.view.focus();
  };
  const line = dependencyLine(editor, id, "requires", { chips: false, edge, leave: how => { if (how === "escape") caretToTitle(editor, id); } });
  element.append(line.element);
  return register(editor, element, { id, kind: "requires", refresh: line.refresh, destroy: line.destroy, focus: line.focus });
}

/** The × after each link of the document's „Závisí na“ (its keys: select the link, Backspace). */
function removeButton(editor: Editor, id: string, target: { headingId: string; pageId: string }, title: string) {
  const button = editor.view.dom.ownerDocument.createElement("button");
  button.type = "button"; button.className = "rq-dep-remove"; button.tabIndex = -1; button.contentEditable = "false"; button.append(createIconElement(button.ownerDocument, "x", 13));
  button.title = t.lines.removeTitle; button.setAttribute("aria-label", t.lines.remove(title));
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", event => { event.preventDefault(); unlinkHeadings(editor, id, target); });
  return button;
}

/**
 * The lines of an open requirement as decorations: „Kdo“ (with a party, or asked for) first under the heading, then the document's
 * „Závisí na“ with its field and its links' ×, then „Blokuje“ (with requirements that depend on it, or asked for) and „Blokováno“ (blocked).
 */
export function lineDecorations(editor: Editor, doc: PMNode, section: RequirementSection, dependents: number): Decoration[] {
  const { id, facts } = section, under = section.headingPos + doc.nodeAt(section.headingPos)!.nodeSize, found: Decoration[] = [];
  const deps = section.depsPos === undefined ? null : doc.nodeAt(section.depsPos), afterDeps = deps ? section.depsPos! + deps.nodeSize : under, editable = editor.isEditable;
  if (facts.party || isAsked(editor, id, "party")) found.push(Decoration.widget(under, () => partyWidget(editor, id), widgetSpec(editor, `rq-line:party:${id}`, 1)));
  if (deps) {
    deps.forEach((child, offset) => {
      const target = child.type.name === "pageReference" ? linkTarget(child.attrs.id, child.attrs.url) ?? sectionTarget(child.attrs.url) : null;
      if (!target || !editable) return;
      const end = section.depsPos! + 1 + offset + child.nodeSize;
      found.push(Decoration.widget(end, () => removeButton(editor, id, target, String(child.attrs.title ?? "")), { key: `rq-dep-x:${id}:${target.headingId}@${target.pageId}:${editable}`, side: -1, ignoreSelection: true, stopEvent: () => true }));
    });
    if (editable) found.push(Decoration.widget(section.depsPos! + deps.nodeSize - 1, () => requiresField(editor, id), widgetSpec(editor, `rq-dep-field:${id}`, 1)));
  } else if (isAsked(editor, id, "requires") && editable) found.push(Decoration.widget(under, () => lineWidget(editor, id, "requires"), widgetSpec(editor, `rq-line:requires:${id}`, 2)));
  // Its field and ×s are a writer's: the key names the right, so a lock toggle draws it anew.
  if (dependents || isAsked(editor, id, "blocks") || remoteBlocks(editor, id)) found.push(Decoration.widget(afterDeps, () => lineWidget(editor, id, "blocks"), widgetSpec(editor, `rq-line:blocks:${id}:${editable}`, 3)));
  if (facts.state === "blocked") found.push(Decoration.widget(afterDeps, () => blockerWidget(editor, id), widgetSpec(editor, `rq-line:blocked:${id}`, 4)));
  return found;
}

/** Shows line `kind` of an open requirement with the keys in it (the „+“, the kind chip, the blocker chip, Ctrl+.). */
export function askLine(editor: Editor, id: string, kind: LineKind) {
  focusNext.set(editor, { id, kind });
  if (kind === "party" || kind === "requires" || kind === "blocks") setAsked(editor, id, kind, true);
  refreshLines(editor);
  redrawMarks(editor);
}

// ——— The „+“ at the heading's end ———

function addItems(editor: Editor, id: string) {
  const doc = editor.state.doc, section = sectionOf(doc, id);
  if (!section) return [];
  const { facts } = section;
  return [
    ...(!facts.party && !isAsked(editor, id, "party") ? [{ id: "party", label: partyLabel(facts.direction, facts.state), icon: directionIcons[facts.direction] }] : []),
    ...(pageOf(editor) && section.depsPos === undefined && !isAsked(editor, id, "requires") ? [{ id: "requires", label: t.lines.requires, icon: "link" }] : []),
    ...(pageOf(editor) && !dependentsOf(doc, id, pageOf(editor)).length && !isAsked(editor, id, "blocks") ? [{ id: "blocks", label: t.lines.blocks, icon: "link" }] : []),
    { id: "note", label: t.lines.note, icon: "type" },
  ];
}

/**
 * The heading's „+“ (5.3): one quiet button with its room kept in the line's reserve, shown on hover, with the caret in the requirement and
 * on touch; folded it fades out. Its menu is the editor's choice menu, as the heading's other chips open (no title, arrows, Enter, Esc
 * back): inside a document the editor's popovers are the canonical menus (ux-concepts), and the app's ActionMenu in the editor's chunk
 * split its parts out of the first screen's bundle (+0.8 KiB gzip over the budget).
 */
export function addWidget(editor: Editor, doc: PMNode, section: RequirementSection, folded: boolean) {
  return Decoration.widget(section.headingPos + doc.nodeAt(section.headingPos)!.nodeSize - 1, () => addButton(editor, section.id, folded), widgetSpec(editor, `rq-add:${section.id}:${folded}`, 2));
}
function addButton(editor: Editor, id: string, folded: boolean) {
  const page = editor.view.dom.ownerDocument, element = page.createElement("span");
  element.className = "rq-add-host";
  element.contentEditable = "false";
  const pick = (choice: string) => {
    if (choice === "note") addNote(editor, id);
    // After the menu has given the keys back to the text (a row closes it, then runs): the line takes them then.
    else setTimeout(() => askLine(editor, id, choice as LineKind));
  };
  const plain = createMarkdownChip(page, { tag: "button", label: "", icon: "plus", title: t.lines.addTitle, ariaLabel: t.lines.add, className: "rq-chip rq-add" }).element as HTMLButtonElement;
  plain.type = "button"; plain.tabIndex = -1; plain.dataset.rqChip = "add"; plain.setAttribute("aria-haspopup", "menu"); plain.setAttribute("aria-expanded", "false");
  const open = (event: Event) => {
    event.preventDefault();
    if (!editor.isEditable) return;
    plain.setAttribute("aria-expanded", "true");
    const close = openMarkdownRowMenu({ editor, anchor: editor.view.dom, positionAnchor: { contextElement: editor.view.dom, getBoundingClientRect: () => plain.getBoundingClientRect() },
      title: t.lines.add, className: "atlas-requirement-popover rq-add-menu",
      rows: addItems(editor, id).map(item => ({ label: item.label, icon: item.icon, run: () => pick(item.id) })) });
    // The menu marks the editor (its anchor) expanded while it is open; the „+“ follows it.
    const watch = new (page.defaultView?.MutationObserver ?? MutationObserver)(() => {
      if (editor.view.dom.getAttribute("aria-expanded") === "true") return;
      plain.setAttribute("aria-expanded", "false"); watch.disconnect();
    });
    watch.observe(editor.view.dom, { attributes: true, attributeFilter: ["aria-expanded"] });
    return close;
  };
  plain.addEventListener("mousedown", event => event.preventDefault());
  plain.addEventListener("click", open);
  plain.addEventListener("keydown", event => { if (event.key === "ArrowDown") open(event); });
  element.append(plain);
  const widget: LineWidget = { id, kind: "add", focus: () => undefined, destroy: () => undefined,
    refresh() {
      const gone = folded || !editor.isEditable;
      element.classList.toggle("is-gone", gone);
      element.inert = gone;
    } };
  widget.refresh();
  return register(editor, element, widget);
}

// ——— The panels of Detail S ———

/** „Kdo“ in the kind chip's panel: the same line, the keys in its field. */
export function openPartyPanel(editor: Editor, id: string) {
  const facts = sectionOf(editor.state.doc, id)?.facts;
  if (!facts || !editor.isEditable) return;
  const label = partyLabel(facts.direction, facts.state);
  openVuePopover({ editor, anchor: editor.view.dom, positionAnchor: chipAnchor(editor, id, "kind"), title: label, variant: "panel", component: partyPanel, stub: { rows: 1, rowHeight: 40 },
    props: { label, party: facts.party, contactId: facts.partyContactId, suggest: partySource(editor), editable: true, autofocus: true,
      onSave: (party: string, contactId: string) => { if (party !== facts.party || contactId !== facts.partyContactId) setHeadingParty(editor, id, party, contactId); } },
    className: "rq-line-panel" });
}

/** „Blokováno“ in the blocker chip's panel (a reader's: the line as text). */
export function openBlockerPanel(editor: Editor, id: string) {
  const section = sectionOf(editor.state.doc, id);
  if (!section) return;
  openVuePopover({ editor, anchor: editor.view.dom, positionAnchor: chipAnchor(editor, id, "blocker"), title: t.lines.blockerQuestion, variant: "panel", readonly: !editor.isEditable,
    component: blockerPanel, stub: { rows: 1, rowHeight: 40 }, className: "rq-line-panel is-wide-line",
    props: { blocker: sectionBlocker(editor.state.doc, section)?.blocker ?? null, today: today(), suggest: partySource(editor), editable: editor.isEditable, autofocus: true,
      onSave: (next: Blocker) => blockHeading(editor, id, next), onUnblock: () => unblockHeading(editor, id) } });
}

/** „Závisí na“ and „Blokuje“ in the dependency chip's panel: the same lines as M, with their own chips; redrawn as the page changes. */
export function openDependencyPanel(editor: Editor, id: string) {
  if (!sectionOf(editor.state.doc, id)) return;
  openMarkdownContextPopover({ editor, anchor: editor.view.dom, positionAnchor: chipAnchor(editor, id, "deps"), title: t.lines.dependencies, className: "atlas-requirement-popover rq-line-panel",
    readonly: !editor.isEditable, trackSelection: false,
    render(container, close) {
      const leave = (how: "escape" | "away") => { if (how === "escape") close(); };
      const requires = dependencyLine(editor, id, "requires", { chips: true, leave }), blocks = dependencyLine(editor, id, "blocks", { chips: true, leave }, () => blocks.refresh());
      const rows = [requires, blocks].map(line => { const row = container.ownerDocument.createElement("div"); row.className = "rq-line rq-line--panel"; row.append(line.element); return row; });
      container.append(...rows);
      const update = () => { requires.refresh(); blocks.refresh(); };
      editor.on("transaction", update);
      queueMicrotask(() => requires.focus());
      return () => { editor.off("transaction", update); requires.destroy(); blocks.destroy(); };
    } });
}

/**
 * „blokováno“ chosen (the state menu, B on the state chip, Ctrl+.): a requirement not blocked yet gets the state and a record dated today;
 * the „Blokováno“ line then takes the keys in its „kdo“ (Detail M under the heading, S in the chip's panel).
 */
export function startBlocker(editor: Editor, id: string, folded: boolean) {
  const section = sectionOf(editor.state.doc, id);
  if (!section || !editor.isEditable) return;
  if (section.facts.state !== "blocked") blockHeading(editor, id, { who: "", reason: "", since: today() });
  if (folded) { setTimeout(() => openBlockerPanel(editor, id)); return; }
  focusNext.set(editor, { id, kind: "blocked" });
  refreshLines(editor);
}
