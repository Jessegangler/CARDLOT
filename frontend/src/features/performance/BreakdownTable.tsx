// Sales added up by period, price or channel, with the same columns every time.

import type { BreakdownRow } from "./breakdownLogic";
import { money, show } from "./salesLogic";

export function BreakdownTable({ first, rows }: { first: string; rows: BreakdownRow[] }) {
  return (
    <div className="perf-table">
      <table>
        <thead>
          <tr>
            <th>{first}</th>
            <th>Cards</th>
            <th>Sales</th>
            <th>Card cost</th>
            <th>Fees</th>
            <th>Profit</th>
            <th>Per card</th>
            <th>Margin</th>
            <th>Days to sell</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>{row.cards}</td>
              <td>{money(row.salesCents)}</td>
              <td>{money(row.costCents)}</td>
              <td>{money(row.feesCents)}</td>
              <td className={row.profitCents < 0 ? "perf-loss" : ""}>
                <b>{money(row.profitCents)}</b>
              </td>
              <td>{money(row.cards ? row.profitCents / row.cards : 0, true)}</td>
              <td>{show("margin", row.margin)}</td>
              <td>{show("days", row.days)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
