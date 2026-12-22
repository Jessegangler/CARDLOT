// The sales of this show, newest first: the ones still being saved, then the ones in the books, each with Undo and Fix.

import { formatCents } from "../purchase/purchaseLogic";
import { checkSale } from "./saleLogic";
import { SHOW_PAYMENT_LABELS, type OpenShow, type ShowSale } from "./showModeLogic";
import type { Sales } from "./useSales";

interface SoldListProps {
  show: OpenShow;
  sales: Sales;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  undo: (sale: ShowSale) => Promise<void>;
  /** Called when a sale is open again on the sell screen. */
  onFix: () => void;
}

export function SoldList({ show, sales, busy, run, undo, onFix }: SoldListProps) {
  // Fix opens the sale in the same boxes, so a half-typed sale has to be finished first.
  const typing = sales.draft.cards.length > 0;
  const fixTitle = typing ? "Finish or clear the sale you are typing first" : undefined;
  return (
    <>
      <div className="lbl show-mode-list-head">Sold ({show.sales.length})</div>
      {[...sales.waiting].reverse().map((sale) => (
        <div key={sale.draft.id} className={sale.problem ? "show-mode-line show-mode-failed" : "show-mode-line"}>
          <div className="show-mode-what">
            {sale.draft.cards.map((card, index) => (
              <div key={index}>{card.description}</div>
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
                title={fixTitle}
                onClick={() =>
                  run(async () => {
                    await sales.fixWaiting(sale);
                    onFix();
                  })
                }
              >
                Fix
              </button>
            </>
          ) : null}
        </div>
      ))}
      {[...show.sales].reverse().map((sale) => {
        const name = sale.lines[0]?.serial || sale.lines[0]?.description;
        return (
          <div key={sale.client_id} className="show-mode-line">
            <div className="show-mode-what">
              {sale.lines.map((line, index) => (
                <div key={index}>{line.description}</div>
              ))}
              <small>
                {sale.lines.map((line) => line.serial).join(", ")}
                {sale.lines.some((line) => line.was_listed) ? <b> · Marked Listed. Check eBay.</b> : null}
              </small>
            </div>
            <span className="show-mode-paid">
              {formatCents(sale.total_cents)}
              <small>{SHOW_PAYMENT_LABELS[sale.payment_method]}</small>
            </span>
            <button
              className="btn2"
              aria-label={`Undo sale ${name}`}
              disabled={busy}
              onClick={() => run(() => undo(sale))}
            >
              Undo
            </button>
            <button
              className="btn2"
              aria-label={`Fix sale ${name}`}
              disabled={busy || typing || sale.lines.some((line) => line.card_id === null)}
              title={fixTitle}
              onClick={() =>
                run(async () => {
                  await sales.fix(sale);
                  onFix();
                })
              }
            >
              Fix
            </button>
          </div>
        );
      })}
    </>
  );
}
