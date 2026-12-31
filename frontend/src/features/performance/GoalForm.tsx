// The box and button that set one goal. Performance › Goals and Settings › My business use the same one (#516).

import { useState } from "react";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { readTarget, unitOf, type GoalMeasure } from "./goalLogic";
import { Problem } from "./page";
import type { GoalMetric } from "./performanceApi";
import { savePeriodGoal } from "./periodGoals";
import type { PeriodLength } from "./purchases/purchasesLogic";

interface Props {
  length: PeriodLength;
  measure: GoalMeasure;
  target: number | null;
  saved: () => void;
}

function hint(metric: GoalMetric, length: PeriodLength): string {
  if (metric === "days") return "Most days on average";
  if (metric === "fee_rate") return "Most % of sales";
  if (metric === "margin") return "% of sales";
  if (metric === "average") return "$ a sale";
  return metric === "cards" ? `Cards a ${length}` : `$ a ${length}`;
}

export function GoalForm({ length, measure, target, saved }: Props) {
  const { key: metric, label } = measure;
  const inMoney = unitOf(metric) === "money";
  const current = target === null ? "" : String(inMoney ? target / 100 : target);
  const [typed, setTyped] = useState(current);
  const save = useAction();
  const wanted = readTarget(metric, typed);
  return (
    <>
      <Problem error={save.error} />
      <form
        hidden={!can("goals")}
        className="perf-goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (wanted !== undefined) save.run(() => savePeriodGoal(length, metric, wanted), saved);
        }}
      >
        <input
          className="in"
          inputMode="decimal"
          aria-label={`Goal for ${label.toLowerCase()} each ${length}`}
          placeholder={hint(metric, length)}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button className="btn2" type="submit" disabled={wanted === undefined || wanted === target || save.busy}>
          {wanted === null && target !== null ? "Remove goal" : "Save goal"}
        </button>
      </form>
    </>
  );
}
