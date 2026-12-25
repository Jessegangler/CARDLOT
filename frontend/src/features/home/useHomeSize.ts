import { useSyncExternalStore } from "react";

export type HomeSize = "phone" | "tablet" | "desktop";

/** From here the three columns fit side by side. */
const DESKTOP = "(min-width: 1040px)";
/** From here a board's to-dos and notes fit side by side. */
const TABLET = "(min-width: 620px)";

const matches = (query: string) => window.matchMedia?.(query).matches ?? true;
const readSize = (): HomeSize => (matches(DESKTOP) ? "desktop" : matches(TABLET) ? "tablet" : "phone");

function subscribe(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

/** Which layout Home gets. Asked in code and not only in CSS, because the order of the page itself differs, and the
 * keyboard and screen readers have to follow that order. */
export function useHomeSize(): HomeSize {
  return useSyncExternalStore(subscribe, readSize);
}
