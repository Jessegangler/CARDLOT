// The chosen figure as bars over the dates, with losses below the line. Resting on a bar reads out all its figures;
// clicking it narrows the whole page to that day, week or month.

import { useState } from "react";
import type { Bucket } from "../dateRange";
import type { Sale } from "../performanceApi";
import { salesBetween } from "../salesLogic";
import { PART_NAMES, barValues, gridAmounts, partOf, showPart, type Part } from "./profitLogic";

const PARTS: Part[] = ["profit", "sales", "cost", "fees", "cards"];
/** With more bars than these, not every bar has room for its amount or its date. */
const MOST_AMOUNTS = 14;
const MOST_DATES = 14;

interface Props {
  sales: Sale[];
  unit: string;
  bars: Bucket[];
  part: Part;
  changePart: (part: Part) => void;
  picked: string | undefined;
  pick: (from: string) => void;
}

export function ProfitOverTime({ sales, unit, bars, part, changePart, picked, pick }: Props) {
  const [addUp, setAddUp] = useState(false);
  const values = barValues(sales, bars, part, addUp);
  const grid = gridAmounts(values);
  const lowest = grid[0];
  const height = grid[grid.length - 1] - lowest;
  const up = (value: number) => (100 * (value - lowest)) / height;
  const everyDate = Math.ceil(bars.length / MOST_DATES);
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">
          {PART_NAMES[part]} by {unit}
        </div>
        <div className="perf-splits profit-choices">
          {PARTS.map((choice) => (
            <button
              key={choice}
              className={choice === part ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={choice === part}
              onClick={() => changePart(choice)}
            >
              {PART_NAMES[choice]}
            </button>
          ))}
          <button
            className={addUp ? "chip perf-split profit-add-up on" : "chip perf-split profit-add-up"}
            aria-pressed={addUp}
            title={`Each bar also counts every ${unit} before it`}
            onClick={() => setAddUp(!addUp)}
          >
            Adding up
          </button>
        </div>
      </div>
      <div className="profit-plot">
        {grid.map((amount) => (
          <span
            key={amount}
            className={amount === 0 ? "profit-line zero" : "profit-line"}
            style={{ bottom: `${up(amount)}%` }}
          >
            <span>{showPart(part, amount)}</span>
          </span>
        ))}
        <div className="profit-bars">
          {bars.map((bar, index) => {
            const value = values[index];
            const inBar = salesBetween(sales, bar);
            return (
              <button
                key={bar.from}
                className={`profit-bar${picked && picked !== bar.from ? " dimmed" : ""}`}
                aria-label={`${bar.label}: ${showPart(part, value)}`}
                aria-pressed={picked === bar.from}
                onClick={() => pick(bar.from)}
              >
                <span
                  className={`profit-fill ${part}${value < 0 ? " loss" : ""}`}
                  style={{ bottom: `${up(Math.min(0, value))}%`, height: `${(100 * Math.abs(value)) / height}%` }}
                />
                {bars.length <= MOST_AMOUNTS && value ? (
                  <span className="profit-amount" style={{ bottom: `${up(Math.max(0, value))}%` }}>
                    {showPart(part, value)}
                  </span>
                ) : null}
                {index % everyDate === 0 ? <span className="profit-date">{bar.label}</span> : null}
                <span className={index < bars.length / 2 ? "profit-tip" : "profit-tip left"}>
                  <b>{unit === "week" ? `Week of ${bar.label}` : bar.label}</b>
                  {PARTS.map((each) => (
                    <span key={each}>
                      {PART_NAMES[each]} <b>{showPart(each, partOf(inBar, each))}</b>
                    </span>
                  ))}
                  {addUp ? (
                    <span>
                      {PART_NAMES[part]} so far <b>{showPart(part, value)}</b>
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
