// Sales that are "Sold" but not in the books yet: on their way, or stopped, with "Try again" and "Fix".

import { formatCents } from "../inventory/purchase/purchaseLogic";
import { checkSale, lineName } from "../inventory/showMode/saleLogic";
import { SHOW_PAYMENT_LABELS } from "../inventory/showMode/showModeLogic";
import type { Sales } from "../inventory/showMode/useSales";

interface WaitingSalesProps {
  sales: Sales;
  busy: boolean;
  run: (work: () => Promise<void>, after?: () => void) => Promise<void>;
  /** Called when a sale is open again on the sell screen. */
  onFix: () => void;
}

export function WaitingSales({ sales, busy, run, onFix }: WaitingSalesProps) {
  // Fix opens the sale in the same boxes, so a half-typed sale has to be finished first.
  const typing = sales.draft.cards.length > 0;
  return [...sales.waiting].reverse().map((sale) => (
    <div key={sale.draft.id} className={sale.problem ? "show-mode-line show-mode-failed" : "show-mode-line"}>
      <div className="show-mode-what">
        {sale.draft.cards.map((card, index) => (
          <div key={index}>{lineName(card)}</div>
        ))}
        <small role={sale.problem ? "alert" : undefined}>
          {sale.problem ? `Not saved. ${sale.problem}` : "Saving…"}
        </small>
      </div>
      <span className="show-mode-paid">
        {formatCents(checkSale(sale.draft).totalCents)}
        <small>{SHOW_PAYMENT_LABELS[sale.draft.payment]}</small>
      </span>
      {sale.problem ? (
        <>
          <button className="btn" onClick={() => sales.tryAgain(sale)}>
            Try again
          </button>
          <button
            className="btn2"
            disabled={busy || typing}
            title={typing ? "Finish or clear the sale you are typing first" : undefined}
            onClick={() => void run(() => sales.fixWaiting(sale), onFix)}
          >
            Fix
          </button>
        </>
      ) : null}
    </div>
  ));
}
