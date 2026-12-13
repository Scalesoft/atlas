import { removeStoredByPrefix } from "../lib/browserStorage";

// Apart from boardBatchStore so that the shell's sign-out does not put the board's store into the eager bundle.
/** The key prefix of the kept board batches: a sign-out finds them all by it. */
export const BOARD_BATCHES_PREFIX = "atlas.boardBatches:";
/** Raised by a sign-out: a store made before it keeps nothing more. */
let epoch = 0;
export const boardBatchEpoch = () => epoch;

/** Sign-out: no change made under an account waits in this browser for whoever uses it next. */
export function forgetBoardBatches() {
  epoch++;
  removeStoredByPrefix(BOARD_BATCHES_PREFIX);
}
