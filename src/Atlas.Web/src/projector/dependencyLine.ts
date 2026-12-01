import { createIconElement, createMarkdownChip, createSuggestionList } from "@atlas/markdown/core";
import { foldText } from "../lib/foldText";
import { dismissOut, softGlow } from "../motion/aiMotion";
import t from "../i18n/projector";
import { stateIcons } from "./requirementLook";
import type { RequirementState } from "./requirementTypes";

/** A linked requirement in the line: a page-reference chip with its state, a jump to it and, where it may be unlinked, its ×. */
export interface DependencyChip {
  readonly key: string;
  readonly title: string;
  readonly state?: RequirementState;
  /** Another page's (R2: read only there): its title, after the requirement's. */
  readonly page?: string;
  readonly open: () => void;
  readonly remove?: () => void;
}
/** A requirement the field offers. */
export interface DependencyCandidate { readonly id: string; readonly title: string; readonly description: string; readonly state?: RequirementState }

export interface DependencyLineOptions {
  readonly document: Document;
  /** „Závisí na“, „Blokuje“: the drawn label (`data-label`) and the field's name. */
  readonly label: string;
  readonly editable: boolean;
  /** The line's own chips, read again on `refresh`; none when the document draws them (Detail M's „Závisí na“ is its paragraph). */
  readonly chips?: () => readonly DependencyChip[];
  /** What typing offers, best first: the page's requirements not linked either way yet. */
  readonly candidates: (query: string) => readonly DependencyCandidate[];
  /** Typed text found further (another page's requirements), after the page's own. */
  readonly search?: (query: string, signal: AbortSignal) => Promise<readonly DependencyCandidate[]>;
  /** Links a picked requirement; a returned text refuses it and says why (a circle). */
  readonly take: (candidate: DependencyCandidate) => string | void;
  /** A name nobody has (the tag-like freedom): a new requirement linked at once; none, no „Nový požadavek“. */
  readonly create?: (title: string) => void;
  /** Backspace or ← in the empty field when the line has no chips of its own: the document's last link takes the keys. */
  readonly edge?: () => void;
  /** Esc in the empty field, or the keys went elsewhere. */
  readonly leave?: (how: "escape" | "away") => void;
}

const NEW = "\u0000new";
const fold = (value: string) => foldText(value).trim();
/** How well a title fits the typed text, lower first: the same, starting with it, holding it, matched only word by word. */
export const matchRank = (title: string, query: string) => { const text = fold(title); return !query || text === query ? 0 : text.startsWith(query) ? 1 : text.includes(query) ? 2 : 3; };

/**
 * A dependency line written like tags (5.3, R1): its label drawn, the linked requirements as chips, then a field. Typing offers the page's
 * requirements (title, state) and further ones the `search` finds; a name nobody has is offered last as „Nový požadavek „…““. Keys: ↑/↓
 * choose, Enter or Tab takes, Esc clears and then leaves; Backspace in an empty field selects the last chip, a second removes it; ←/→ walk
 * the chips, Delete removes the selected one, Enter opens it. The same element in Detail M (under the heading) and S (the chip's panel).
 * Framework-free like the editor's pickers: the editor draws it as a widget and keeps it, `refresh` redraws the chips.
 */
