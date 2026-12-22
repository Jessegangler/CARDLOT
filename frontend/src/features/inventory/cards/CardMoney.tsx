// The read-only money boxes in Card details: the cost with fees, and for a sold card its sale and profit.

import { money } from "../../bookkeeping/format";
import type { CardRecord } from "./cardEditLogic";

export function CardMoney({ card }: { card: CardRecord }) {
  const { sale } = card;
  const boxes: [label: string, value: string][] = [];
  if (card.purchase_fees_cents !== null) {
    boxes.push(["Cost after fees", money(card.cost_cents + card.purchase_fees_cents)]);
  }
  if (sale) {
    boxes.push(
      ["Sold date", sale.sold_date],
      ["Sold price", money(sale.price_cents)],
      ["Sold price after fees", sale.fees_known ? money(sale.net_cents) : ""],
      ["Profit before fees", money(sale.profit_before_fees_cents)],
      ["Profit after fees", sale.fees_known ? money(sale.profit_cents) : ""],
    );
  }
  return boxes.map(([label, value]) => (
    <div key={label} className="card-field">
      <span className="lbl">{label}</span>
      <span className="card-field-value">{value || "—"}</span>
    </div>
  ));
}
