// Performance: sales, profit, fees and what needs attention, from the sales, expenses and cards on record
// (performanceApi.ts). The dates at the top apply to everything except Needs attention, which is about today. The
// figures are worked out in salesLogic.ts.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary } from "../inventory/dashboard/summaryApi";
import { DateRangePicker } from "./DateRangePicker";
import { ExpensesCard } from "./ExpensesCard";
import { OutsideAnalytics } from "./OutsideAnalytics";
import { SalesChart } from "./SalesChart";
import { SplitDonut } from "./SplitDonut";
import { BEGINNING, buckets, daysIn, presets, rangeBefore, todayLocal, type DateRange } from "./dateRange";
import "./performance.css";
import { MissingNote, type OpenBooks } from "./MissingNote";
import { NO_CARDS_TO_CHECK, NO_PURCHASES, incomplete, missingFigure, type Missing } from "./missingData";
import { loadDataCheck, loadExpenses, loadSales, type DataCheck, type Sale } from "./performanceApi";
import { PurchasesSummary } from "./purchases/PurchasesSummary";
import {
  CHART_TITLES,
  TILE_PAIRS,
  applyFilters,
  attentionItems,
  change,
  insight,
  metricOf,
  salesBetween,
  show,
  type AttentionItem,
  type Change,
  type ChartMetric,
  type Filters,
  type Tile,
} from "./salesLogic";

const LATER = [
  "Sales and profit",
  "Fees and expenses",
  "Channels",
  "Lots and collections",
  "Marketing: eBay, Whatnot, YouTube",
  "Goals and quotas",
];
const FIRST_RANGE = "Last 90 days";

export function PerformanceView({ v }: ViewProps) {
  const today = todayLocal();
  const [range, setRange] = useState<DateRange>(
    () => presets(today).find((preset) => preset.label === FIRST_RANGE) as DateRange,
  );
  const before = rangeBefore(range);
  const from = before?.from ?? range.from;
  const sales = useLoad(() => loadSales(from, range.to), `${from} ${range.to}`);
  const expenses = useLoad(() => loadExpenses(range.from, range.to), `${range.from} ${range.to}`);
  const inventory = useLoad(loadInventorySummary);
  const data = useLoad(loadDataCheck);
  const errors = [...new Set([sales.error, expenses.error, inventory.error, data.error].filter(Boolean))];
  return (
    <div className="perf">
      <aside className="perf-side">
        <div className="lbl">Performance</div>
        <button className="sp spOn">Overview</button>
        {LATER.map((page) => (
          <button key={page} className="sp">
            {page} (later)
          </button>
        ))}
      </aside>
      <main className="perf-main">
        <div className="perf-head">
          <div>
            <div className="perf-kicker">CARDLOT SCOREBOARD</div>
            <h1 className="h2">Performance</h1>
          </div>
          <DateRangePicker range={range} today={today} change={setRange} />
        </div>
        {errors.map((error) => (
          <div key={error} role="alert" className="purchase-error">
            {error}
          </div>
        ))}
        {sales.data && data.data ? (
          <SalesFigures
            sales={sales.data}
            check={data.data}
            range={range}
            before={before}
            loading={sales.loading}
            openBooks={v.openBooks}
          />
        ) : null}
        {!sales.data && sales.loading ? <div className="lbl">Loading…</div> : null}
        <div className="perf-columns">
          {inventory.data && data.data ? (
            <NeedsAttention
              items={attentionItems(inventory.data)}
              check={data.data}
              open={v.openInventory}
              openBooks={v.openBooks}
            />
          ) : null}
          {expenses.data && data.data ? (
            <ExpensesCard rows={expenses.data} dates={range.label} check={data.data} openBooks={v.openBooks} />
          ) : null}
        </div>
        <PurchasesSummary
          emptyNote={
            data.data?.booked_purchases === 0 ? <MissingNote missing={NO_PURCHASES} openBooks={v.openBooks} /> : null
          }
        />
        <OutsideAnalytics openBooks={v.openBooks} />
      </main>
    </div>
  );
}

interface SalesFiguresProps {
  sales: Sale[];
  check: DataCheck;
  range: DateRange;
  before: DateRange | null;
  loading: boolean;
  openBooks: OpenBooks;
}

