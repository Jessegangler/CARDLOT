/**
 * The figure widgets on the bookkeeping dashboard (B11), modelled on Xero's business overview: cash in and out,
 * profit and loss, sales by channel and the account watchlist. Figures come from GET /api/bookkeeping/dashboard.
 */

import { useState } from "react";
import type { DashboardFigures, ProfitFigures } from "../../api";
import { accountLabel, money } from "../../format";
import type { GoTo } from "../../navigation";

const CHANNEL_LABELS: Record<string, string> = {
  ebay: "eBay",
  whatnot: "Whatnot",
  direct: "Direct (DMs)",
  in_person: "In person",
};

/** "2026-12" -> "Dec". */
function monthName(month: string, style: "short" | "long" = "short"): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString("en-US", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
  });
}

const CHART_HEIGHT = 150;
const BAR_WIDTH = 14;
const BAR_GAP = 2; // surface gap between the two bars of a month
const GROUP_WIDTH = 90; // with the height, keeps the chart about 3 times wider than tall

/** Grouped bars per month: money in (blue) beside money out (orange), with a legend, hover read-out and a table. */
export function CashInOutChart({ months }: { months: DashboardFigures["cash_flow"] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const largest = Math.max(1, ...months.flatMap((m) => [m.money_in_cents, m.money_out_cents]));
  const barHeight = (cents: number) => (cents / largest) * CHART_HEIGHT;
  const shown = months[hovered ?? months.length - 1];

  return (
    <div className="bkViz">
      <div className="bkLegend">
        <span>
          <i className="bkSwatch bkSeriesIn" /> Money in
        </span>
        <span>
          <i className="bkSwatch bkSeriesOut" /> Money out
        </span>
      </div>
      <div className="bkVizReadout" aria-live="polite">
        {shown
          ? `${monthName(shown.month, "long")}: in ${money(shown.money_in_cents)}, out ${money(shown.money_out_cents)}`
          : ""}
      </div>
      <svg
        role="img"
        aria-label="Money in and out of the bank accounts, last six months"
        viewBox={`0 0 ${GROUP_WIDTH * months.length} ${CHART_HEIGHT + 20}`}
        className="bkBars"
      >
        <line x1="0" x2={GROUP_WIDTH * months.length} y1={CHART_HEIGHT} y2={CHART_HEIGHT} className="bkAxis" />
        {months.map((month, index) => {
          const center = index * GROUP_WIDTH + GROUP_WIDTH / 2;
          const inHeight = barHeight(month.money_in_cents);
          const outHeight = barHeight(month.money_out_cents);
          return (
            <g
              key={month.month}
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
              className={hovered === index ? "bkBarGroup bkBarGroupOn" : "bkBarGroup"}
            >
              <rect x={index * GROUP_WIDTH} y="0" width={GROUP_WIDTH} height={CHART_HEIGHT} className="bkHitArea" />
              <rect
                x={center - BAR_WIDTH - BAR_GAP / 2}
                y={CHART_HEIGHT - inHeight}
                width={BAR_WIDTH}
                height={inHeight}
                rx="3"
                className="bkSeriesIn"
              />
              <rect
                x={center + BAR_GAP / 2}
                y={CHART_HEIGHT - outHeight}
                width={BAR_WIDTH}
                height={outHeight}
                rx="3"
                className="bkSeriesOut"
              />
              <text x={center} y={CHART_HEIGHT + 15} textAnchor="middle" className="bkAxisLabel">
                {monthName(month.month)}
              </text>
            </g>
          );
        })}
      </svg>
      <details>
        <summary className="bkMuted">Show as a table</summary>
        <table className="bkTable">
          <thead>
            <tr>
              <th>Month</th>
              <th className="num">Money in</th>
              <th className="num">Money out</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month.month}>
                <td>{monthName(month.month, "long")}</td>
                <td className="num">{money(month.money_in_cents)}</td>
                <td className="num">{money(month.money_out_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Income, cost of sales, expenses and net profit, for this month beside the year to date. */
export function ProfitAndLossTable({
  month,
  yearToDate,
  go,
}: {
  month: ProfitFigures;
  yearToDate: ProfitFigures;
  go: GoTo;
}) {
  const rows: { label: string; key: keyof ProfitFigures }[] = [
    { label: "Income", key: "income_cents" },
    { label: "Cost of goods sold", key: "cost_of_sales_cents" },
    { label: "Expenses", key: "expenses_cents" },
  ];
  return (
    <>
      <table className="bkTable">
        <thead>
          <tr>
            <th></th>
            <th className="num">This month</th>
            <th className="num">Year to date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td>{row.label}</td>
              <td className="num">{money(month[row.key])}</td>
              <td className="num">{money(yearToDate[row.key])}</td>
            </tr>
          ))}
          <tr className="bkTotalRow">
            <td>Net profit</td>
            <td className={month.net_profit_cents < 0 ? "num bkBad" : "num"}>{money(month.net_profit_cents)}</td>
            <td className={yearToDate.net_profit_cents < 0 ? "num bkBad" : "num"}>
              {money(yearToDate.net_profit_cents)}
            </td>
          </tr>
        </tbody>
      </table>
      <button className="acctLink bkCardLink" onClick={() => go("reports", "profit-and-loss")}>
        Go to the Profit and Loss report
      </button>
    </>
  );
}

/** This year's income per channel, as bars of one colour (a comparison of sizes, not of kinds). */
export function SalesByChannel({ sales }: { sales: Record<string, number> }) {
  const largest = Math.max(1, ...Object.values(sales));
  if (Object.values(sales).every((cents) => cents === 0)) {
    return (
      <p className="bkMuted">
        No sales with a channel yet this year. Sales brought over from Xero have no channel, so they show only in the
        totals.
      </p>
    );
  }
  return (
    <table className="bkTable bkChannelTable">
      <tbody>
        {Object.entries(sales).map(([channel, cents]) => (
          <tr key={channel}>
            <td>{CHANNEL_LABELS[channel] ?? channel}</td>
            <td className="bkChannelBarCell" aria-hidden="true">
              <span className="bkChannelBar" style={{ width: `${Math.max(0, (cents / largest) * 100)}%` }} />
            </td>
            <td className="num">{money(cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AccountWatchlist({ accounts }: { accounts: DashboardFigures["watchlist"] }) {
  return (
    <table className="bkTable">
      <thead>
        <tr>
          <th>Account</th>
          <th className="num">This month</th>
          <th className="num">YTD</th>
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr key={account.account_id}>
            <td>{accountLabel(account)}</td>
            <td className="num">{money(account.month_cents)}</td>
            <td className="num">{money(account.ytd_cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
