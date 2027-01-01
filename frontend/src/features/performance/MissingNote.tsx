// Says what a figure needs before it can be shown; opens to how to fix it, with a button to the right screen.

import { goTo } from "../../lib/goTo";
import { can } from "../../lib/whoIsIn";
import { NO_INVENTORY, type Missing } from "./missingData";

/** Opens a bookkeeping screen, optionally on one thing (bookkeeping/navigation.ts, `Focus`). */
export type OpenBooks = (tab: string, focus?: string) => void;

interface NoteProps {
  missing: Missing;
  openBooks: OpenBooks;
}

export function MissingNote({ missing, openBooks }: NoteProps) {
  return (
    <details className="perf-missing">
      <summary>{missing.short}</summary>
      <div>
        {missing.how}
        <FixIt missing={missing} openBooks={openBooks} />
      </div>
    </details>
  );
}

function FixIt({ missing: { screen, open = [] }, openBooks }: NoteProps) {
  return (
    <>
      {open
        .filter(({ needs }) => can(needs))
        .map(({ label, link }) => (
          <button key={label} className="btn2" onClick={() => goTo(link)}>
            {label}
          </button>
        ))}
      {screen && can("see_books") ? (
        <button className="btn2" onClick={() => openBooks(screen.tab)}>
          {screen.label}
        </button>
      ) : null}
    </>
  );
}

/** The empty inventory database, said once with its buttons in view rather than folded away (#199). */
export function EmptyDatabase({ openBooks }: { openBooks: OpenBooks }) {
  return (
    <section className="card perf-empty-database">
      <b>{NO_INVENTORY.short}</b>
      <p>{NO_INVENTORY.how}</p>
      <div className="perf-fix">
        <FixIt missing={NO_INVENTORY} openBooks={openBooks} />
      </div>
    </section>
  );
}
