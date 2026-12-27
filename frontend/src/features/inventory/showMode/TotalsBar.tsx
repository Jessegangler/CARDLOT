// The show at a glance: how much was sold and how it was paid, the tax, what we spent, and the cash that should be in the box.

import { collectsSalesTax } from "../../../lib/salesTax";
import { paymentName } from "../../../lib/moneyAccounts";
import { signedCents } from "../dashboard/summaryLogic";
import { formatCents } from "../purchase/purchaseLogic";
import { SHOW_PAYMENT_LABELS, showTotals, type OpenShow } from "./showModeLogic";

export function TotalsBar({ show }: { show: OpenShow }) {
  const { sales, soldCents, paid, taxCents, spentCents, tradedAway, tradedIn, tradeCashCents, tradeCashInCents } =
    showTotals(show);
  return (
    <dl className="show-totals" aria-label="The show so far">
      <div>
        <dt className="lbl">{sales === 1 ? "1 sale" : `${sales} sales`}</dt>
        <dd>{formatCents(soldCents)}</dd>
      </div>
      {paid.map(({ payment, cents }) => (
        <div key={payment}>
          <dt className="lbl">{paymentName(payment, SHOW_PAYMENT_LABELS)}</dt>
          <dd>{formatCents(cents)}</dd>
        </div>
      ))}
      {collectsSalesTax() ? (
        <div>
          <dt className="lbl">Tax in it</dt>
          <dd>{formatCents(taxCents)}</dd>
        </div>
      ) : null}
      {show.buys ? (
        <div>
          <dt className="lbl">Spent on buys</dt>
          <dd>{formatCents(spentCents)}</dd>
        </div>
      ) : null}
      {tradedAway > 0 ? (
        <>
          <div>
            <dt className="lbl">Cards traded</dt>
            <dd>
              {tradedAway} out, {tradedIn} in
            </dd>
          </div>
          <div>
            <dt className="lbl">Cash paid in trades</dt>
            <dd>{formatCents(tradeCashCents)}</dd>
          </div>
          <div>
            <dt className="lbl">Cash from trades</dt>
            <dd>{formatCents(tradeCashInCents)}</dd>
          </div>
        </>
      ) : null}
      {show.has_cash_box && show.expected_cash_cents !== undefined ? (
        <div className="show-totals-box">
          <dt className="lbl">{show.closed ? "Should have been in the box" : "Should be in the box"}</dt>
          <dd>{signedCents(show.expected_cash_cents)}</dd>
        </div>
      ) : null}
    </dl>
  );
}
