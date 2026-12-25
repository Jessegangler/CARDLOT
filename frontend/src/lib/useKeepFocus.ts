import { useEffect, useState, type RefObject } from "react";

/** The windows that are open, the latest opened last. Only that one keeps the keyboard. */
const openWindows: HTMLElement[] = [];

const CAN_FOCUS =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

/**
 * For a window over the page. The keyboard goes into it when it opens, Tab goes round inside it, and when it closes the
 * keyboard is back on what opened it. The window's element needs tabIndex={-1}: it gets the focus itself, so a screen
 * reader says its name and a phone doesn't open its keyboard yet.
 */
export function useKeepFocus(box: RefObject<HTMLElement | null>): void {
  // While rendering, so before a box in the window can take the focus.
  const [openedFrom] = useState(() => document.activeElement);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    if (!element.contains(document.activeElement)) element.focus();
    openWindows.push(element);

    const keepInside = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || openWindows.at(-1) !== element) return;
      const focused = document.activeElement;
      const inside = [...element.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter(
        (each) => each.tabIndex >= 0 && each.getClientRects().length > 0,
      );
      const isIn = element.contains(focused) && focused !== element;
      // A window of another kind lies over this one.
      if (!isIn && focused?.closest('[role="dialog"]') && focused !== element) return;
      const edge = event.shiftKey ? inside[0] : inside.at(-1);
      if (isIn && focused !== edge) return;
      event.preventDefault();
      (event.shiftKey ? inside.at(-1) : inside[0])?.focus();
    };
    document.addEventListener("keydown", keepInside);
    // What had the keyboard can go away, like a button that brings the next step, or be off while it saves.
    let latest: Element = element;
    const note = (event: FocusEvent) => {
      latest = event.target as Element;
    };
    element.addEventListener("focusin", note);
    const steps = new MutationObserver(() => {
      if (document.activeElement !== document.body || openWindows.at(-1) !== element) return;
      const next = latest.isConnected ? latest : element;
      if (next instanceof HTMLElement && !next.matches(":disabled")) next.focus({ preventScroll: true });
    });
    steps.observe(element, { childList: true, subtree: true, attributeFilter: ["disabled"] });
    return () => {
      steps.disconnect();
      element.removeEventListener("focusin", note);
      document.removeEventListener("keydown", keepInside);
      openWindows.splice(openWindows.indexOf(element), 1);
      const focused = document.activeElement;
      const isLost = !focused || focused === document.body || element.contains(focused);
      if (isLost && openedFrom instanceof HTMLElement && openedFrom.isConnected)
        openedFrom.focus({ preventScroll: true });
    };
  }, [box, openedFrom]);
}
