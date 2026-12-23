// How many cards made or lost how much. Clicking a bar narrows the whole page to those cards.

import type { Sale } from "../performanceApi";
import { money, total } from "../salesLogic";
import { byResult } from "./profitLogic";

interface Props {
  sales: Sale[];
  picked: string | undefined;
  pick: (label: string) => void;
}

export function ResultGraph({ sales, picked, pick }: Props) {
  const bands = byResult(sales);
  const most = Math.max(1, ...bands.map((band) => band.sales.length));
  const made = sales.filter((sale) => sale.profit_cents >= 0).length;
  return (
    <section className="card">
      <div className="lbl">How the cards turned out</div>
      <p className="perf-note">
        {made} of {sales.length} {sales.length === 1 ? "card" : "cards"} sold without a loss.
      </p>
      <div className="profit-results">
        {bands.map((band) => (
          <button
            key={band.label}
            className={`profit-result${picked && picked !== band.label ? " dimmed" : ""}`}
            aria-pressed={picked === band.label}
            disabled={band.sales.length === 0}
            onClick={() => pick(band.label)}
          >
            <span>{band.label}</span>
            <span className="profit-result-bar">
              <i className={band.loss ? "loss" : "profit"} style={{ width: `${(100 * band.sales.length) / most}%` }} />
            </span>
            <b>{band.sales.length}</b>
            <span className={band.loss ? "perf-loss" : "perf-note"}>{money(total(band.sales, "profit"))}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
