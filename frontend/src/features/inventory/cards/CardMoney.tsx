// The read-only money boxes in Card details: the cost with fees, and for a sold card its sale and profit.

import { money } from "../../bookkeeping/format";
import type { CardRecord } from "./cardEditLogic";

export function CardMoney({ card }: { card: CardRecord }) {
  const { sale } = card;
  const boxes: [label: string, value: string][] = [];
  const { cost_cents: cost, purchase_fees_cents: fees } = card;
  if (cost !== undefined && fees !== undefined && fees !== null) {
    boxes.push(["Cost after fees", money(cost + fees)]);
  }
  if (sale) {
    boxes.push(["Sold date", sale.sold_date]);
    if (sale.price_cents !== null) boxes.push(["Sold price", money(sale.price_cents)]);
  }
  // Someone who may not see costs isn't sent these (#582).
  if (sale?.net_cents !== undefined && sale.profit_before_fees_cents !== undefined && sale.profit_cents !== undefined) {
    boxes.push(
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
