// What the low-value cards sell for each month, and a warning when they don't move.

import { formatCents } from "../purchase/purchaseLogic";
import type { LowValueCards } from "./lowValueApi";
import { averageCost, averagePrice, withCost } from "./lowValueLogic";

/** "2026-12" as "December 2026". */
function monthLabel(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function SlowStock({ pool }: { pool: LowValueCards }) {
  if (!pool.idle_since && pool.old_binders.length === 0) return null;
  return (
    <div className="purchase-warning" role="status">
      {pool.idle_since ? `No low-value cards were sold or given away since ${pool.idle_since}. ` : null}
      {pool.old_binders.length ? `Binders still here after 90 days: ${pool.old_binders.join(", ")}. ` : null}
      Maybe sell them as one bulk lot.
    </div>
  );
}

export function SoldPrices({ pool }: { pool: LowValueCards }) {
  if (pool.sold.length === 0) return null;
  const known = withCost(pool);
  return (
    <section className="card">
      <div className="lbl">What they sell for</div>
      <div className="low-value-intro">
        {averagePrice(pool.sold)} a card on average
        {known ? `, and the ones you have cost ${averageCost(known)} each` : ""}. Sold by count and in binders, without
        tax, before selling fees.
      </div>
      <table className="purchase-lines">
        <tbody>
          {[...pool.sold].reverse().map((month) => (
            <tr key={month.month}>
              <td>{monthLabel(month.month)}</td>
              <td className="amount">{month.cards.toLocaleString("en-US")} cards</td>
              <td className="amount">{formatCents(month.price_cents)}</td>
              <td className="amount">{averagePrice([month])} each</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
