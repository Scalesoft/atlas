/**
 * localStorage for a remembered choice, which must never stop the page: blocked or unavailable storage (private mode,
 * disabled site data) reads as empty and ignores writes, so the choice then lasts the visit.
 */
/** The storage object itself for code that takes one as a parameter; undefined where access throws. */
export function browserStorage(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

export function removeStored(key: string): void {
  try { localStorage.removeItem(key); } catch { /* the choice lasts the visit */ }
}

export function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeStored(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* the choice lasts the visit */ }
}

/** Removes every key that starts with `prefix` (a sign-out's removal of what was kept for an account). */
export function removeStoredByPrefix(prefix: string): void {
  const storage = browserStorage();
  if (!storage) return;
  try {
    // Backwards: removing an item renumbers the ones after it.
    for (let index = storage.length - 1; index >= 0; index--) { const key = storage.key(index); if (key?.startsWith(prefix)) storage.removeItem(key); }
  } catch { /* blocked storage holds nothing of ours */ }
}
