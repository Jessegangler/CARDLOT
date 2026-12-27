// The last page of wrapping up a card show (#273): what it puts in the books, in plain words, and the one OK that books
// all of it. A wrong line is corrected from here, by tapping it. After the OK the page shows what was booked.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { signedCents } from "../inventory/dashboard/summaryLogic";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import type { Update } from "./CardShowPage";
import { ChangeEntry } from "./ChangeEntry";
import { PlayRecap } from "./PlayRecap";
import { bookShow, loadBooking, type BookingPart } from "./eventsApi";
import { showVersion } from "./runningListLogic";

interface BookkeepingPageProps extends ViewProps {
  show: OpenShow;
  update: Update;
  back: () => void;
}

const plainly = (parts: BookingPart[]) =>
  parts.map(({ label, cents }) => `${label}: ${signedCents(cents)}`).join(" · ");

export function BookkeepingPage({ v, show, update, back }: BookkeepingPageProps) {
  const booking = useLoad(() => loadBooking(show.id), showVersion(show));
  const [changingId, setChangingId] = useState("");
  const { busy, error, run } = useAction();
  const made = booking.data;
  const changing = [...show.sales, ...(show.buys ?? [])].find((entry) => entry.client_id === changingId);
  // Also after a refusal: something was changed on another device, and this shows it.
  const sayOk = (version: string) => run(() => bookShow(show.id, version).finally(booking.reload));

  return (
    <section className="events-books" aria-label="Bookkeeping">
      <div className="show-mode-row show-mode-between">
        <h2 className="h2">Bookkeeping</h2>
        <button className="btn2" onClick={back}>
          ← Back to the stats
        </button>
      </div>
      {made ? (
        <>
          <div role="status">
            {made.booked
              ? "All of this is in the books. If you change something now, the books follow."
              : "Nothing is in the books yet. Check it, tap a line to correct it, and say OK."}
          </div>
          {made.booked ? <PlayRecap showId={show.id} viewer={v.me} /> : null}
          <div className="card" role="group" aria-label="In all">
            <div className="lbl">In all</div>
            {made.totals.length ? null : "Nothing to book: no sales, buys or trades, and the cash is right."}
            {made.totals.map(({ label, cents }) => (
              <div key={label} className="events-stat">
                <span>{label}</span>
                <b>{signedCents(cents)}</b>
              </div>
            ))}
          </div>
          <div className="lbl">One by one ({made.entries.length})</div>
          {made.entries.map(({ client_id, what, parts }) => {
            const text = (
              <>
                <span>{what}</span>
                <small>{plainly(parts)}</small>
              </>
            );
            return (
              <div key={client_id} className="show-mode-line">
                {client_id ? (
                  <button className="events-line" onClick={() => setChangingId(client_id)}>
                    {text}
                  </button>
                ) : (
                  <div className="show-mode-what">{text}</div>
                )}
              </div>
            );
          })}
        </>
      ) : null}
      {booking.error || error ? (
        <div role="alert" className="purchase-error">
          {booking.error || error}
        </div>
      ) : null}
      {made && !made.booked && can("keep_books") ? (
        <button
          className="btn show-mode-big"
          disabled={busy || booking.loading}
          onClick={() => void sayOk(made.version)}
        >
          {busy ? "Booking…" : "OK, that's correct. Put it in the books"}
        </button>
      ) : null}
      {changing ? (
        <ChangeEntry
          v={v}
          show={show}
          entry={changing}
          hideCosts={false}
          update={update}
          close={() => setChangingId("")}
        />
      ) : null}
    </section>
  );
}
