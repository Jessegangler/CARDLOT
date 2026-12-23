// Every lot's money back against its cost (Performance › Lots and collections, and Inventory › Lot tracker).

import { useState } from "react";
import { useLoad, type Loaded } from "../bookkeeping/useLoad";
import { EmptyDatabase, MissingNote, type OpenBooks } from "./MissingNote";
import { dayLabel } from "./dateRange";
import {
  costOnTop,
  costSplit,
  listingsCoverIt,
  lotStatus,
  paybackPercent,
  sortLots,
  stillToRecover,
  totalToRecover,
  type LotOrder,
} from "./lotLogic";
import { noSoldDetails } from "./missingData";
import { Figure, Problem } from "./page";
import "./performance.css";
import { loadDataCheck, type Lot } from "./performanceApi";
import { money } from "./salesLogic";

const ORDERS: { key: LotOrder; label: string }[] = [
  { key: "to_recover", label: "Most to recover" },
  { key: "payback", label: "Best payback" },
  { key: "newest", label: "Newest" },
];

interface Props {
  loaded: Loaded<Lot[]>;
  openBooks: OpenBooks;
  /** Set where lots can be picked (the Lot tracker): the picked lots are highlighted, and clicking a row toggles it. */
  picking?: { picked: string[]; toggle: (lot: string) => void };
}

export function LotTable({ loaded, openBooks, picking }: Props) {
  const check = useLoad(loadDataCheck);
  const [order, setOrder] = useState<LotOrder>("to_recover");
  if (!loaded.data) return loaded.error ? <Problem error={loaded.error} /> : <div className="lbl">Loading…</div>;
  const lots = loaded.data;
  if (lots.length === 0) return <EmptyDatabase openBooks={openBooks} />;

  const sum = (value: (lot: Lot) => number) => lots.reduce((total, lot) => total + value(lot), 0);
  const withoutSale = check.data?.sold_without_sale ?? 0;
  const paidBack = lots.filter((lot) => lot.paid_back_on).length;
  return (
    <>
      {withoutSale ? <MissingNote missing={noSoldDetails(withoutSale)} openBooks={openBooks} /> : null}
      <div className="perf-figure-row">
        <Figure
          label="Lots paid back"
          value={`${paidBack} of ${lots.length}`}
          hint="money back covers the whole cost"
        />
        <Figure label="Still to recover" value={money(totalToRecover(lots))} hint="on the lots not paid back" />
        <Figure label="Cost still in stock" value={money(sum((lot) => lot.in_stock_cost_cents))} hint="unsold cards" />
        <Figure
          label="Asking prices"
          value={money(sum((lot) => lot.listed_value_cents))}
          hint="listed cards, before fees"
        />
      </div>
      <section className="card">
        <div className="perf-card-head">
          <div className="lbl">Did each lot pay off?</div>
          <div className="perf-splits">
            {ORDERS.map(({ key, label }) => (
              <button
                key={key}
                className={key === order ? "chip perf-split on" : "chip perf-split"}
                aria-pressed={key === order}
                onClick={() => setOrder(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>Lot</th>
                <th>Bought</th>
                <th>Sold / here</th>
                <th>Cost</th>
                <th>Money back</th>
                <th>Payback</th>
                <th>To recover</th>
                <th>Asking prices</th>
              </tr>
            </thead>
            <tbody>
              {sortLots(lots, order).map((lot) => (
                <LotRow
                  key={lot.lot}
                  lot={lot}
                  picked={picking?.picked.includes(lot.lot)}
                  toggle={picking ? () => picking.toggle(lot.lot) : undefined}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="perf-note">
          Money back is after fees. Under Asking prices, ✓ means the cards listed now would cover what is left to
          recover if they all sold at that price, before fees.
          {lots.some((lot) => lot.low_value_cost_cents)
            ? " Low-value cards sold by count don't say which lot they came from, so a lot with many of them can look slower to pay back than it is."
            : null}
        </div>
      </section>
    </>
  );
}

function LotRow({ lot, picked, toggle }: { lot: Lot; picked?: boolean; toggle?: () => void }) {
  const payback = paybackPercent(lot);
  const covers = listingsCoverIt(lot);
  return (
    <tr className={toggle ? (picked ? "tr perf-lot-picked" : "tr") : undefined} onClick={toggle}>
      <td>
        {/* A button for the keyboard and screen readers; its click reaches the row, which does the toggling. */}
        {toggle ? (
          <button className="perf-lot-name" aria-pressed={picked}>
            {lot.lot}
          </button>
        ) : (
          <b>{lot.lot}</b>
        )}
        <div className="perf-note">{lotStatus(lot)}</div>
        {lot.part_of ? <div className="perf-note">Part of {lot.part_of}</div> : null}
      </td>
      <td>{lot.bought_on ? dayLabel(lot.bought_on, true) : "—"}</td>
      <td>
        {lot.cards_sold} / {lot.cards_in_stock}
        {lot.cards_lost ? <div className="perf-note">{lot.cards_lost} lost or given away</div> : null}
      </td>
      <td>
        {money(lot.cost_cents)}
        {lot.low_value_cost_cents ? (
          <div className="perf-note" title={costSplit(lot, money)}>
            {money(lot.low_value_cost_cents)} low-value
          </div>
        ) : null}
        {lot.grading_cents ? (
          <div className="perf-note" title={costOnTop(lot, money)}>
            {money(lot.grading_cents)} grading
          </div>
        ) : null}
      </td>
      <td>{money(lot.received_cents)}</td>
      <td>
        <div className="perf-payback">
          <span className="perf-track">
            <span className={lot.paid_back_on ? "done" : ""} style={{ width: `${Math.min(100, payback ?? 0)}%` }} />
          </span>
          {payback === null ? "—" : `${payback}%`}
        </div>
      </td>
      <td>{stillToRecover(lot) ? money(stillToRecover(lot)) : "—"}</td>
      <td>
        {money(lot.listed_value_cents)} {covers ? "✓" : ""}
      </td>
    </tr>
  );
}
