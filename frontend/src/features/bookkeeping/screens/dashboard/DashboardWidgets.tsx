/**
 * The figure widgets on the bookkeeping dashboard (B11), modelled on Xero's business overview: cash in and out,
 * net profit or loss, sales by channel and the account watchlist. Figures come from GET /api/bookkeeping/dashboard.
 */

import { useState } from "react";
import { businessYear, yearStart } from "../../../../lib/businessYear";
import { uses, usesChannel } from "../../../../lib/features";
import { placeOf } from "../../../../lib/places";
import type { DashboardFigures, ProfitFigures } from "../../api";
import { accountLabel, money, shortDate } from "../../format";
import type { GoTo } from "../../navigation";

const CHANNEL_LABELS: Record<string, string> = {
  ebay: "eBay",
  whatnot: "Whatnot",
  direct: "Direct (DMs)",
  in_person: "In person",
  consignment: "Consignment",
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
const GROUP_WIDTH = 55; // fits a third-of-the-page card with bars tall enough to compare

/**
 * Xero's "Cash in and out": the six months' totals and their difference, then grouped bars per month, cash in
 * (blue) beside cash out (orange), with a legend, hover read-out and a table.
 */
export function CashInOutChart({ months }: { months: DashboardFigures["cash_flow"] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const cashIn = months.reduce((sum, m) => sum + m.money_in_cents, 0);
  const cashOut = months.reduce((sum, m) => sum + m.money_out_cents, 0);
  const largest = Math.max(1, ...months.flatMap((m) => [m.money_in_cents, m.money_out_cents]));
  const barHeight = (cents: number) => (cents / largest) * CHART_HEIGHT;
  const shown = months[hovered ?? months.length - 1];

  return (
    <div className="bkViz">
      <div className="bkFigures">
        <Figure label="Cash in" cents={cashIn} />
        <Figure label="Cash out" cents={-cashOut} />
        <Figure label="Difference" cents={cashIn - cashOut} />
      </div>
      <div className="bkLegend">
        <span>
          <i className="bkSwatch bkSeriesIn" /> Cash in
        </span>
        <span>
          <i className="bkSwatch bkSeriesOut" /> Cash out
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

/** A headline amount with its label underneath, as at the top of Xero's dashboard cards. */
function Figure({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="bkFigure">
      <span className="bkFigureValue">{money(cents)}</span>
      <span className="bkMuted">{label}</span>
    </div>
  );
}

const PROFIT_CHART_HEIGHT = 140;
const PROFIT_CHART_WIDTH = 300;
const PROFIT_BAR_WIDTH = 110;

/**
 * Xero's "Net profit or loss, year to date": the net figure, the dates it covers, and income beside expenses
 * (cost of goods sold plus operating expenses) as two bars of one colour, with this month in the table view.
 */
export function NetProfitYearToDate({
  yearToDate,
  month,
  today,
  go,
}: {
  yearToDate: ProfitFigures;
  month: ProfitFigures;
  today: string;
  go: GoTo;
}) {
  const totalExpenses = (figures: ProfitFigures) => figures.cost_of_sales_cents + figures.expenses_cents;
  const bars = [
    { label: "Income", cents: yearToDate.income_cents },
    { label: "Expenses", cents: totalExpenses(yearToDate) },
  ];
  const largest = Math.max(1, ...bars.map((bar) => bar.cents));
  const rows: { label: string; pick: (figures: ProfitFigures) => number }[] = [
    { label: "Income", pick: (figures) => figures.income_cents },
    { label: "Cost of goods sold", pick: (figures) => figures.cost_of_sales_cents },
    { label: "Expenses", pick: (figures) => figures.expenses_cents },
    { label: "Net profit", pick: (figures) => figures.net_profit_cents },
  ];

  return (
    <div className="bkViz">
      <div className="bkFigure">
        <span className={yearToDate.net_profit_cents < 0 ? "bkFigureValue bkBad" : "bkFigureValue"}>
          {money(yearToDate.net_profit_cents)}
        </span>
        <span className="bkMuted">
          {shortDate(yearStart(businessYear(today)))} to {shortDate(today)}
        </span>
      </div>
      <svg
        role="img"
        aria-label={`Income ${money(bars[0].cents)} and expenses ${money(bars[1].cents)}, year to date`}
        viewBox={`0 0 ${PROFIT_CHART_WIDTH} ${PROFIT_CHART_HEIGHT + 20}`}
        className="bkBars"
      >
        <line x1="0" x2={PROFIT_CHART_WIDTH} y1={PROFIT_CHART_HEIGHT} y2={PROFIT_CHART_HEIGHT} className="bkAxis" />
        {bars.map((bar, index) => {
          const height = (Math.max(0, bar.cents) / largest) * PROFIT_CHART_HEIGHT;
          const center = (PROFIT_CHART_WIDTH / bars.length) * (index + 0.5);
          return (
            <g key={bar.label}>
              <title>{`${bar.label} ${money(bar.cents)}`}</title>
              <rect
                x={center - PROFIT_BAR_WIDTH / 2}
                y={PROFIT_CHART_HEIGHT - height}
                width={PROFIT_BAR_WIDTH}
                height={height}
                rx="3"
                className="bkSeriesIn"
              />
              <text x={center} y={PROFIT_CHART_HEIGHT + 15} textAnchor="middle" className="bkAxisLabel">
                {bar.label} {money(bar.cents)}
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
              <th></th>
              <th className="num">This month</th>
              <th className="num">Year to date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className={row.label === "Net profit" ? "bkTotalRow" : undefined}>
                <td>{row.label}</td>
                <td className="num">{money(row.pick(month))}</td>
                <td className="num">{money(row.pick(yearToDate))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <div>
        <button className="btn" onClick={() => go("reports", "profit-and-loss")}>
          Go to the Profit and Loss report
        </button>
      </div>
    </div>
  );
}

/** Income per channel, as bars of one colour (a comparison of sizes, not of kinds). */
export function SalesByChannel({ sales }: { sales: Record<string, number> }) {
  // A channel that is turned off (#492) shows only where it has past sales.
  const shown = Object.entries(sales).filter(([channel, cents]) => cents !== 0 || usesChannel(channel));
  const largest = Math.max(1, ...Object.values(sales));
  if (Object.values(sales).every((cents) => cents === 0)) {
    return (
      <p className="bkMuted">
        No sales with a channel in these dates. Sales brought over from Xero have no channel, so they show only in the
        totals.
      </p>
    );
  }
  return (
    <table className="bkTable bkChannelTable">
      <tbody>
        {shown.map(([channel, cents]) => (
          <tr key={channel}>
            <td>{CHANNEL_LABELS[channel] ?? placeOf(channel)?.name ?? channel}</td>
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

/** 6041 in the chart of accounts, the one account on the watchlist that is about eBay alone. */
const EBAY_FEES_CODE = "6041";

export function AccountWatchlist({ accounts }: { accounts: DashboardFigures["watchlist"] }) {
  const shown = accounts.filter(
    (account) => account.code !== EBAY_FEES_CODE || uses("ebay") || account.month_cents || account.ytd_cents,
  );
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
        {shown.map((account) => (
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
