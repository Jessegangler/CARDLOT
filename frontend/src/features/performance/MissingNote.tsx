// Says what a figure needs before it can be shown; opens to how to fix it, with a button to the right screen.

import { can } from "../../lib/whoIsIn";
import { NO_INVENTORY, type Missing } from "./missingData";

/** Opens a bookkeeping screen, optionally on one thing (bookkeeping/navigation.ts, `Focus`). */
export type OpenBooks = (tab: string, focus?: string) => void;

export function MissingNote({ missing, openBooks }: { missing: Missing; openBooks: OpenBooks }) {
  const { screen } = missing;
  return (
    <details className="perf-missing">
      <summary>{missing.short}</summary>
      <div>
        {missing.how}
        {screen && can("see_books") ? (
          <button className="btn2" onClick={() => openBooks(screen.tab)}>
            {screen.label}
          </button>
        ) : null}
      </div>
    </details>
  );
}

/** The empty inventory database, said once with its button in view rather than folded away (#199). */
export function EmptyDatabase({ openBooks }: { openBooks: OpenBooks }) {
  const { short, how, screen } = NO_INVENTORY;
  return (
    <section className="card perf-empty-database">
      <b>{short}</b>
      <p>{how}</p>
      {screen && can("see_books") ? (
        <button className="btn2" onClick={() => openBooks(screen.tab)}>
          {screen.label}
        </button>
      ) : null}
    </section>
  );
}
