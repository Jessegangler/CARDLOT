/**
 * Whether this is a new business that is still being set up (#441): backend/cardlot/services/first_start.py. Set with the
 * business's details, before any page opens. "" for a CARDLOT that was there before: it never shows any of it.
 */

export type FirstStartShown = "" | "pages" | "list" | "closed";

let shown: FirstStartShown = "";

export function setFirstStart(now: FirstStartShown | undefined): void {
  shown = now ?? "";
}

export const firstStart = (): FirstStartShown => shown;
