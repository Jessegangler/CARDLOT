import { useEffect, type RefObject } from "react";

/** Moves the keyboard here when this appears and what was pressed for it is gone, so Tab doesn't start over at the top
 * of the page. */
export function useFocusIfLost(target: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const focused = document.activeElement;
    if (!focused || focused === document.body) target.current?.focus();
  }, [target]);
}
