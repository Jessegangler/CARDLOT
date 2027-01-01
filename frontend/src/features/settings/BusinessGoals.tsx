// Settings › My business: the business's goals (#516), the same ones Performance › Goals shows the progress of. Only
// someone who may change goals sees it.

import { useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { GoalForm } from "../performance/GoalForm";
import { GOALS } from "../performance/goalLogic";
import "../performance/performance.css";
import { loadGoalAudiences } from "../performance/performanceApi";
import { loadPeriodGoals } from "../performance/periodGoals";
import { PERIOD_LENGTHS } from "../performance/periods";
import type { PeriodLength } from "../performance/purchases/purchasesLogic";
import { GoalAudience } from "./GoalAudience";

export function BusinessGoals() {
  const [length, setLength] = useState<PeriodLength>("month");
  // The length is loaded with its goals, so one period's targets never show under another's name.
  const loaded = useLoad(async () => {
    const [targets, seenBy] = await Promise.all([loadPeriodGoals(length), loadGoalAudiences(length)]);
    return { length, targets, seenBy };
  }, length);
  return (
    <section className="card set-card" aria-label="Goals">
      <b>Goals</b>
      <p className="set-about">
        One set for the whole business, by the calendar. Performance › Goals shows how each is going. Net profit is from
        card sales, after card cost, fees and shipping; business expenses aren&apos;t taken out. Gross profit takes out
        only card cost. Days to sell and the fee rate are met at or under the number.
      </p>
      <p className="set-about">
        Pick roles under a goal to show it only to them. People who may change goals see every goal, and nobody sees one
        without permission to see profit.
      </p>
      <div className="perf-splits" role="group" aria-label="Goals for">
        {PERIOD_LENGTHS.map((one) => (
          <button
            key={one.length}
            type="button"
            className={one.length === length ? "chip perf-split on" : "chip perf-split"}
            aria-pressed={one.length === length}
            onClick={() => setLength(one.length)}
          >
            {one.label}
          </button>
        ))}
      </div>
      {loaded.data
        ? GOALS.map((goal) => (
            <div key={`${loaded.data!.length} ${goal.key} ${loaded.data!.targets[goal.key]}`}>
              <span className="lbl">
                {goal.label} each {loaded.data!.length}
              </span>
              <GoalForm
                length={loaded.data!.length}
                measure={goal}
                target={loaded.data!.targets[goal.key]}
                saved={loaded.reload}
              />
              <GoalAudience
                length={loaded.data!.length}
                measure={goal}
                seenBy={loaded.data!.seenBy}
                saved={loaded.reload}
              />
            </div>
          ))
        : null}
      {loaded.error ? (
        <div role="alert" className="set-error">
          {loaded.error}
        </div>
      ) : null}
    </section>
  );
}
