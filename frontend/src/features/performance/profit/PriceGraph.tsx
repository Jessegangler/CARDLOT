// What became of every $100 the cards sold for, by the price they sold at: card cost, fees, and profit. Clicking a
// price narrows the whole page to it.

import type { Sale } from "../performanceApi";
import { money } from "../salesLogic";
import { PART_NAMES, partOf, splitByPrice, type PriceSplit } from "./profitLogic";

const PARTS = ["cost", "fees", "profit"] as const;
/** A narrower part has no room for its figure; resting on the row still shows it. */
const ROOM_FOR_FIGURE = 9;

interface Props {
  sales: Sale[];
  picked: string | undefined;
  pick: (label: string) => void;
}

export function PriceGraph({ sales, picked, pick }: Props) {
  return (
    <section className="card">
      <div className="lbl">Which prices earn</div>
      <p className="perf-note">Where every $100 of sales went, by the price the card sold at.</p>
      <div className="profit-legend">
        {PARTS.map((part) => (
          <span key={part}>
            <i className={`profit-key ${part}`} />
            {PART_NAMES[part]}
          </span>
        ))}
      </div>
      {splitByPrice(sales).map((split) => (
        <button
          key={split.label}
          className={`profit-price${picked && picked !== split.label ? " dimmed" : ""}`}
          aria-pressed={picked === split.label}
          disabled={split.sales.length === 0}
          onClick={() => pick(split.label)}
        >
          <span>
            <b>{split.label}</b>
            <span className="perf-note">
              {split.sales.length} {split.sales.length === 1 ? "card" : "cards"}
            </span>
          </span>
          <PriceBar split={split} />
          <b className={split.profit < 0 ? "perf-loss" : undefined}>{money(partOf(split.sales, "profit"))}</b>
        </button>
      ))}
    </section>
  );
}

function PriceBar({ split }: { split: PriceSplit }) {
  // Cards sold at a loss cost more than the $100 they brought in, so their bar has no profit part.
  const whole = Math.max(100, split.cost + split.fees);
  return (
    <span className="profit-price-bar">
      {PARTS.map((part) => {
        const width = (100 * Math.max(0, split[part])) / whole;
        return width ? (
          <i key={part} className={part} style={{ width: `${width}%` }}>
            {width >= ROOM_FOR_FIGURE ? `$${Math.round(split[part])}` : ""}
          </i>
        ) : null;
      })}
      {split.sales.length ? (
        <span className="profit-tip">
          <b>Out of every $100</b>
          {PARTS.map((part) => (
            <span key={part}>
              {PART_NAMES[part]} <b>{money(100 * split[part])}</b>
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}
