import type { ReactNode } from "react";

/** A form shown to someone who may read what is in it but not change it (#437): every box and button in it is off. */
export function LookOnly({ when, children }: { when: boolean; children: ReactNode }) {
  if (!when) return children;
  return (
    <fieldset className="look-only" disabled>
      {children}
    </fieldset>
  );
}
