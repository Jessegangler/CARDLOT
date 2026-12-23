// The chosen figure as bars over time. Clicking a bar lists the sales inside it; hovering or ticking sales lights up
// their share of the bar, and clicking a sale's title opens its card.

import { useState, type ReactNode } from "react";
import { ExplainSales } from "./ExplainSales";
import { cardLink } from "../inventory/cards/cardLink";
import { MissingNote, type OpenBooks } from "./MissingNote";
import type { Bucket } from "./dateRange";
import { dayLabel } from "./dateRange";
import type { Missing } from "./missingData";
import type { Sale } from "./performanceApi";
import {
  costNotKnown,
  lossWords,
  partHeights,
  partsWords,
  salesParts,
  type PartName,
  type SalesParts,
} from "./salesParts";
import {
  amountBehind,
  groupOf,
  metricOf,
  money,
  saleValue,
  salesBetween,
  show,
  total,
  type BarMetric,
} from "./salesLogic";

interface SalesChartProps {
  title: string;
  metric: BarMetric;
  sales: Sale[];
  unit: string;
  bars: Bucket[];
  missing: Missing | null;
  openBooks: OpenBooks;
  /** The bar (its `from` day) to start with open, e.g. one double-clicked on Home. */
  initialOpen?: string | null;
  /** Told whenever a bar opens or closes (null). */
  onOpen?: (from: string | null) => void;
  /** In place of each sale's price and profit, e.g. Home's fuller figures. */
  saleFigures?: (sale: Sale) => ReactNode;
  /** Shows in each bar of sales what the cards cost, the fees and the profit (#326). Only on Performance › Overview. */
  split?: boolean;
  /** An open bar explains its sales (#327) instead of only listing them. */
  explain?: boolean;
}

const PART_NAMES: Record<PartName, string> = {
  cost: "Cards cost",
  fees: "Fees and shipping",
  unknown: "Cost not known",
  profit: "Profit",
};

/** An empty bar still shows a sliver, so it can be seen and clicked. */
const LOWEST_BAR_PERCENT = 1.5;

/** An empty bar has no figure over it. A margin of 0% does: those cards sold without any profit. */
const showsValue = (metric: BarMetric, value: number | null) => (metric === "margin" ? value !== null : Boolean(value));

