import { computed, inject, nextTick, onBeforeUnmount, provide, ref, shallowReactive, watch, type ComputedRef, type InjectionKey, type Ref } from "vue";
import { holdUnsavedWork } from "../../lib/unsavedWork";

/**
 * Unsaved changes of the page on stage. A page with a SaveBar holds its draft here with its save and discard;
 * the shell asks before leaving (Zůstat / Zahodit / Uložit) instead of blocking navigation.
 * A draft that cannot be saved from outside (a wizard, a secret shown once) holds only `discard` or nothing;
 * the question then offers Zůstat / Zahodit. Several drafts of one page (its form, a wizard or a secret inside it) are held side by side.
 */
export interface DirtyHandlers {
  save?: () => Promise<void> | void;
  discard?: () => void;
  /** What is lost, where „neuložené změny“ would not say it (a secret shown once). */
  message?: string;
}
export interface DirtyGuard {
  dirty: ComputedRef<boolean>;
  /** Every unsaved draft can be saved from the question. */
  canSave: ComputedRef<boolean>;
  message: ComputedRef<string | undefined>;
  /** Holds a draft until the returned release is called. */
  hold(dirty: Readonly<Ref<boolean>>, handlers: DirtyHandlers): () => void;
  /** The page was left: its drafts no longer count until they are edited again. */
  release(): void;
  save(): Promise<void>;
  discard(): void;
}
interface Draft {
  dirty: Readonly<Ref<boolean>>;
  handlers: DirtyHandlers;
  dropped: Ref<boolean>;
}

const key: InjectionKey<DirtyGuard> = Symbol("settings-dirty-guard");

export function createDirtyGuard(): DirtyGuard {
  const drafts = shallowReactive(new Set<Draft>());
  const unsaved = computed(() => [...drafts].filter((draft) => draft.dirty.value && !draft.dropped.value));
  const release = () => unsaved.value.forEach((draft) => (draft.dropped.value = true));
  return {
    dirty: computed(() => unsaved.value.length > 0),
    // Once nothing is unsaved, both keep what the question said, so it does not change while it fades out.
    canSave: computed<boolean>((before) => (unsaved.value.length ? unsaved.value.every((draft) => !!draft.handlers.save) : before ?? true)),
    message: computed<string | undefined>((before) => (unsaved.value.length ? unsaved.value.find((draft) => draft.handlers.message)?.handlers.message : before)),
    hold(dirty, handlers) {
      const draft: Draft = { dirty, handlers, dropped: ref(false) };
      const stop = watch(dirty, (value) => { if (!value) draft.dropped.value = false; });
      drafts.add(draft);
      return () => {
        stop();
        drafts.delete(draft);
      };
    },
    release,
    async save() {
      for (const draft of unsaved.value) await draft.handlers.save?.();
      // A draft compared with a prop is clean only once its parent has passed the saved value down.
      await nextTick();
    },
    discard() {
      drafts.forEach((draft) => draft.handlers.discard?.());
      release();
    },
  };
}

export function provideDirtyGuard(guard: DirtyGuard) {
  provide(key, guard);
}
export function useDirtyGuard(): DirtyGuard | undefined {
  return inject(key, undefined);
}

/**
 * Hands an unsaved draft to the dirty guard of its surface: the settings shell and the profile ask
 * Zůstat / Zahodit / Uložit before leaving, the first-run module wizard keeps its steps closed.
 * Outside such a surface (a person dock, a page's sharing) it counts as unsaved work of the tab.
 */
export function useDraftGuard(dirty: Readonly<Ref<boolean>>, handlers: DirtyHandlers = {}) {
  onBeforeUnmount(useDirtyGuard()?.hold(dirty, handlers) ?? holdUnsavedWork(() => dirty.value));
}
