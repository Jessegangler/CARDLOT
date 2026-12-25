import { useRef, type ReactNode, type RefObject } from "react";
import { useKeepFocus } from "./useKeepFocus";

interface OverlayProps {
  /** What a screen reader calls the window. */
  label: string;
  /** Closes it on a click beside the window. Leave it out where typed work could be lost. */
  onClickBeside?: () => void;
  ref?: RefObject<HTMLDivElement | null>;
  /** The darkened layer's look, where it isn't the usual one (Bookkeeping's is its own). */
  className?: string;
  children: ReactNode;
}

/** A window over the page, with the page darkened behind it. It keeps the keyboard: see useKeepFocus. */
export function Overlay({ label, onClickBeside, ref, className = "purchase-overlay", children }: OverlayProps) {
  const own = useRef<HTMLDivElement>(null);
  const box = ref ?? own;
  useKeepFocus(box);
  return (
    <div
      ref={box}
      className={className}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onClick={(event) => event.target === event.currentTarget && onClickBeside?.()}
    >
      {children}
    </div>
  );
}