export function SalesChart(props: SalesChartProps) {
  const { title, metric, sales, unit, bars, missing, openBooks, initialOpen = null, onOpen, saleFigures } = props;
  const isSplit = Boolean(props.split) && metric === "sales";
  const [openFrom, setOpenFrom] = useState<string | null>(initialOpen);
  const [picked, setPicked] = useState<number[]>([]);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);

  const amount = amountBehind(metric);
  /** null for the margin of a bar with no sales: there is nothing to work it out from. */
  const barValue = (inBar: Sale[]) => (metric === "margin" ? metricOf(inBar, metric, 1) : total(inBar, metric));
  const values = bars.map((bar) => barValue(salesBetween(sales, bar)));
  const totals = values.map((value) => value ?? 0);
  const parts = isSplit ? bars.map((bar) => salesParts(salesBetween(sales, bar))) : [];
  const highest = Math.max(1, ...totals.map(Math.abs));
  const open = bars.find((bar) => bar.from === openFrom);
  const barBefore = open ? bars[bars.indexOf(open) - 1] : undefined;
  const openSales = open ? salesBetween(sales, open).sort((a, b) => saleValue(b, amount) - saleValue(a, amount)) : [];
  const openTotal = total(openSales, amount);
  const unknownCost = metric === "margin" ? sales.filter((sale) => sale.cost_known === false).length : 0;
  const lit = openSales.filter((sale) => (hovered === null ? picked.includes(sale.card_id) : sale.card_id === hovered));
  const litPercent = openTotal ? Math.min(100, Math.max(0, (100 * total(lit, amount)) / openTotal)) : 0;

  if (missing) {
    return (
      <section className="card">
        <div className="lbl">
          {title} by {unit}
        </div>
        <MissingNote missing={missing} openBooks={openBooks} />
      </section>
    );
  }
  const toggleBar = (bar: Bucket) => {
    const next = bar.from === openFrom ? null : bar.from;
    setOpenFrom(next);
    onOpen?.(next);
    setPicked([]);
    setHovered(null);
  };
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">
          {title} by {unit}
        </div>
        <div className="perf-note">
          {isSplit && pointed !== null && parts[pointed]
            ? `${bars[pointed].label}: ${partsWords(parts[pointed])}`
            : "Click a bar to see the sales inside it"}
        </div>
      </div>
      {isSplit && sales.length ? <PartsLegend parts={parts} /> : null}
      {unknownCost ? (
        <div className="perf-note">{costNotKnown(unknownCost)}, so the margin looks better than it is.</div>
      ) : null}
      {sales.length === 0 ? <div className="perf-empty">No sales in these dates.</div> : null}
      <div className={bars.length > 8 ? "perf-bars tight" : "perf-bars"}>
        {bars.map((bar, index) => (
          <button
            key={bar.from}
            className={["perf-bar", bar.from === openFrom ? "on" : "", isSplit ? "split" : ""]
              .filter(Boolean)
              .join(" ")}
            aria-label={`${bar.label} ${isSplit ? partsWords(parts[index]) : show(metric, values[index])}`}
            aria-pressed={bar.from === openFrom}
            onClick={() => toggleBar(bar)}
            onMouseEnter={() => setPointed(index)}
            onMouseLeave={() => setPointed(null)}
            onFocus={() => setPointed(index)}
            onBlur={() => setPointed(null)}
          >
            <span className="perf-bar-space">
              <span className="perf-bar-value">
                {showsValue(metric, values[index]) ? show(metric, values[index]) : ""}
              </span>
              {isSplit && lossWords(parts[index]) ? (
                <span className="perf-bar-lost">{lossWords(parts[index])}</span>
              ) : null}
              <span
                className={totals[index] < 0 ? "perf-bar-fill loss" : "perf-bar-fill"}
                style={{ height: `${Math.max(LOWEST_BAR_PERCENT, (88 * Math.abs(totals[index])) / highest)}%` }}
              >
                {isSplit
                  ? partHeights(parts[index]).map(({ name, percent }) => (
                      <i key={name} className={`perf-part perf-part-${name}`} style={{ height: `${percent}%` }} />
                    ))
                  : null}
                {bar.from === openFrom ? <span style={{ height: `${litPercent}%` }} /> : null}
              </span>
            </span>
            <span className="perf-bar-label">{bar.label}</span>
          </button>
        ))}
      </div>
      {open ? (
        <div className="perf-drawer fadeIn">
          <div className="perf-card-head">
            <div className="perf-drawer-title">
              {open.from === open.to || unit === "month" ? open.label : `${dayLabel(open.from)} – ${dayLabel(open.to)}`}
              : {openSales.length} sold
              {metric === "cards"
                ? ""
                : ` · ${show(metric, barValue(openSales))}${metric === "margin" ? " margin" : ""}`}
            </div>
            <div className="perf-note">
              Hover a sale to light up its share of the bar. Tick sales to compare a group.
            </div>
          </div>
          {picked.length ? <Picked sales={openSales.filter((sale) => picked.includes(sale.card_id))} /> : null}
          {props.explain ? (
            <ExplainSales
              key={open.from}
              sales={openSales}
              before={barBefore ? { sales: salesBetween(sales, barBefore), label: `the ${unit} before` } : null}
              usual={sales}
              picked={picked}
              setPicked={setPicked}
              setHovered={setHovered}
              onClose={() => toggleBar(open)}
            />
          ) : (
            <div className="perf-drawer-rows">
              {openSales.map((sale) => (
                <label
                  key={sale.card_id}
                  className={picked.includes(sale.card_id) ? "perf-sale picked" : "perf-sale"}
                  onMouseEnter={() => setHovered(sale.card_id)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <input
                    type="checkbox"
                    aria-label={`Pick ${sale.description}`}
                    checked={picked.includes(sale.card_id)}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked ? [...picked, sale.card_id] : picked.filter((id) => id !== sale.card_id),
                      )
                    }
                  />
                  <span className="perf-sale-card">
                    <b {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}>
                      {sale.description}
                    </b>
                    <span>
                      {dayLabel(sale.sold_date)} · {groupOf(sale, "channel")} · {groupOf(sale, "lot")}
                    </span>
                  </span>
                  {saleFigures ? (
                    saleFigures(sale)
                  ) : (
                    <span className="perf-sale-money">
                      <b>{money(sale.price_cents, true)}</b>
                      {isSplit ? (
                        <span>
                          {sale.cost_known === false ? "cost not known" : `cost ${money(sale.cost_cents, true)}`}
                        </span>
                      ) : null}
                      {isSplit && sale.cost_known === false ? null : (
                        <span>profit {money(sale.profit_cents, true)}</span>
                      )}
                    </span>
                  )}
                </label>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** The colours in words, and once how many cards have no cost. */
function PartsLegend({ parts }: { parts: SalesParts[] }) {
  const unknown = parts.reduce((sum, each) => sum + each.unknownCards, 0);
  const names: PartName[] = unknown ? ["cost", "fees", "unknown", "profit"] : ["cost", "fees", "profit"];
  return (
    <div className="perf-parts-legend">
      {names.map((name) => (
        <span key={name}>
          <i className={`perf-part-${name}`} /> {PART_NAMES[name]}
        </span>
      ))}
      {unknown ? <span>{costNotKnown(unknown)}.</span> : null}
    </div>
  );
}

function Picked({ sales }: { sales: Sale[] }) {
  return (
    <div className="perf-picked">
      {sales.length} picked: {money(total(sales, "sales"), true)} sales, {money(total(sales, "profit"), true)} profit.
    </div>
  );
}
