// A finished Whatnot stream (#375): what sold, for how much, and whether its payout is in the books yet. Only to look
// at: the results were saved at the end of the stream, and nothing here records a sale.

import type { ViewProps } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { loadShow, type OpenedShow, type ShownCard } from "../inventory/whatnot/whatnotApi";
import { MARK_LABELS } from "../inventory/whatnot/whatnotLogic";
import { dayLabel } from "../performance/dateRange";
import "../inventory/whatnot/stream.css";

export function FinishedStream({ v, showId }: ViewProps & { showId: number }) {
  const { data: show, error } = useLoad(() => loadShow(showId), String(showId));
  return (
    <div className="show-mode">
      <div className="show-mode-top">
        <div>
          <button className="btn2" onClick={() => v.openEvents("all")}>
            ← All events
          </button>
          <h1 className="h2">{show?.name ?? "Whatnot stream"}</h1>
          {show ? <div className="lbl">{dayLabel(show.show_date, true)} · Whatnot stream</div> : null}
        </div>
      </div>
      {!show ? (
        <div role={error ? "alert" : undefined} className={error ? "purchase-error" : "lbl"}>
          {error || "Loading…"}
        </div>
      ) : null}
      {show?.status === "open" ? (
        <section className="card">
          The results of this stream aren&apos;t saved yet.{" "}
          <button className="btn2" onClick={() => v.openEvents("whatnot")}>
            Go to the stream
          </button>
        </section>
      ) : null}
      {show?.status === "done" ? <Results show={show} /> : null}
    </div>
  );
}

function Results({ show }: { show: OpenedShow }) {
  const sold = show.cards.filter((row) => row.result === "sold");
  const others = show.cards.filter((row) => row.result !== "sold");
  const total = (rows: ShownCard[]) => rows.reduce((sum, row) => sum + (row.sold_cents ?? 0), 0);
  const waiting = sold.filter(isWaiting);
  const booked = sold.filter((row) => row.in_books);
  return (
    <>
      <div className="events-boxes">
        <Figure label={`Sold (${sold.length})`} value={formatCents(total(sold))} />
        <Figure label={`Waiting for the payout (${waiting.length})`} value={formatCents(total(waiting))} />
        <Figure label={`In the books (${booked.length})`} value={formatCents(total(booked))} />
      </div>
      <Cards title="Sold cards" rows={sold} note={payoutWords} />
      <Cards title="Not sold" rows={others} note={(row) => (row.result ? MARK_LABELS[row.result] : "")} />
    </>
  );
}

const isWaiting = (row: ShownCard) => !row.in_books && row.card.status === "sold";

function payoutWords(row: ShownCard): string {
  if (row.in_books) return "In the books";
  return isWaiting(row) ? "Waiting for the payout" : "Not marked sold any more";
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="card" role="group" aria-label={label}>
      <div className="lbl">{label}</div>
      <b className="events-amount">{value}</b>
    </div>
  );
}

function Cards({ title, rows, note }: { title: string; rows: ShownCard[]; note: (row: ShownCard) => string }) {
  if (rows.length === 0) return null;
  return (
    <section className="card" aria-label={title}>
      <h2 className="lbl">{title}</h2>
      <ol className="stream-order">
        {rows.map((row) => (
          <li key={row.card.id} className="stream-row">
            <span className="stream-row-name">
              {row.card.description}{" "}
              <span className="stream-note">
                {[row.card.serial, row.bundle ? "2-for-1" : "", note(row)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span>{row.sold_cents === null ? "" : formatCents(row.sold_cents)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
