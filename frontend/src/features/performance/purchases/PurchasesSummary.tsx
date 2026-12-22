// Purchases summary on Performance (work plan item 7, decided: this replaces Xero's Purchases menu). Money spent on
// cards and collections by month, quarter or year, split by vendor or by channel, from
// GET /api/performance/purchases (posted purchases only). The totals live in purchasesLogic.ts.

import { useState, type ReactNode } from "react";
import { getJson } from "../../../lib/apiClient";
import { useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import "./purchases.css";
import {
  overall,
  perCard,
  rangeFor,
  summarize,
  type GroupBy,
  type PeriodLength,
  type PurchaseRow,
  type Totals,
} from "./purchasesLogic";

const RANGES = [
  ["this-year", "This year"],
  ["12-months", "Last 12 months"],
  ["last-year", "Last year"],
] as const;

function todayLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function Choice<T extends string>(props: {
  value: T;
  options: readonly (readonly [T, string])[];
  set: (value: T) => void;
}) {
  return (
    <div className="purchases-choice" role="group">
      {props.options.map(([value, label]) => (
        <button
          key={value}
          className={value === props.value ? "chip purchases-on" : "chip"}
          aria-pressed={value === props.value}
          onClick={() => props.set(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Money({ totals }: { totals: Totals }) {
  return (
    <>
      <td className="amount">{totals.purchases}</td>
      <td className="amount">{totals.cards}</td>
      <td className="amount">{formatCents(totals.cardsCents)}</td>
      <td className="amount">{formatCents(totals.shippingCents)}</td>
      <td className="amount">{formatCents(totals.taxCents)}</td>
      <td className="amount">
        <b>{formatCents(totals.totalCents)}</b>
      </td>
    </>
  );
}

/** `emptyNote` is shown when there are no purchases, in place of "none in this range". */
export function PurchasesSummary({ emptyNote = null }: { emptyNote?: ReactNode }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("this-year");
  const [period, setPeriod] = useState<PeriodLength>("month");
  const [by, setBy] = useState<GroupBy>("vendor");
  const [open, setOpen] = useState<string | null>(null);

  const { from, to } = rangeFor(range, todayLocal());
  const query = `date_from=${from}&date_to=${to}&period=${period}`;
  const loaded = useLoad(() => getJson<PurchaseRow[]>(`/api/performance/purchases?${query}`), query);
  const rows = loaded.data ?? [];
  const periods = summarize(rows, by);
  const { totals, groups } = overall(rows, by);
  const biggest = Math.max(1, ...periods.map((p) => p.totalCents));
  const cost = perCard(totals);

  return (
    <section className="card purchases">
      <div className="purchases-head">
        <div>
          <b>Purchases</b>
          <div className="lbl">What we spent on cards and collections. Posted purchases only.</div>
        </div>
        <div className="purchases-controls">
          <Choice value={range} options={RANGES} set={setRange} />
          <Choice
            value={period}
            options={[
              ["month", "Month"],
              ["quarter", "Quarter"],
              ["year", "Year"],
            ]}
            set={setPeriod}
          />
          <Choice
            value={by}
            options={[
              ["vendor", "By vendor"],
              ["channel", "By channel"],
            ]}
            set={setBy}
          />
        </div>
      </div>

      {loaded.error ? (
        <div role="alert" className="purchase-error">
          {loaded.error}
        </div>
      ) : null}

      <div className="purchases-tiles">
        <div>
          <span className="lbl">Spent</span>
          <b>{formatCents(totals.totalCents)}</b>
        </div>
        <div>
          <span className="lbl">Purchases</span>
          <b>{totals.purchases}</b>
        </div>
        <div>
          <span className="lbl">Cards</span>
          <b>{totals.cards}</b>
        </div>
        <div>
          <span className="lbl">Per card</span>
          <b>{cost === null ? "—" : formatCents(cost)}</b>
        </div>
        <div>
          <span className="lbl">Top {by}</span>
          <b className="purchases-top">{groups[0]?.label ?? "—"}</b>
        </div>
      </div>

      {loaded.loading && rows.length === 0 ? <div className="lbl">Loading…</div> : null}
      {!loaded.loading && rows.length === 0 && !loaded.error
        ? (emptyNote ?? <div className="lbl">No posted purchases in this range.</div>)
        : null}

      {periods.length > 0 ? (
        <div className="wide-table">
          <table className="purchase-lines purchases-table">
            <thead>
              <tr>
                <th>{period === "month" ? "Month" : period === "quarter" ? "Quarter" : "Year"}</th>
                <th className="amount">Buys</th>
                <th className="amount">Cards</th>
                <th className="amount">Cards $</th>
                <th className="amount">Shipping</th>
                <th className="amount">Sales tax</th>
                <th className="amount">Total</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <PeriodRows
                  key={p.period}
                  period={p}
                  share={p.totalCents / biggest}
                  open={open === p.period}
                  toggle={() => setOpen(open === p.period ? null : p.period)}
                />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>
                  <b>Total</b>
                </td>
                <Money totals={totals} />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function PeriodRows(props: {
  period: ReturnType<typeof summarize>[number];
  share: number;
  open: boolean;
  toggle: () => void;
}) {
  const { period } = props;
  return (
    <>
      <tr className="purchases-period" onClick={props.toggle}>
        <td>
          <button className="purchases-expand" aria-expanded={props.open}>
            {props.open ? "▾" : "▸"} {period.label}
          </button>
          <div className="purchases-bar" style={{ width: `${Math.round(props.share * 100)}%` }} />
        </td>
        <Money totals={period} />
      </tr>
      {props.open
        ? period.groups.map((group) => (
            <tr key={group.key} className="purchases-sub">
              <td>{group.label}</td>
              <Money totals={group} />
            </tr>
          ))
        : null}
    </>
  );
}
