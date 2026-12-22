// What the show that was just closed made, with "Open again" for a sale someone forgot.

import { signedCents } from "../dashboard/summaryLogic";
import { formatCents, PAYMENT_LABELS } from "../purchase/purchaseLogic";
import { keptSales } from "./saleLogic";
import { showTotals, type ShowResult } from "./showModeLogic";
import { TotalsBar } from "./TotalsBar";

interface LastShowProps {
  result: ShowResult;
  busy: boolean;
  onOpenAgain: () => void;
}

function countedAs(difference: number): string {
  if (difference === 0) return "the cash matches.";
  return `${formatCents(Math.abs(difference))} ${difference > 0 ? "over" : "short"}. It is in the books for Jesse to explain.`;
}

const cards = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "card" : "cards"}`;

export function LastShow({ result, busy, onOpenAgain }: LastShowProps) {
  const { show, profit_cents, left_out } = result;
  const totals = showTotals(show);
  // Another device closed the show while sales on this one hadn't been saved.
  const unsaved = keptSales(show.id).waiting.filter(
    (sale) => !show.sales.some(({ client_id }) => client_id === sale.draft.id),
  ).length;
  return (
    <section className="show-last" aria-label="The last show">
      <h2 className="h2">{show.name} is closed</h2>
      {unsaved > 0 ? (
        <div role="alert" className="purchase-error">
          {unsaved === 1 ? "1 sale on this device isn't" : `${unsaved} sales on this device aren't`} saved. Open the
          show again to save {unsaved === 1 ? "it" : "them"}, before you open another show.
        </div>
      ) : null}
      <div className="show-last-profit">
        {signedCents(profit_cents)}
        <small>
          {profit_cents < 0 ? "loss" : "profit"} on what we sold{totals.tradedAway > 0 ? " and traded away" : ""}
          {left_out > 0 ? `, without ${cards(left_out)} whose cost we don't know` : ""}
        </small>
      </div>
      <div>
        {cards(totals.cardsSold)} sold, {cards(totals.cardsBought)} bought
        {totals.tradedAway > 0 ? `, ${totals.tradedAway} traded away for ${totals.tradedIn}` : ""}.
        {totals.spent.length > 0
          ? ` Paid for buys: ${totals.spent.map(({ payment, cents }) => `${formatCents(cents)} ${PAYMENT_LABELS[payment]}`).join(", ")}.`
          : ""}
      </div>
      <TotalsBar show={show} />
      {show.counted_cash_cents === null ? null : (
        <div>
          Counted {formatCents(show.counted_cash_cents)}:{" "}
          {countedAs(show.counted_cash_cents - show.expected_cash_cents)}
        </div>
      )}
      <div className="show-mode-row show-mode-between">
        <span className="lbl">Forgot a sale? This works until the next show is opened.</span>
        <button className="btn2" disabled={busy} onClick={onOpenAgain}>
          Open again
        </button>
      </div>
    </section>
  );
}
