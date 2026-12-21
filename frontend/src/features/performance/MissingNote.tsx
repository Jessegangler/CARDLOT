// Says what a figure needs before it can be shown; opens to how to fix it, with a button to the right screen.

import type { Missing } from "./missingData";

export type OpenBooks = (tab: string) => void;

export function MissingNote({ missing, openBooks }: { missing: Missing; openBooks: OpenBooks }) {
  const { screen } = missing;
  return (
    <details className="perf-missing">
      <summary>{missing.short}</summary>
      <div>
        {missing.how}
        {screen ? (
          <button className="btn2" onClick={() => openBooks(screen.tab)}>
            {screen.label}
          </button>
        ) : null}
      </div>
    </details>
  );
}
