// Which month, quarter or year a page shows, with a step back and forward.

import "./kept.css";

export type Unit = "month" | "quarter" | "year";
const UNIT_NAMES: Record<Unit, string> = { month: "Month", quarter: "Quarter", year: "Year" };

interface PeriodStepperProps {
  units: Unit[];
  unit: Unit;
  change: (unit: Unit) => void;
  /** The period in words, such as "October 2026". */
  shown: string;
  /** It is the one today is in, so there is none after it. */
  atTheEnd: boolean;
  step: (steps: number) => void;
}

export function PeriodStepper({ units, unit, change, shown, atTheEnd, step }: PeriodStepperProps) {
  return (
    <div className="kept-pick">
      <span className="kept-switch" role="group" aria-label="Show">
        {units.map((each) => (
          <button
            key={each}
            className={each === unit ? "btn" : "btn2"}
            aria-pressed={each === unit}
            onClick={() => change(each)}
          >
            {UNIT_NAMES[each]}
          </button>
        ))}
      </span>
      <span className="kept-step">
        <button className="btn2" aria-label={`The ${unit} before`} onClick={() => step(-1)}>
          ‹
        </button>
        <b className="kept-shown">{shown}</b>
        <button className="btn2" aria-label={`The ${unit} after`} disabled={atTheEnd} onClick={() => step(1)}>
          ›
        </button>
      </span>
      {atTheEnd ? <span className="perf-note">so far</span> : null}
    </div>
  );
}