function SalesFigures({ sales, check, range, before, loading, openBooks }: SalesFiguresProps) {
  const [metric, setMetric] = useState<ChartMetric>("sales");
  const [filters, setFilters] = useState<Filters>({});
  const filtered = applyFilters(sales, filters);
  const current = salesBetween(filtered, range);
  const earlier = before ? salesBetween(filtered, before) : [];
  // "All time" starts at the first sale, not at the beginning of the calendar.
  const firstDay = range.from === BEGINNING ? (current[0]?.sold_date ?? range.to) : range.from;
  const covered = { from: firstDay, to: range.to };
  const { unit, bars } = buckets(covered);
  const title = CHART_TITLES[metric];
  const headline = insight(current);
  const filterText = Object.values(filters).join(" · ");
  return (
    <div className={loading ? "perf-figures loading" : "perf-figures"}>
      {filterText ? (
        <div className="perf-filter">
          Showing only {filterText} · <button onClick={() => setFilters({})}>Show everything</button>
        </div>
      ) : null}
      {incomplete(current, check).map((missing) => (
        <MissingNote key={missing.short} missing={missing} openBooks={openBooks} />
      ))}
      <div className="perf-tiles">
        {TILE_PAIRS.map((pair) => (
          <div key={pair[0].key} className="perf-pair">
            {pair.map((tile) => {
              const value = metricOf(current, tile.key, daysIn(covered));
              return (
                <TileButton
                  key={tile.key}
                  tile={tile}
                  value={value}
                  moved={
                    before && earlier.length
                      ? change(tile.key, value, metricOf(earlier, tile.key, daysIn(before)))
                      : null
                  }
                  missing={missingFigure(tile.key, current, check)}
                  openBooks={openBooks}
                  on={tile.chart === metric}
                  chart={setMetric}
                />
              );
            })}
          </div>
        ))}
      </div>
      {before && current.length ? (
        <div className="perf-note">
          {earlier.length ? `Arrows compare with ${before.label}.` : `No sales in ${before.label} to compare with.`}
        </div>
      ) : null}
      {headline ? (
        <div className="perf-insight">
          <b>Insight</b>
          <span>{headline}</span>
        </div>
      ) : null}
      <div className="perf-columns">
        <SalesChart
          key={`${firstDay} ${range.to}`}
          title={title}
          metric={metric}
          sales={current}
          unit={unit}
          bars={bars}
          missing={missingFigure(metric, current, check)}
          openBooks={openBooks}
        />
        <SplitDonut
          title={title}
          metric={metric}
          sales={current}
          missing={missingFigure(metric, current, check)}
          openBooks={openBooks}
          filterBy={(split, group) => setFilters({ ...filters, [split]: group })}
        />
      </div>
    </div>
  );
}

interface TileButtonProps {
  tile: Tile;
  value: number | null;
  moved: Change | null;
  missing: Missing | null;
  openBooks: OpenBooks;
  on: boolean;
  chart: (metric: ChartMetric) => void;
}

function TileButton({ tile, value, moved, missing, openBooks, on, chart }: TileButtonProps) {
  if (missing) {
    return (
      <div className="perf-tile empty">
        <span className="perf-tile-label">{tile.label}</span>
        <MissingNote missing={missing} openBooks={openBooks} />
      </div>
    );
  }
  const tone = !moved || moved.good === null ? "" : moved.good ? " good" : " bad";
  return (
    <button
      className={on ? "perf-tile on" : "perf-tile"}
      aria-pressed={tile.chart ? on : undefined}
      disabled={!tile.chart}
      onClick={() => (tile.chart ? chart(tile.chart) : undefined)}
    >
      <span className="perf-tile-label">{tile.label}</span>
      <span className="perf-tile-value">{show(tile.key, value)}</span>
      {moved ? <span className={`perf-tile-change${tone}`}>{moved.text}</span> : null}
      <span className="perf-tile-hint">{tile.chart ? `${tile.hint} · click to chart` : tile.hint}</span>
    </button>
  );
}

interface NeedsAttentionProps {
  items: AttentionItem[];
  check: DataCheck;
  open: (tab: string) => void;
  openBooks: OpenBooks;
}

function NeedsAttention({ items, check, open, openBooks }: NeedsAttentionProps) {
  return (
    <section className="card perf-attention">
      <div className="perf-card-head">
        <div className="lbl">Needs attention</div>
        <span className="chip">{items.length} open</span>
      </div>
      {check.cards === 0 ? <MissingNote missing={NO_CARDS_TO_CHECK} openBooks={openBooks} /> : null}
      {check.cards > 0 && items.length === 0 ? <div className="perf-empty">Nothing right now.</div> : null}
      {items.map((item) => (
        <div key={item.title} className="perf-attention-row">
          <div>
            <b>{item.title}</b> {item.detail}
          </div>
          <button className="btn2" onClick={() => open(item.tab)}>
            {item.button}
          </button>
        </div>
      ))}
    </section>
  );
}
