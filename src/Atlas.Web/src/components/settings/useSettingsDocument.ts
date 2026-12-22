import { computed, onBeforeUnmount, ref, shallowRef, type ComputedRef, type Ref } from "vue";
import { ApiError, errorMessage } from "../../api";
import t from "../../i18n/settings-shell";

/**
 * The lifecycle of a settings page that edits one versioned document: load it, keep a draft next to
 * it, save the draft with the version that was loaded, and drop whatever is still in flight when the
 * page goes away. When someone else saved meanwhile (HTTP 409), nothing is overwritten and nothing typed
 * is lost: the current version is loaded, only the fields the person changed keep their value, and the
 * page says which of them the other person changed too; saving again is the person's choice.
 *
 * The page keeps its draft fields, its template and its registration with the dirty guard
 * (`useDraftGuard(dirty, { save, discard: reset })`). It also decides when to load, usually
 * `onMounted(load)`. Pages whose lifecycle differs in more than the options below (several save
 * actions on one document, a document that depends on a route parameter, a re-authentication
 * proof) keep their own code.
 */
export interface SettingsDocumentOptions<T> {
  /**
   * Reads the document. It must be pure: it returns the document, with everything the page needs from
   * the same load in it (the features together with the profiles they refer to), and writes no page
   * state. The composable adopts the answer only while this load is still the current one; anything the
   * loader wrote itself would show for an obsolete load too. A loader that ignores `signal` is still
   * ignored once the page is gone or loads again.
   */
  load: (signal: AbortSignal) => Promise<T>;
  /** Sends the draft together with the version of `current`, the document that was loaded, and answers the stored document. */
  save: (current: T) => Promise<T>;
  /** Writes a document into the draft fields. Runs after every load and save and when the page resets. */
  fill: (current: T) => void;
  /** Whether the draft differs from `saved`. */
  dirty: (saved: T) => boolean;
  /**
   * Runs after the guards and before anything is sent. The page may mark its fields here; returning a
   * text refuses the save and shows the text next to the SaveBar.
   */
  beforeSave?: () => string | undefined;
  /**
   * Runs after a successful save, once the answer is in the draft and the save is over (`saving` is
   * false already). It is not part of the request: an exception it throws is no save failure, it
   * rejects `save()`. It is skipped when the page is gone.
   */
  onSaved?: (saved: T) => void;
  /**
   * The draft's fields as plain values: what survives a conflict. A list is held by key, so that two people may change different items of it.
   * A typed secret (a token, a key) is one of them: `fill` empties it, so it leaves its field once it is stored or thrown away. A page that
   * took it after a failed save would have nothing unsaved and hide the failure.
   */
  draft: Record<string, Ref<unknown>>;
  /** The visible name of the field at `path` (a key of `draft` first), for the note about what both changed. */
  label: (path: string[]) => string;
}

export interface SettingsDocument<T> {
  /** The document as the server stored it; its version is the one a save is based on. */
  saved: Ref<T | undefined>;
  loading: Ref<boolean>;
  loadError: Ref<string>;
  /** What the last load threw, of which `loadError` is the text; for a page that tells failures apart (a 404). */
  loadFailure: Ref<unknown>;
  saving: Ref<boolean>;
  saveError: Ref<string>;
  /** Someone else saved meanwhile (409): what happened to the draft, for ConflictNote. */
  conflict: Ref<string>;
  dirty: ComputedRef<boolean>;
  /** A failed request ends up in `loadError`, not in a rejection. */
  load(): Promise<void>;
  /**
   * A failed request ends up in `saveError` (a conflict in `conflict` as well), not in a rejection. An exception thrown by
   * `fill` or `onSaved` after the answer is stored does reject it: the document is stored, no save
   * error is shown, and the SaveBar simply follows the draft as it then is.
   */
  save(): Promise<void>;
  /** Puts the stored document back into the draft and clears the save error. */
  reset(): void;
  /** Closes the conflict note and shows the current version without the person's changes. */
  discardAfterConflict(): void;
  /** For a request of the page's own that must not touch its state after the page is gone. */
  isDisposed(): boolean;
}

