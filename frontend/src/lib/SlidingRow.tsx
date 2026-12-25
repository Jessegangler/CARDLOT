import { useEffect, useRef, type ReactNode } from "react";

interface SlidingRowProps {
  className: string;
  /** What is open. When it changes, its button (marked with aria-current, aria-selected or aria-pressed) is brought into view. */
  open: string;
  role?: "tablist";
  children: ReactNode;
}

/** A row of buttons that stays one line on a phone and slides sideways under a finger (theme/phone.css). */
export function SlidingRow({ className, open, role, children }: SlidingRowProps) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = row.current;
    const button = box?.querySelector<HTMLElement>(
      '[aria-current="page"], [aria-selected="true"], [aria-pressed="true"]',
    );
    // By hand: scrollIntoView would move the page too.
    if (box && button) box.scrollLeft = button.offsetLeft - (box.clientWidth - button.offsetWidth) / 2;
  }, [open]);
  return (
    <div ref={row} className={`sliding-row ${className}`} role={role}>
      {children}
    </div>
  );
}
