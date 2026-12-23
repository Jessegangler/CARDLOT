// Every card sold in the chosen dates, newest first, from the sales on record (the same list Performance uses). It
// looks and works like the inventory database: search, tabs (one per channel), sorting, and rows that open the card.
// The figures at the top count only the sales shown.

import { useState } from "react";
import { saveFile } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import { DateRangePicker } from "../performance/DateRangePicker";
import { BEGINNING, daysIn, presets, todayLocal, type DateRange } from "../performance/dateRange";
import { MissingNote, type OpenBooks } from "../performance/MissingNote";
import { incomplete, missingSales } from "../performance/missingData";
import "../performance/performance.css";
import { loadDataCheck, loadSales, type Sale } from "../performance/performanceApi";
import { metricOf, show, type Metric } from "../performance/salesLogic";
import { useCardSaved } from "./cards/cardLink";
import { CardSearchBox } from "./cards/CardSearchBox";
import "./inventory.css";
import "./inventoryDatabase.css";
import "./salesTab.css";
import { SalesTable } from "./SalesTable";
import { NEWEST_FIRST, channelTabs, salesCsv, searchSales, sortSales } from "./salesTableLogic";

const FIRST_RANGE = "Year to date";
const PAGE = 100;

const FIGURES: { metric: Metric; label: string }[] = [
  { metric: "cards", label: "Cards sold" },
  { metric: "sales", label: "Sales" },
  { metric: "profit", label: "Profit" },
  { metric: "average", label: "Profit per card" },
  { metric: "days", label: "Average time to sell" },
];

export function SalesTab({ openBooks }: { openBooks: OpenBooks }) {
  const today = todayLocal();
  const [range, setRange] = useState<DateRange>(
    () => presets(today).find((preset) => preset.label === FIRST_RANGE) as DateRange,
  );
  const [search, setSearch] = useState("");
  /** null is every channel. */
  const [channel, setChannel] = useState<string | null>(null);
  const [sort, setSort] = useState(NEWEST_FIRST);
  const [limit, setLimit] = useState(PAGE);
  const loaded = useLoad(() => loadSales(range.from, range.to), `${range.from} ${range.to}`);
  useCardSaved(loaded.reload);
  const check = useLoad(loadDataCheck);
  const missing = check.data && loaded.data ? missingSales(loaded.data, check.data) : null;
  const notes = missing ? [missing] : check.data ? incomplete(loaded.data ?? [], check.data) : [];

  const found = searchSales(loaded.data ?? [], search);
  const tabs = channelTabs(found);
  // A channel without sales in the new dates or search has no tab, so show them all rather than an empty list.
  const openTab = tabs.some((tab) => tab.channel === channel) ? channel : null;
  const sales = sortSales(openTab === null ? found : found.filter((sale) => sale.channel === openTab), sort);

  const changeSearch = (text: string) => {
    setSearch(text);
    setLimit(PAGE);
  };
  const changeChannel = (picked: string | null) => {
    setChannel(picked);
    setLimit(PAGE);
  };
  const changeRange = (picked: DateRange) => {
    setRange(picked);
    setLimit(PAGE);
  };
  const exportCsv = () =>
    saveFile(new Blob([salesCsv(sales)], { type: "text/csv" }), `cardlot-sales-${range.from}-to-${range.to}.csv`);

  return (
    <>
      <div className="inv-db">
        <div className="inv-deck">
          <div className="inv-deck-top">
            <h1 className="inv-deck-title" aria-label="Sales (cards sold)">
              Sales
              <svg viewBox="0 0 220 16" aria-hidden="true">
                <path d="M4 5C60 14 150 14 216 2 170 18 70 19 4 5z" />
              </svg>
            </h1>
            <DateRangePicker range={range} today={today} change={changeRange} />
          </div>
          <SalesFigures sales={sales} range={range} loading={loaded.data === null} />
        </div>
        <div className="inv-search">
          <div className="inv-search-row">
            <CardSearchBox typed={search} statuses={["sold"]} onType={changeSearch} onSearch={changeSearch} />
            <button
              className="inv-quiet"
              disabled={sales.length === 0}
              title="The sales shown, for Excel or Google Sheets"
              onClick={exportCsv}
            >
              Export CSV
            </button>
          </div>
          <div className="inv-tabs">
            <ChannelButton label="All" count={found.length} on={openTab === null} pick={() => changeChannel(null)} />
            {tabs.map((tab) => (
              <ChannelButton
                key={tab.channel}
                label={tab.label}
                count={tab.count}
                on={tab.channel === openTab}
                pick={() => changeChannel(tab.channel)}
              />
            ))}
          </div>
        </div>
        <div className="card card-table">
          <div className="card-table-count">
            {loaded.loading ? "Loading…" : `Showing ${Math.min(limit, sales.length)} of ${sales.length} sales`}
          </div>
          {loaded.error ? (
            <div role="alert" className="purchase-error card-table-count">
              {loaded.error}
            </div>
          ) : null}
          {sales.length ? <SalesTable sales={sales.slice(0, limit)} sort={sort} changeSort={setSort} /> : null}
          {!loaded.loading && !loaded.error && sales.length === 0 ? (
            <div className="inv-none">
              <span className="sbAv sbAvL" />
              <div>
                <b>{search ? "No sales match in these dates." : "No sales in these dates."}</b>
                {search ? (
                  <button className="btn2" onClick={() => changeSearch("")}>
                    Clear the search
                  </button>
                ) : null}{" "}
                {range.from === BEGINNING ? null : (
                  <button
                    className="btn2"
                    onClick={() => changeRange({ from: BEGINNING, to: today, label: "All time" })}
                  >
                    Look in all dates
                  </button>
                )}
              </div>
            </div>
          ) : null}
          {sales.length > limit ? (
            <button className="btn2 card-table-more" onClick={() => setLimit(limit + PAGE)}>
              Load more
            </button>
          ) : null}
        </div>
      </div>
      {notes.map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
    </>
  );
}

function SalesFigures({ sales, range, loading }: { sales: Sale[]; range: DateRange; loading: boolean }) {
  return (
    <dl className="sales-figures">
      {FIGURES.map(({ metric, label }) => (
        <div key={metric}>
          <dt>{label}</dt>
          <dd>{loading ? "…" : show(metric, metricOf(sales, metric, daysIn(range)))}</dd>
        </div>
      ))}
    </dl>
  );
}

interface ChannelButtonProps {
  label: string;
  count: number;
  on: boolean;
  pick: () => void;
}

function ChannelButton({ label, count, on, pick }: ChannelButtonProps) {
  return (
    <button className={on ? "inv-tab on" : "inv-tab"} aria-pressed={on} onClick={pick}>
      {label} <span className="sales-tab-count">{count}</span>
    </button>
  );
}