type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain => typeof value === "object" && value !== null && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `mine` and `theirs` both started from `base`: what only one of them changed is taken from that one. What both
 * changed differently stays as `mine` and is reported to `both`. `undefined` is an item that is not there.
 */
export function mergeDraft(base: unknown, mine: unknown, theirs: unknown, both: (path: string[]) => void, path: string[] = []): unknown {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (isPlain(base) && isPlain(mine) && isPlain(theirs)) {
    const merged: Plain = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = mergeDraft(base[key], mine[key], theirs[key], both, [...path, key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }
  both(path);
  return mine;
}
/** What ConflictNote says after a merge; `both` are the names of the fields both people changed. */
export const conflictText = (both: string[]) => (both.length ? t.conflict.both([...new Set(both)].join(", ")) : t.conflict.merged);

export function useSettingsDocument<T>(options: SettingsDocumentOptions<T>): SettingsDocument<T> {
  const saved = ref<T>() as Ref<T | undefined>;
  const loading = ref(true);
  const loadError = ref("");
  const loadFailure = shallowRef<unknown>();
  const saving = ref(false);
  const saveError = ref("");
  const conflict = ref("");
  const dirty = computed(() => !!saved.value && options.dirty(saved.value));
  let disposed = false;
  /** Counts loads; a load that is no longer the latest, or whose page is gone, has nothing to say. */
  let attempt = 0;
  let request: AbortController | undefined;

  function reset() {
    const current = saved.value;
    if (!current) return;
    options.fill(current);
    saveError.value = "";
  }
  function adopt(next: T) {
    saved.value = next;
    reset();
  }
  async function load() {
    if (disposed) return;
    const mine = ++attempt;
    request?.abort();
    const controller = (request = new AbortController());
    loading.value = true;
    loadError.value = "";
    loadFailure.value = undefined;
    try {
      const result = await options.load(controller.signal);
      if (mine === attempt) adopt(result);
    } catch (failure) {
      if (mine === attempt) {
        loadError.value = errorMessage(failure);
        loadFailure.value = failure;
      }
    } finally {
      if (mine === attempt) loading.value = false;
    }
  }
  async function save() {
    const current = saved.value;
    if (!current || saving.value) return;
    const refusal = options.beforeSave?.();
    if (refusal !== undefined) {
      saveError.value = refusal;
      return;
    }
    saving.value = true;
    saveError.value = "";
    conflict.value = "";
    let stored: T;
    try {
      stored = await options.save(current);
    } catch (failure) {
      const merged = failure instanceof ApiError && failure.status === 409 && (await mergeCurrent(current));
      if (!disposed && !merged) saveError.value = errorMessage(failure);
      return;
    } finally {
      saving.value = false;
    }
    // Outside the try: once the answer is stored, a callback that throws must not be reported as a failed save.
    if (disposed) return;
    adopt(stored);
    options.onSaved?.(stored);
  }
  const readDraft = () => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(options.draft).map(([key, field]) => [key, field.value])))) as Plain;
  /** Puts the person's changes on top of the version stored meanwhile. False when nobody changed the same document (another reason of 409) or the current one cannot be read. */
  async function mergeCurrent(before: T) {
    let current: T;
    try {
      current = await options.load(new AbortController().signal);
    } catch {
      return false;
    }
    if (disposed || saved.value !== before) return false;
    const mine = readDraft();
    options.fill(before);
    const base = readDraft();
    adopt(current);
    const theirs = readDraft();
    const both: string[] = [];
    const merged = mergeDraft(base, mine, theirs, (path) => both.push(options.label(path))) as Plain;
    for (const [key, field] of Object.entries(options.draft)) field.value = merged[key];
    if (same(theirs, base)) return false;
    if (dirty.value) {
      conflict.value = conflictText(both);
      // The SaveBar is in view even where the note at the top of a long page is not.
      saveError.value = t.conflict.notSaved;
    }
    return true;
  }
  function discardAfterConflict() {
    conflict.value = "";
    reset();
  }

  onBeforeUnmount(() => {
    disposed = true;
    attempt++;
    request?.abort();
  });
  return { saved, loading, loadError, loadFailure, saving, saveError, conflict, dirty, load, save, reset, discardAfterConflict, isDisposed: () => disposed };
}
