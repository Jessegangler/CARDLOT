// The two boxes at the top of Home: the cards listed now, and the sales in the chosen dates split by channel, with
// this month's goal. The figures are the same ones Performance and the Inventory dashboard show.

import type { ReactNode } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary } from "../inventory/dashboard/summaryApi";
import { BEGINNING, buckets, dayLabel, type DateRange } from "../performance/dateRange";
import { loadGoals, loadSales } from "../performance/performanceApi";
import { money, salesBetween, slices, total } from "../performance/salesLogic";
import "./home.css";

interface Part {
  label: string;
  value: number;
  color: string;
}

const LISTED_COLOR = "#1f4fd1";
const CHANNEL_COLORS: Record<string, string> = { eBay: "#1f4fd1", Whatnot: "#f2b705", Direct: "#1f9d55" };
const OTHER_COLORS = ["#d7263d", "#0e7c86", "#7c3aed", "#6b7a99"];
const BAR_TITLES = { day: "Day by day", week: "Week by week", month: "Month by month" };

/** A ring split into the parts, with the total in the middle. */
function Ring({ parts, middle, under }: { parts: Part[]; middle: string; under: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
  const radius = 42;
  const around = 2 * Math.PI * radius;
  const lengths = parts.map((part) => (part.value / total) * around);
  // Where each arc starts: the lengths of the arcs before it.
  const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, 0));
  return (
    <svg className="home-ring" viewBox="0 0 120 120" role="img" aria-label={`${middle} ${under}`}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--track)" strokeWidth="16" />
      {parts.map((part, index) => (
        <circle
          key={part.label}
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke={part.color}
          strokeWidth="16"
          strokeDasharray={`${Math.max(0, lengths[index] - 2)} ${around}`}
          strokeDashoffset={-starts[index]}
          transform="rotate(-90 60 60)"
        />
      ))}
      <text x="60" y="62" textAnchor="middle" className="home-ring-number" fontSize={middle.length > 4 ? 21 : 28}>
        {middle}
      </text>
      <text x="60" y="80" textAnchor="middle" className="home-ring-under">
        {under}
      </text>
    </svg>
  );
}

/** Labelled bars, the longest full width. */
function Bars({ parts, show }: { parts: Part[]; show: (value: number) => string }) {
  const most = Math.max(1, ...parts.map((part) => part.value));
  return (
    <div className="home-bars">
      {parts.map((part) => (
        <div key={part.label} className="home-bar">
          <span className="home-bar-label">
            <i style={{ background: part.color }} />
            {part.label}
          </span>
          <span className="home-bar-track">
            <span style={{ width: `${Math.max(2, (100 * part.value) / most)}%`, background: part.color }} />
          </span>
          <b>{show(part.value)}</b>
        </div>
      ))}
    </div>
  );
}

function BoxHead({ title, tag }: { title: string; tag: string }) {
  return (
    <div className="home-box-head">
      <span>{title}</span>
      <span className="home-box-tag">{tag}</span>
    </div>
  );
}

/** `impressions` is the eBay, Whatnot and YouTube block (OutsideImpressions).
 *
 * One total, not split by channel: a listed card doesn't say which channel it is listed on. */
export function ListingsBox({ impressions }: { impressions: ReactNode }) {
  const inventory = useLoad(loadInventorySummary);
  const listed = inventory.data?.cards_listed ?? 0;
  return (
    <section className="card home-stat home-box" aria-label="Current listings">
      <BoxHead title="Current listings" tag="Right now" />
      {inventory.data ? (
        <div className="home-stat-top">
          <Ring
            parts={listed ? [{ label: "Listed", value: listed, color: LISTED_COLOR }] : []}
            middle={listed.toLocaleString("en-US")}
            under="listed"
          />
          <p className="home-stat-note">
            {listed ? `${listed === 1 ? "Card" : "Cards"} with the status Listed.` : "No cards are listed right now."}
          </p>
        </div>
      ) : (
        <p className="home-stat-note">{inventory.error || "Loading…"}</p>
      )}
      <div className="lbl home-stat-sub">Impressions</div>
      {impressions}
    </section>
  );
}

export function SalesBox({ range, today }: { range: DateRange; today: string }) {
  const loaded = useLoad(async () => ({ range, sales: await loadSales(range.from, range.to) }), JSON.stringify(range));
  return (
    <section className="card home-stat home-box" aria-label="Total sales">
      <BoxHead title="Total sales" tag={range.label} />
      {loaded.error ? <p className="home-stat-note">{loaded.error}</p> : null}
      {!loaded.data && loaded.loading ? <p className="home-stat-note">Loading…</p> : null}
      {loaded.data && !loaded.error ? <SalesFigures {...loaded.data} /> : null}
      <MonthGoal today={today} />
    </section>
  );
}

function SalesFigures({ range, sales }: { range: DateRange; sales: Awaited<ReturnType<typeof loadSales>> }) {
  if (sales.length === 0) return <p className="home-stat-note">No sales in these dates.</p>;
  const parts = slices(sales, "channel", "sales").map(({ label, value }, index) => ({
    label,
    value,
    color: CHANNEL_COLORS[label] ?? OTHER_COLORS[index % OTHER_COLORS.length],
  }));
  // "All time" starts at the first sale, not at the beginning of the calendar.
  const firstSale = sales.reduce((first, sale) => (sale.sold_date < first ? sale.sold_date : first), range.to);
  const { unit, bars } = buckets({ from: range.from === BEGINNING ? firstSale : range.from, to: range.to });
  const totals = bars.map((bar) => total(salesBetween(sales, bar), "sales"));
  const most = Math.max(1, ...totals);
  return (
    <>
      <div className="home-stat-top">
        <Ring parts={parts} middle={money(total(sales, "sales"))} under="sold" />
        <Bars parts={parts} show={money} />
      </div>
      <div className="lbl home-stat-sub">{BAR_TITLES[unit]}</div>
      <div className="home-weeks">
        {bars.map((bar, index) => {
          const words = `${bar.from === bar.to || unit === "month" ? bar.label : `${bar.label} – ${dayLabel(bar.to)}`}: ${money(totals[index])}`;
          return (
            <span
              key={bar.from}
              role="img"
              aria-label={words}
              title={words}
              className={index === bars.length - 1 ? "home-week now" : "home-week"}
              style={{ height: `${Math.max(4, (100 * totals[index]) / most)}%` }}
            />
          );
        })}
      </div>
    </>
  );
}

/** Always this month, whatever dates are chosen. */
function MonthGoal({ today }: { today: string }) {
  const month = new Date(`${today}T00:00:00`).toLocaleDateString("en-US", { month: "long" });
  const goal = useLoad(async () => {
    const [goals, sales] = await Promise.all([loadGoals(), loadSales(`${today.slice(0, 7)}-01`, today)]);
    return { target: goals.sales, sold: total(sales, "sales") };
  }, today);
  const { target, sold } = goal.data ?? { target: null, sold: 0 };
  return (
    <>
      <div className="lbl home-stat-sub">{month} goal</div>
      {target ? (
        <>
          <div className="home-goal">
            <span style={{ width: `${Math.min(100, (100 * sold) / target)}%` }} />
          </div>
          <div className="home-goal-text">
            {money(sold)} of {money(target)}
            {sold >= target ? " · goal hit" : ""}
          </div>
        </>
      ) : (
        <div className="home-goal-text">
          {goal.error || (goal.loading ? "Loading…" : "No goal yet. Set one in Performance, under Goals.")}
        </div>
      )}
    </>
  );
}
