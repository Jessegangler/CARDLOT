// Performance › Overview: the headline boxes, the chart, the split, and what needs attention today.

import { useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary } from "../inventory/dashboard/summaryApi";
import { ExpensesCard } from "./ExpensesCard";
import { MissingNote, type OpenBooks } from "./MissingNote";
import { SalesChart } from "./SalesChart";
import { SplitDonut } from "./SplitDonut";
import { BEGINNING, buckets, daysIn } from "./dateRange";
import { NO_INVENTORY, incomplete, missingFigure, type Missing } from "./missingData";
import { Problem, type PageProps } from "./page";
import { loadExpenses } from "./performanceApi";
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

export function OverviewPage(props: PageProps) {
  const { range, check, openBooks, openInventory } = props;
  const expenses = useLoad(() => loadExpenses(range.from, range.to), `${range.from} ${range.to}`);
  const inventory = useLoad(loadInventorySummary);
  return (
    <>
      <SalesFigures {...props} />
      <Problem error={expenses.error} />
      <Problem error={inventory.error} />
      <div className="perf-columns">
        {inventory.data ? <NeedsAttention items={attentionItems(inventory.data)} open={openInventory} /> : null}
        {expenses.data ? (
          <ExpensesCard rows={expenses.data} dates={range.label} check={check} openBooks={openBooks} />
        ) : null}
      </div>
    </>
  );
}

function SalesFigures(props: PageProps) {
  // With nothing in the inventory database, every box would say so: say it once instead (#199).
  if (props.check.cards === 0 && props.sales.length === 0) return <EmptyDatabase openBooks={props.openBooks} />;
  return <Figures {...props} />;
}

function EmptyDatabase({ openBooks }: { openBooks: OpenBooks }) {
  const { short, how, screen } = NO_INVENTORY;
  return (
    <section className="card perf-empty-database">
      <b>{short}</b>
      <p>{how}</p>
      {screen ? (
        <button className="btn2" onClick={() => openBooks(screen.tab)}>
          {screen.label}
        </button>
      ) : null}
    </section>
  );
}

function Figures({ sales, check, range, before, openBooks }: PageProps) {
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
    <div className="perf-figures">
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
  open: (tab: string) => void;
}

function NeedsAttention({ items, open }: NeedsAttentionProps) {
  return (
    <section className="card perf-attention">
      <div className="perf-card-head">
        <div className="lbl">Needs attention</div>
        <span className="chip">{items.length} open</span>
      </div>
      {items.length === 0 ? <div className="perf-empty">Nothing right now.</div> : null}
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
