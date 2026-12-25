/**
 * Sold cards that still have to go in the mail (#153). A partner clicks "Shipped" once per sale; it only notes who and
 * when, and nothing goes to eBay or Whatnot. Which sales are listed is decided in backend services/shipping.py.
 */

import { useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import { dayLabel } from "../performance/dateRange";
import { loadShipping, markShipped, undoShipped, type Shipment } from "./shippingApi";

function waited(days: number): string {
  if (days === 0) return "sold today";
  return days === 1 ? "waiting 1 day" : `waiting ${days} days`;
}

export function ShippingWatch({ canChange }: { canChange: boolean }) {
  const list = useLoad(loadShipping);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = async (save: (row: Shipment) => Promise<unknown>, row: Shipment) => {
    setBusy(true);
    setError("");
    try {
      await save(row);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    list.reload(); // also after an error: another partner may have clicked first
    setBusy(false);
  };

  if (list.error) return <div className="sbWhat">{list.error}</div>;
  if (!list.data) return <div className="sbWhat">Loading…</div>;
  const { since, to_ship: toShip, shipped } = list.data;
  return (
    <div className="card">
      <div className="sbWhat">
        {toShip.length === 0 ? "Nothing is waiting to ship. " : null}
        {since ? `Sales from before ${dayLabel(since, true)} aren't listed. ` : null}
        An eBay sale shows here once its payout is in CARDLOT.
      </div>
      {error ? <div role="alert">{error}</div> : null}
      {toShip.map((row) => (
        <div key={`${row.kind}-${row.id}`} className="sabo-line">
          <div className="sabo-line-text">
            <Cards row={row} />
            <div className="sbWhat">
              {row.channel} · {dayLabel(row.sold_date, true)} · <b>{waited(row.days_waiting)}</b>
            </div>
            {row.note ? <div className="sbWhat">{row.note}</div> : null}
          </div>
          {canChange ? (
            <button className="btn" disabled={busy} onClick={() => change(markShipped, row)}>
              Shipped
            </button>
          ) : null}
        </div>
      ))}
      {shipped.length ? (
        <>
          <div className="lbl sabo-box-sub">Shipped in the last 7 days</div>
          {shipped.map((row) => (
            <div key={`${row.kind}-${row.id}`} className="sabo-line">
              <div className="sabo-line-text">
                <Cards row={row} />
                <div className="sbWhat">
                  {row.channel} · marked by {row.shipped_by}
                </div>
              </div>
              {canChange ? (
                <button className="btn2" disabled={busy} onClick={() => change(undoShipped, row)}>
                  Undo
                </button>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
}

function Cards({ row }: { row: Shipment }) {
  return (
    <>
      {row.cards.map((card, index) => (
        <div key={index}>
          {card.serial ? <strong>{card.serial} </strong> : null}
          {card.description}
        </div>
      ))}
    </>
  );
}
