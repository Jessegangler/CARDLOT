// What the show that was just closed made, with "Open again" for a sale someone forgot.

import { signedCents } from "../dashboard/summaryLogic";
import { formatCents } from "../purchase/purchaseLogic";
import { keptSales } from "./saleLogic";
import type { ShowResult } from "./showModeLogic";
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

export function LastShow({ result, busy, onOpenAgain }: LastShowProps) {
  const { show, profit_cents, left_out } = result;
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
          {profit_cents < 0 ? "loss" : "profit"} on what we sold
          {left_out > 0
            ? `, without ${left_out.toLocaleString("en-US")} ${left_out === 1 ? "card" : "cards"} whose cost we don't know`
            : ""}
        </small>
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
