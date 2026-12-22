// Every card sold in the chosen dates, newest first, from the sales on record (the same list Performance uses).

import { useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { DateRangePicker } from "../performance/DateRangePicker";
import { presets, todayLocal, type DateRange } from "../performance/dateRange";
import { MissingNote, type OpenBooks } from "../performance/MissingNote";
import { incomplete, missingSales } from "../performance/missingData";
import "../performance/performance.css";
import { loadDataCheck, loadSales } from "../performance/performanceApi";
import { groupOf, money, total } from "../performance/salesLogic";
import "./inventory.css";

const FIRST_RANGE = "Year to date";

export function SalesTab({ openBooks }: { openBooks: OpenBooks }) {
  const today = todayLocal();
  const [range, setRange] = useState<DateRange>(
    () => presets(today).find((preset) => preset.label === FIRST_RANGE) as DateRange,
  );
  const loaded = useLoad(() => loadSales(range.from, range.to), `${range.from} ${range.to}`);
  const check = useLoad(loadDataCheck);
  const missing = check.data && loaded.data ? missingSales(loaded.data, check.data) : null;
  const notes = missing ? [missing] : check.data ? incomplete(loaded.data ?? [], check.data) : [];
  const sales = [...(loaded.data ?? [])].reverse();
  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">Sales (cards sold)</h1>
        <DateRangePicker range={range} today={today} change={setRange} />
      </div>
      {loaded.error ? (
        <div role="alert" className="purchase-error">
          {loaded.error}
        </div>
      ) : null}
      {notes.map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      <div className="card card-table">
        <div className="card-table-count">
          {loaded.loading
            ? "Loading…"
            : `${sales.length} sold · ${money(total(sales, "sales"), true)} sales · ` +
              `${money(total(sales, "profit"), true)} profit`}
        </div>
        <table>
          <thead>
            <tr>
              <th>Sold date</th>
              <th>Serial #</th>
              <th>Channel</th>
              <th>Card title</th>
              <th>Sold price</th>
              <th>After fees</th>
              <th>Cost</th>
              <th>Profit</th>
              <th>Days to sell</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((sale, index) => (
              <tr key={`${sale.card_id}-${index}`}>
                <td>{sale.sold_date}</td>
                <td className="card-table-serial">{sale.serial}</td>
                <td>{groupOf(sale, "channel")}</td>
                <td>{sale.description}</td>
                <td>{money(sale.price_cents, true)}</td>
                <td>{money(sale.net_cents, true)}</td>
                <td>{money(sale.cost_cents, true)}</td>
                <td>
                  <b>{money(sale.profit_cents, true)}</b>
                </td>
                <td>{sale.days_to_sell === null ? "—" : `${sale.days_to_sell} d`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
