/**
 * "Look around first" (#441): this tab shows a made-up business. Every request then says so, and the server sends it to
 * a CARDLOT of its own (backend/cardlot/look_around.py). Other tabs, and this one after it is closed, show the real one.
 */

const LOOKING = "cardlot.looking-around";

export const LOOKING_HEADER = "X-Cardlot-Look-Around";

export function isLookingAround(): boolean {
  try {
    return sessionStorage.getItem(LOOKING) !== null;
  } catch {
    return false;
  }
}

/** Where the browser keeps something: the made-up business never shows or clears what belongs to the real one. */
export const keptApart = (key: string): string => (isLookingAround() ? `${key}@made-up` : key);

/** Opens CARDLOT again at Home, so nothing of the one stays on the screen of the other. */
function openOther(): void {
  window.history.replaceState(null, "", "#/");
  window.location.reload();
}

/** The server has the made-up business ready. Without room for the note, this tab stays in the real one. */
export function startLookingAround(): void {
  sessionStorage.setItem(LOOKING, "yes");
  openOther();
}

export function stopLookingAround(): void {
  sessionStorage.removeItem(LOOKING);
  openOther();
}
