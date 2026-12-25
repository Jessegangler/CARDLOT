import { useSyncExternalStore } from "react";

export type ScreenSize = "phone" | "tablet" | "desktop";

/** From here the three columns of Home fit side by side. */
const DESKTOP = "(min-width: 1040px)";
/** From here a board's to-dos and notes fit side by side. */
const TABLET = "(min-width: 620px)";

const matches = (query: string) => window.matchMedia?.(query).matches ?? true;
const readSize = (): ScreenSize => (matches(DESKTOP) ? "desktop" : matches(TABLET) ? "tablet" : "phone");

function subscribe(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

/** Which layout the page gets. Asked in code and not only in CSS, because the order of the page itself can differ, and the
 * keyboard and screen readers have to follow that order. */
export function useScreenSize(): ScreenSize {
  return useSyncExternalStore(subscribe, readSize);
}
