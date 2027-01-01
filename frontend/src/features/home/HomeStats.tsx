// The two boxes at the top of Home: the cards listed now, and the sales in the chosen dates split by channel, with
// this month's goal. The figures are the same ones Performance and the Inventory dashboard show.
// Either box opens (#137): it grows across the row and the other becomes a strip. HomeStatsRow.tsx decides which;
// HomeStatsOpen.tsx is what an open box shows.
//
// The chosen dates change both boxes, and whatever is added to them (#268). The big number of Current listings stays
// what is listed now, and says so.

import type { MouseEvent, ReactNode } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { useCardSaved } from "../inventory/cards/cardLink";
import { loadInventorySummary, loadListedBetween } from "../inventory/dashboard/summaryApi";
import { dayLabel, type DateRange } from "../performance/dateRange";
import { missingSales, type Missing } from "../performance/missingData";
import { MissingNote, type OpenBooks } from "../performance/MissingNote";
import { loadDataCheck, loadGoals, loadSales, type Sale } from "../performance/performanceApi";
import { money, salesBetween, slices, total } from "../performance/salesLogic";
import "./home.css";
import { ListingsOpen, SalesOpen } from "./HomeStatsOpen";
import { noSalesWords, salesBars } from "./homeStatsLogic";

/** How a box is shown: as usual, opened across the row, or as a narrow strip beside the open one. */
export type BoxMode = "normal" | "open" | "strip";

export interface Expandable {
  mode: BoxMode;
  /** Open this box, with a bar of the sales chart chosen (its first day) or none. */
  expand: (bar?: string | null) => void;
  close: () => void;
}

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

function BoxHead({ title, tag, box }: { title: string; tag: string; box: Expandable }) {
  const open = box.mode === "open";
  return (
    <div className="home-box-head" data-box-head>
      <span>{title}</span>
      {box.mode !== "strip" ? <span className="home-box-tag">{tag}</span> : null}
      <button
        className="home-box-grow"
        aria-label={open ? `Close ${title}` : `Open ${title}`}
        aria-expanded={open}
        title={open ? "Close (Esc)" : "Open to see what's inside"}
        onClick={() => (open ? box.close() : box.expand(null))}
      >
        {open ? "✕" : "⤢"}
      </button>
    </div>
  );
}

/** Double-click: a closed box or a strip opens; an open box closes only from its heading, so a double-click in its
 * list doesn't. */
function onBoxDoubleClick(box: Expandable) {
  return (event: MouseEvent) => {
    if (box.mode !== "open") box.expand(null);
    else if ((event.target as Element).closest("[data-box-head]")) box.close();
  };
}

function Strip({ title, number, box }: { title: string; number: string; box: Expandable }) {
  return (
    <section
      className="card home-stat home-box home-box-strip"
      aria-label={title}
      onDoubleClick={onBoxDoubleClick(box)}
    >
      <BoxHead title={title} tag="" box={box} />
      <div className="home-strip-number">{number}</div>
    </section>
  );
}

/** `impressions` is the eBay, Whatnot and YouTube block (OutsideImpressions).
 *
 * One total, not split by channel: a listed card doesn't say which channel it is listed on. */
interface ListingsBoxProps {
  range: DateRange;
  impressions: ReactNode;
  box: Expandable;
  today: string;
}

export function ListingsBox({ range, impressions, box, today }: ListingsBoxProps) {
  const inventory = useLoad(loadInventorySummary);
  const listed = inventory.data?.cards_listed ?? 0;
  if (box.mode === "strip") {
    const number = inventory.data ? `${listed.toLocaleString("en-US")} listed` : "…";
    return <Strip title="Current listings" number={number} box={box} />;
  }
  if (box.mode === "open") {
    return (
      <section
        className="card home-stat home-box home-box-open"
        aria-label="Current listings"
        onDoubleClick={onBoxDoubleClick(box)}
      >
        <BoxHead title="Current listings" tag="Right now" box={box} />
        <ListingsOpen today={today} inDates={<ListedInDates range={range} />} />
      </section>
    );
  }
  return (
    <section className="card home-stat home-box" aria-label="Current listings" onDoubleClick={onBoxDoubleClick(box)}>
      <BoxHead title="Current listings" tag="Right now" box={box} />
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
      <ListedInDates range={range} />
      <div className="lbl home-stat-sub" hidden={!impressions}>
        Impressions
      </div>
      {impressions}
    </section>
  );
}

