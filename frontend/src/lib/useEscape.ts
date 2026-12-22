import { useEffect, useRef } from "react";

/** What is open now, the latest opened last. Escape goes to that one only, so a list closes before its window. */
const openNow: (() => void)[] = [];

function closeLatest(event: KeyboardEvent) {
  if (event.key === "Escape" && !event.defaultPrevented) openNow.at(-1)?.();
}

/** Calls `onEscape` when Escape is pressed while `open`, unless something opened later is still open. */
export function useEscape(open: boolean, onEscape: () => void) {
  const latest = useRef(onEscape);

  useEffect(() => {
    latest.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!open) return;
    const call = () => latest.current();
    if (openNow.length === 0) document.addEventListener("keydown", closeLatest);
    openNow.push(call);
    return () => {
      openNow.splice(openNow.indexOf(call), 1);
      if (openNow.length === 0) document.removeEventListener("keydown", closeLatest);
    };
  }, [open]);
}

/**
 * Closes a window on Escape, like its ✕. Once something was typed or picked in a box, Escape leaves the window open,
 * so a stray key can't throw the work away; the window's own buttons still close it.
 */
export function useEscapeToClose(close: () => void) {
  const filledIn = useRef(false);

  useEffect(() => {
    const note = () => {
      filledIn.current = true;
    };
    document.addEventListener("input", note, true);
    return () => document.removeEventListener("input", note, true);
  }, []);

  useEscape(true, () => {
    if (!filledIn.current) close();
  });
}
