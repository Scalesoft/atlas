/**
 * Back closes what covers the whole view (a phone's dock or drawer, the history dialog) before it leaves the view (SHELL-2).
 * The browser has already moved when it says so, so the step is taken back and the listeners of the application never hear of it.
 * No entry of its own is pushed for the covering: browsers skip entries a page added without a gesture, and closing it by its button
 * would leave the entry behind.
 * `close` closes it and says whether there was any. A browser without the Navigation API does not say which way the step went: the
 * covering closes and the step goes on.
 */
export function installCoveringStep(close: () => boolean, win: Window = window): () => void {
  const navigation = (win as Window & { navigation?: Navigation }).navigation;
  let from: NavigationHistoryEntry | undefined;
  /** The entry on its way back, and the hashchange events both steps still fire. */
  let returning: number | undefined, hashes = 0;
  const moved = (event: NavigationCurrentEntryChangeEvent) => { from = event.navigationType === "traverse" ? event.from : undefined; };
  const stepped = (event: Event) => {
    const now = navigation?.currentEntry, left = from;
    from = undefined;
    if (returning !== undefined) {
      const back = returning === now?.index;
      returning = undefined;
      if (back) { event.stopImmediatePropagation(); return; }
      hashes = 0;
    }
    if (!close() || !left || !now || left.index === now.index) return;
    event.stopImmediatePropagation();
    returning = left.index;
    if (new URL(left.url!).hash !== new URL(now.url!).hash) hashes = 2;
    win.history.go(left.index - now.index);
  };
  const hashChanged = (event: Event) => { if (hashes) { hashes--; event.stopImmediatePropagation(); } };
  navigation?.addEventListener("currententrychange", moved);
  // In the capture phase: ahead of the shell, the settings router, the dialogs and the scroll memory, which listen on the window too.
  win.addEventListener("popstate", stepped, true);
  win.addEventListener("hashchange", hashChanged, true);
  return () => {
    navigation?.removeEventListener("currententrychange", moved);
    win.removeEventListener("popstate", stepped, true);
    win.removeEventListener("hashchange", hashChanged, true);
  };
}