export function createDependencyLine(options: DependencyLineOptions) {
  const doc = options.document, element = doc.createElement("span");
  element.className = "rq-dep-line";
  element.dataset.label = options.label;
  const chipsBox = doc.createElement("span");
  chipsBox.className = "rq-dep-chips";
  const live = Object.assign(doc.createElement("span"), { className: "st-sr-only" });
  live.setAttribute("aria-live", "polite");
  const refused = doc.createElement("span");
  refused.className = "rq-dep-refused";
  refused.setAttribute("role", "alert");
  let chips: readonly DependencyChip[] = [], selected = -1, elements: HTMLElement[] = [];

  function select(index: number) {
    selected = index;
    elements.forEach((chip, at) => chip.classList.toggle("is-selected", at === index));
    live.textContent = index >= 0 && chips[index] ? t.lines.selected(chips[index]!.title) : "";
  }
  let drawn = "", painted = false, boxes = new Map<string, { box: HTMLElement; line: string }>();
  function drawChips() {
    const next = options.chips?.() ?? [], line = (chip: DependencyChip) => `${chip.key}\t${chip.title}\t${chip.state}\t${chip.page}\t${!!chip.remove}`, shows = next.map(line).join("\n");
    // A redraw of the marks (typing elsewhere) leaves unchanged chips alone; the callbacks of the new ones are the same functions of the same data.
    chips = next;
    const first = !painted, was = boxes;
    painted = true;
    if (shows === drawn && elements.length === chips.length) return;
    drawn = shows; boxes = new Map();
    // A chip that stays is kept, one that changed is drawn anew in its place, a new one glows once, a removed one leaves (dismissOut).
    elements = chips.map(chip => {
      const old = was.get(chip.key);
      was.delete(chip.key);
      const box = old?.line === line(chip) ? old.box : chipBox(chip);
      if (!old && !first) softGlow(box);
      boxes.set(chip.key, { box, line: line(chip) });
      return box;
    });
    const order = [...chipsBox.children];
    chipsBox.replaceChildren(...elements);
    was.forEach(({ box }) => {
      chipsBox.insertBefore(box, order.slice(order.indexOf(box) + 1).find(other => other.parentNode === chipsBox) ?? null);
      const out = dismissOut(box);
      if (out) void out.finished.then(() => box.remove(), () => box.remove()); else box.remove();
    });
    if (selected >= chips.length) select(chips.length - 1); else select(selected);
  }
  function chipBox(chip: DependencyChip) {
    const box = doc.createElement("span");
    box.className = "rq-dep";
    if (chip.state) box.dataset.tone = chip.state;
    const open = createMarkdownChip(doc, { tag: "button", label: chip.title, ...(chip.state ? { icon: stateIcons[chip.state] } : {}), ...(chip.page ? { detail: chip.page } : {}),
      title: chip.page && !chip.remove ? t.lines.readOnly(chip.page) : chip.title, className: "rq-dep-open" }).element as HTMLButtonElement;
    open.type = "button"; open.tabIndex = options.editable ? -1 : 0;
    open.addEventListener("mousedown", event => { if (options.editable) event.preventDefault(); });
    open.addEventListener("click", event => { event.preventDefault(); chip.open(); });
    box.append(open);
    if (options.editable && chip.remove) {
      const remove = doc.createElement("button");
      remove.type = "button"; remove.className = "rq-dep-remove"; remove.tabIndex = -1; remove.title = t.lines.removeTitle; remove.append(createIconElement(doc, "x", 13));
      remove.setAttribute("aria-label", t.lines.remove(chip.title));
      remove.addEventListener("mousedown", event => event.preventDefault());
      remove.addEventListener("click", event => { event.preventDefault(); chip.remove!(); });
      box.append(remove);
    }
    return box;
  }


  const input = doc.createElement("input"), host = doc.createElement("span");
  let list: ReturnType<typeof createSuggestionList> | undefined, open = false, others: readonly DependencyCandidate[] = [], abort: AbortController | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  function shown(): DependencyCandidate[] {
    const text = input.value.trim(), query = fold(text), words = query.split(/\s+/).filter(Boolean);
    const own = options.candidates(text).filter(item => words.every(word => fold(`${item.title} ${item.description}`).includes(word)))
      .sort((a, b) => matchRank(a.title, query) - matchRank(b.title, query));
    return [...own.slice(0, 8), ...others.filter(item => !own.some(mine => mine.id === item.id))];
  }
  function draw() {
    if (!list) return;
    const rows = shown(), text = input.value.trim(), named = rows.some(item => fold(item.title) === fold(text));
    list.update([...rows.map(item => ({ id: item.id, title: item.title, description: item.description, icon: `svg:${item.state ? stateIcons[item.state] : "link"}` })),
      ...(options.create && text && !named ? [{ id: NEW, title: t.lines.newRequirement(text), description: t.lines.newHint, icon: "svg:plus" }] : [])]);
  }
  function setOpen(value: boolean) {
    open = value;
    host.inert = !value;
    input.setAttribute("aria-expanded", String(value));
    element.classList.toggle("is-open", value);
  }
  function take(id: string) {
    if (id === NEW) { const title = input.value.trim(); finish(); options.create?.(title); return; }
    const candidate = shown().find(item => item.id === id);
    if (!candidate) return;
    const why = options.take(candidate);
    if (why) { refused.textContent = why; return; }
    finish();
  }
  function finish() { input.value = ""; refused.textContent = ""; others = []; setOpen(false); }
  function search() {
    clearTimeout(timer); abort?.abort(); others = [];
    const text = input.value.trim();
    if (!text || !options.search) return;
    const signal = (abort = new AbortController()).signal;
    timer = setTimeout(() => void options.search!(text, signal).then(found => { if (!signal.aborted) { others = found; draw(); } }, () => undefined), 150);
  }

  if (options.editable) {
    const field = doc.createElement("span");
    field.className = "rq-dep-field";
    input.className = "rq-dep-input";
    input.setAttribute("aria-label", t.lines.addAria(options.label));
    input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list"); input.autocomplete = "off"; input.spellcheck = false;
    host.className = "rq-dep-list";
    list = createSuggestionList({ document: doc, label: t.lines.listAria(options.label), emptyText: t.heading.noRequirement, onSelect: take,
      onActiveChange: id => { if (id) input.setAttribute("aria-activedescendant", id); else input.removeAttribute("aria-activedescendant"); } });
    input.setAttribute("aria-controls", list.element.id);
    host.append(list.element);
    field.append(input, host);
    setOpen(false);
    input.addEventListener("input", () => { refused.textContent = ""; select(-1); setOpen(!!input.value.trim()); search(); draw(); });
    input.addEventListener("keydown", event => {
      if (event.isComposing) return;
      if (selected >= 0) {
        const chip = chips[selected];
        if (event.key === "ArrowLeft") { event.preventDefault(); select(Math.max(0, selected - 1)); return; }
        if (event.key === "ArrowRight") { event.preventDefault(); select(selected + 1 < chips.length ? selected + 1 : -1); return; }
        if ((event.key === "Backspace" || event.key === "Delete") && chip) { event.preventDefault(); if (chip.remove) chip.remove(); return; }
        if (event.key === "Enter" && chip) { event.preventDefault(); chip.open(); return; }
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); select(-1); return; }
        select(-1);
      }
      const empty = !input.value && input.selectionStart === 0;
      if (empty && (event.key === "Backspace" || event.key === "ArrowLeft")) {
        if (chips.length) { event.preventDefault(); setOpen(false); select(chips.length - 1); return; }
        if (options.edge) { event.preventDefault(); options.edge(); return; }
      }
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        if (open || input.value) { finish(); return; }
        input.blur();
        options.leave?.("escape");
        return;
      }
      if (open && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || (event.key === "Tab" && !event.shiftKey && input.value.trim()))) {
        event.preventDefault();
        list!.onKeyDown(event.key === "Tab" ? new KeyboardEvent("keydown", { key: "Enter" }) : event);
        return;
      }
      if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); draw(); }
    });
    input.addEventListener("blur", () => setTimeout(() => {
      if (element.contains(doc.activeElement)) return;
      setOpen(false); select(-1);
      options.leave?.("away");
    }));
    element.append(chipsBox, field, live, refused);
  } else element.append(chipsBox);
  // The document's links (`edge`) or the line's own chips say what is linked; an empty line says what to type.
  const placeholder = () => { input.placeholder = chips.length || options.edge ? "" : t.lines.typeRequirement; };
  drawChips();
  placeholder();

  return {
    element,
    input,
    /** The chips again (the document changed). */
    refresh() { drawChips(); placeholder(); if (open) draw(); },
    focus() { input.focus({ preventScroll: true }); },
    destroy() { clearTimeout(timer); abort?.abort(); list?.destroy(); },
  };
}
