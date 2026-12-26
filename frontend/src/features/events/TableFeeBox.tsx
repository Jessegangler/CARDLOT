// What the table at a finished show cost (#235). It is an expense in the books already: the ones near the date are
// suggested, and a person says which one it is. The expense itself isn't changed.

import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { signedCents } from "../inventory/dashboard/summaryLogic";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { dayLabel } from "../performance/dateRange";
import { linkTableFee, loadTableFees, type ShowResults } from "./eventsApi";

export function TableFeeBox({ made, changed }: { made: ShowResults; changed: () => void }) {
  const { show_id, profit_cents, table_fee } = made;
  const { busy, error, run } = useAction();
  const link = (entryId: number | null) => void run(() => linkTableFee(show_id, entryId), changed);
  return (
    <div className="card" role="group" aria-label="Table fee">
      <div className="lbl">Table fee</div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      {table_fee ? (
        <>
          <b className="events-amount">{formatCents(table_fee.cents)}</b>
          <div className="events-stat">
            <span>{table_fee.reference}</span>
            <span>{dayLabel(table_fee.entry_date, true)}</span>
          </div>
          <div className="events-stat">
            <span>Profit after it</span>
            <span>{signedCents(profit_cents - table_fee.cents)}</span>
          </div>
          <button className="btn2" hidden={!can("keep_books")} disabled={busy} onClick={() => link(null)}>
            Not this one
          </button>
        </>
      ) : (
        <Suggestions showId={show_id} busy={busy} link={link} />
      )}
    </div>
  );
}

function Suggestions({ showId, busy, link }: { showId: number; busy: boolean; link: (entryId: number) => void }) {
  const fees = useLoad(() => loadTableFees(showId), String(showId));
  if (fees.error) return <div role="alert">{fees.error}</div>;
  if (!fees.data) return null;
  if (!fees.data.length) {
    return (
      <p>None in the books yet. Once it is added as an expense of the kind for show tables and booths, pick it here.</p>
    );
  }
  return (
    <>
      <p>Which expense paid for the table?</p>
      {fees.data.map((fee) => (
        <button
          key={fee.entry_id}
          className="btn2 events-fee"
          disabled={busy || !can("keep_books")}
          onClick={() => link(fee.entry_id)}
        >
          <span>
            {fee.reference}, {dayLabel(fee.entry_date, true)}
          </span>
          <b>{formatCents(fee.cents)}</b>
        </button>
      ))}
    </>
  );
}
