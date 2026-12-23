// Sales added up by period, price or channel, with the same columns every time. With `pick`, a row opens to show
// `detail` under it (What sells best lists the cards in the group). With `picking`, clicking a row highlights it, and
// clicking it again takes the highlight off (Channels).

import { Fragment, type ReactNode } from "react";
import type { BreakdownRow } from "./breakdownLogic";
import { money, show } from "./salesLogic";

export function BreakdownTable({
  first,
  rows,
  open = null,
  pick,
  detail,
  picking,
}: {
  first: string;
  rows: BreakdownRow[];
  open?: string | null;
  pick?: (label: string) => void;
  detail?: (label: string) => ReactNode;
  picking?: { picked: string[]; toggle: (label: string) => void; name: (label: string) => ReactNode };
}) {
  const click = pick ?? picking?.toggle;
  const rowClass = (label: string) =>
    picking?.picked.includes(label) ? "perf-pickable perf-lot-picked" : click ? "perf-pickable" : undefined;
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
            <Fragment key={row.label}>
              <tr className={rowClass(row.label)} onClick={click ? () => click(row.label) : undefined}>
                <td>
                  {pick ? (
                    <button className="perf-expand" aria-expanded={open === row.label}>
                      {open === row.label ? "▾" : "▸"} {row.label}
                    </button>
                  ) : picking ? (
                    <button className="perf-lot-name" aria-pressed={picking.picked.includes(row.label)}>
                      {picking.name(row.label)}
                    </button>
                  ) : (
                    row.label
                  )}
                </td>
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
              {open === row.label && detail ? (
                <tr className="perf-detail">
                  <td colSpan={9}>{detail(row.label)}</td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
