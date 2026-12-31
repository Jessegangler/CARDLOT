// Performance › Goals: goals for sales, profit, cards sold and, for a business that wants it, days to sell, by month,
// quarter or year; the progress so far, the periods before, and the recaps of the ones that are over.

import { useState } from "react";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { GoalForm } from "./GoalForm";
import { MissingNote } from "./MissingNote";
import { BEGINNING, datesLabel, todayLocal } from "./dateRange";
import { GOALS, HISTORY_TITLES, goalHistory, progress, trackedGoals, type GoalMeasure } from "./goalLogic";
import { missingSales } from "./missingData";
import { Problem, type PageProps } from "./page";
import { loadSales, type GoalMetric, type Sale } from "./performanceApi";
import { loadGoalsWithPast } from "./periodGoals";
import { PERIOD_LENGTHS, periodOf } from "./periods";
import type { PeriodLength } from "./purchases/purchasesLogic";
import { RecapShelf } from "./recap/RecapShelf";
import { show } from "./salesLogic";

export function GoalsPage({ check, openBooks, recap, viewer }: PageProps) {
  const today = todayLocal();
  const [length, setLength] = useState<PeriodLength>(recap?.length ?? "month");
  // Measures picked to set a first goal for.
  const [added, setAdded] = useState<GoalMetric[]>([]);
  // The length is loaded with its goals, so the page never shows one period's goals against another's sales.
  const goals = useLoad(async () => ({ length, ...(await loadGoalsWithPast(length)) }), length);
  const sales = useLoad(() => loadSales(BEGINNING, today), today);
  if (!goals.data || !sales.data) return <Problem error={goals.error || sales.error} />;
  const missing = missingSales(sales.data, check);
  const { length: shown, goals: targets, past } = goals.data;
  const tracked = trackedGoals(targets, past);
  const followed = GOALS.filter((goal) => tracked.includes(goal) || added.includes(goal.key));
  const maySet = can("goals");
  const others = GOALS.filter((goal) => !followed.includes(goal));
  return (
    <>
      <Problem error={goals.error || sales.error} />
      {missing ? <MissingNote missing={missing} openBooks={openBooks} /> : null}
      <div className="perf-splits perf-goal-switch" role="group" aria-label="Goals for">
        {PERIOD_LENGTHS.map((one) => (
          <button
            key={one.length}
            className={one.length === length ? "chip perf-split on" : "chip perf-split"}
            aria-pressed={one.length === length}
            onClick={() => setLength(one.length)}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="perf-note">
        This {shown} is {datesLabel(periodOf(shown, today))}, by the calendar. Net profit here is from card sales, after
        card cost, fees and shipping. Business expenses aren't taken out; Bookkeeping's net profit does that.
      </div>
      <div className="perf-goals">
        {followed.map((goal) => (
          <GoalCard
            key={`${shown} ${goal.key} ${targets[goal.key]}`}
            length={shown}
            measure={goal}
            target={targets[goal.key]}
            sales={sales.data ?? []}
            today={today}
            saved={goals.reload}
          />
        ))}
      </div>
      {maySet && others.length ? (
        <div className="perf-splits" role="group" aria-label="Measure something else">
          {others.map(({ key, label }) => (
            <button key={key} className="chip perf-split" onClick={() => setAdded([...added, key])}>
              Also track {label.toLowerCase()}
            </button>
          ))}
        </div>
      ) : null}
      <RecapShelf length={shown} sales={sales.data} past={past} today={today} startWith={recap} viewer={viewer} />
      <section className="card">
        <div className="lbl">{HISTORY_TITLES[shown]}</div>
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>{PERIOD_LENGTHS.find((one) => one.length === shown)?.label}</th>
                {tracked.map(({ key, label }) => (
                  <th key={key}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {goalHistory(sales.data, past, today, shown).map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  {tracked.map(({ key }) => {
                    const { value, hadGoal, reached } = row.values[key];
                    return (
                      <td key={key}>
                        {show(key, value)}
                        {reached === null ? "" : reached ? " ✓" : " ✗"}
                        {hadGoal || !maySet ? "" : " (no goal)"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

interface GoalCardProps {
  length: PeriodLength;
  measure: GoalMeasure;
  target: number | null;
  sales: Sale[];
  today: string;
  saved: () => void;
}

function GoalCard({ length, measure, target, sales, today, saved }: GoalCardProps) {
  const { key: metric, label, atMost } = measure;
  const now = target === null ? null : progress(metric, target, sales, today, length);
  return (
    <section className="card">
      <div className="lbl">
        {label} this {length}
      </div>
      {now ? (
        <>
          <div className="perf-goal-value">
            {show(metric, now.value)}{" "}
            <span>
              {atMost ? "goal: at most" : "of"} {show(metric, now.target)}
            </span>
          </div>
          <div className="perf-track tall" role="img" aria-label={`${now.percent}% of the goal`}>
            <span className={now.percent === 100 ? "done" : ""} style={{ width: `${now.percent}%` }} />
          </div>
          <div className="perf-note">{now.text}</div>
        </>
      ) : (
        <div className="perf-empty">
          {can("goals") ? "No goal yet. Set one below to track it." : "No goal to show."}
        </div>
      )}
      <GoalForm length={length} measure={measure} target={target} saved={saved} />
    </section>
  );
}