/** What the chosen dates say about listings. A card whose listing ended has no listed date any more, so it is in
 * neither number. */
function ListedInDates({ range }: { range: DateRange }) {
  const loaded = useLoad(
    async () => ({ ...(await loadListedBetween(range.from, range.to)), label: range.label }),
    JSON.stringify(range),
  );
  useCardSaved(loaded.reload);
  const { data, error } = loaded;
  return (
    <>
      <div className="lbl home-stat-sub">{data?.label ?? range.label}</div>
      <p
        className="home-stat-note home-listed-in"
        title="Cards you took down again don't count, and neither do cards without a listed date."
      >
        {data ? (
          <>
            <b>{data.listed.toLocaleString("en-US")}</b> put up for sale, <b>{data.sold.toLocaleString("en-US")}</b> of
            them sold
          </>
        ) : (
          error || "Loading…"
        )}
      </p>
    </>
  );
}

interface SalesBoxProps {
  range: DateRange;
  today: string;
  box: Expandable;
  /** The bar to start the open box on. */
  startBar: string | null;
  openPerformance: () => void;
  /** Opens a Bookkeeping screen, for the button that says how to fill in missing sales (#267). */
  openBooks?: OpenBooks;
}

/** Why there are no sales: an empty inventory, or sold cards with no sold date or price. Null when there simply are
 * none in the chosen dates. A failed check says nothing rather than hiding the sales. */
async function whyNoSales(sales: Sale[]): Promise<Missing | null> {
  if (sales.length) return null;
  try {
    return missingSales(sales, await loadDataCheck());
  } catch {
    return null;
  }
}

export function SalesBox({ range, today, box, startBar, openPerformance, openBooks = () => undefined }: SalesBoxProps) {
  const loaded = useLoad(async () => {
    const sales = await loadSales(range.from, range.to);
    return { range, sales, missing: await whyNoSales(sales) };
  }, JSON.stringify(range));
  useCardSaved(loaded.reload);
  if (box.mode === "strip") {
    const sold = loaded.data ? money(total(loaded.data.sales, "sales")) : "…";
    return <Strip title="Total sales" number={`${sold} sold`} box={box} />;
  }
  const open = box.mode === "open";
  return (
    <section
      className={open ? "card home-stat home-box home-box-open" : "card home-stat home-box"}
      aria-label="Total sales"
      onDoubleClick={onBoxDoubleClick(box)}
    >
      <BoxHead title="Total sales" tag={range.label} box={box} />
      {loaded.error ? <p className="home-stat-note">{loaded.error}</p> : null}
      {!loaded.data && loaded.loading ? <p className="home-stat-note">Loading…</p> : null}
      {loaded.data && !loaded.error && open ? (
        <SalesOpen {...loaded.data} startBar={startBar} openPerformance={openPerformance} openBooks={openBooks} />
      ) : null}
      {loaded.data && !loaded.error && !open ? (
        <SalesFigures {...loaded.data} expand={box.expand} openBooks={openBooks} />
      ) : null}
      {!open ? <MonthGoal today={today} /> : null}
    </section>
  );
}

interface SalesFiguresProps {
  range: DateRange;
  sales: Sale[];
  missing: Missing | null;
  expand: Expandable["expand"];
  openBooks: OpenBooks;
}

function SalesFigures({ range, sales, missing, expand, openBooks }: SalesFiguresProps) {
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (sales.length === 0) return <p className="home-stat-note">{noSalesWords(range)}</p>;
  const parts = slices(sales, "channel", "sales").map(({ label, value }, index) => ({
    label,
    value,
    color: CHANNEL_COLORS[label] ?? OTHER_COLORS[index % OTHER_COLORS.length],
  }));
  const { unit, bars } = salesBars(range, sales);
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
              onDoubleClick={(event) => {
                event.stopPropagation();
                expand(bar.from);
              }}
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
