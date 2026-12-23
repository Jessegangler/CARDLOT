// Sales, minus what the cards cost, minus the fees, is profit. Clicking a box puts that figure in the graph below it.

import type { Sale } from "../performanceApi";
import { change, metricOf, show, type Metric } from "../salesLogic";
import { PART_NAMES, partOf, showPart, type Part } from "./profitLogic";

/** Which of Overview's figures a box is compared as; that decides whether up is good. */
const BOXES: { part: Part; sign: string; comparedAs?: Metric }[] = [
  { part: "sales", sign: "", comparedAs: "sales" },
  { part: "cost", sign: "−" },
  { part: "fees", sign: "−", comparedAs: "fees" },
  { part: "profit", sign: "=", comparedAs: "profit" },
];

interface Props {
  sales: Sale[];
  /** The same picks in the dates before, or null when there is nothing to compare with. */
  earlier: Sale[] | null;
  beforeLabel: string;
  charted: Part;
  chart: (part: Part) => void;
}

export function MoneyPath({ sales, earlier, beforeLabel, charted, chart }: Props) {
  return (
    <div>
      <div className="profit-path">
        {BOXES.map(({ part, sign, comparedAs }) => {
          const moved = comparedAs && earlier ? change(comparedAs, partOf(sales, part), partOf(earlier, part)) : null;
          const tone = moved?.good == null ? "" : moved.good ? " good" : " bad";
          const value = partOf(sales, part);
          return (
            <div key={part} className="profit-step">
              {sign ? <span className="profit-sign">{sign}</span> : null}
              <button
                className={charted === part ? "perf-tile on" : "perf-tile"}
                aria-pressed={charted === part}
                onClick={() => chart(part)}
              >
                <span className="perf-tile-label">
                  {part === "sales" ? null : <i className={`profit-key ${part}`} />}
                  {PART_NAMES[part]}
                </span>
                <span className={value < 0 ? "perf-tile-value perf-loss" : "perf-tile-value"}>
                  {showPart(part, value)}
                </span>
                {moved ? <span className={`perf-tile-change${tone}`}>{moved.text}</span> : null}
              </button>
            </div>
          );
        })}
      </div>
      <p className="perf-note profit-facts">
        <span>
          <b>{sales.length}</b> {sales.length === 1 ? "card" : "cards"} sold
        </span>
        <span>
          <b>{show("average", metricOf(sales, "average", 1))}</b> profit a card
        </span>
        <span>
          <b>{show("margin", metricOf(sales, "margin", 1))}</b> margin
        </span>
        <span>
          <b>{show("days", metricOf(sales, "days", 1))}</b> to sell
        </span>
        {earlier ? <span>Arrows compare with {beforeLabel}</span> : null}
      </p>
    </div>
  );
}
