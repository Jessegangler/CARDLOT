// DEVELOPMENT TOOLS (#475): after everything is cleared, this browser must not show or send any of it either.

/** Each person's colours (appLogic.js): a look, not data. */
const KEPT = "cardlot.theme.";

/** Forgets what this browser kept, such as a sale at a card show that wasn't saved yet. The practice copy has a web
 * address of its own, so nothing the real CARDLOT kept is touched. */
export function forgetBrowserCopies() {
  Object.keys(window.localStorage)
    .filter((key) => !key.startsWith(KEPT))
    .forEach((key) => window.localStorage.removeItem(key));
}

/** Loads the app again: every page still holds what it loaded before. */
export function startOver() {
  window.location.reload();
}
