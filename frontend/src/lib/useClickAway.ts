import { useCallback, useEffect, useRef, type RefCallback } from "react";

/**
 * Closes a menu or pop-up list on a click anywhere outside it, or on Escape.
 * Put the returned ref on everything that belongs to the menu: its panel, and the button that opens it (otherwise a
 * click on the button would close the menu and open it again).
 */
export function useClickAway(open: boolean, close: () => void): RefCallback<HTMLElement> {
  const menuParts = useRef(new Set<HTMLElement>());
  const latestClose = useRef(close);

  useEffect(() => {
    latestClose.current = close;
  }, [close]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      const clicked = event.target as Node;
      if (![...menuParts.current].some((part) => part.contains(clicked))) latestClose.current();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") latestClose.current();
    };
    // Capture phase, so a screen that stops its own mouse events cannot keep the menu open.
    document.addEventListener("mousedown", closeOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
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
