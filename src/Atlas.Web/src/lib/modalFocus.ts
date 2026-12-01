/**
 * The focus a closing modal gives back (AppDialog.finishHide) goes to a surface that opened beneath it and asked for it, rather than to the
 * modal's opener: the person dock a search result opened while the palette folds away (WorkspaceSidePanel.focusPanel). One claim at a time;
 * the claim says whether it took the focus (a dock closed meanwhile does not), and the opener gets it otherwise.
 */
let claim: (() => boolean) | null = null;

export function claimFocusAfterModal(focus: () => boolean) { claim = focus; }

/** The pending claim, taken: the modal that closes calls it instead of focusing its opener when it answers true. */
export function takeFocusClaim(): (() => boolean) | null {
  const pending = claim;
  claim = null;
  return pending;
}
