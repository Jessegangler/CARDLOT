import { useCallback, useEffect, useRef, type RefCallback } from "react";
import { useEscape } from "./useEscape";

/**
 * Closes a menu or pop-up list on a click anywhere outside it, or on Escape.
 * Put the returned ref on everything that belongs to the menu: its panel, and the button that opens it (otherwise a
 * click on the button would close the menu and open it again).
 * When the menu closes with the keyboard in it, the keyboard is back on what opened it.
 */
export function useClickAway(open: boolean, close: () => void): RefCallback<HTMLElement> {
  const menuParts = useRef(new Set<HTMLElement>());
  const latestClose = useRef(close);

  useEffect(() => {
    latestClose.current = close;
  }, [close]);

  useEscape(open, close);

  useEffect(() => {
    if (!open) return;
    const openedFrom = document.activeElement;
    return () => {
      const isLost = !document.activeElement || document.activeElement === document.body;
      if (isLost && openedFrom instanceof HTMLElement) openedFrom.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      const clicked = event.target as Node;
      if (![...menuParts.current].some((part) => part.contains(clicked))) latestClose.current();
    };
    // Capture phase, so a screen that stops its own mouse events cannot keep the menu open.
    document.addEventListener("mousedown", closeOutside, true);
    return () => document.removeEventListener("mousedown", closeOutside, true);
  }, [open]);

  return useCallback((part: HTMLElement | null) => {
    if (!part) return;
    const parts = menuParts.current;
    parts.add(part);
    return () => {
      parts.delete(part);
    };
  }, []);
}
