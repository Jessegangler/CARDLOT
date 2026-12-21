// Performance › Goals: a monthly goal for sales, profit and cards sold, this month's progress, and the last six months.

import { useState } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { MissingNote } from "./MissingNote";
import { todayLocal } from "./dateRange";
import { GOALS, historyStart, monthHistory, progress, readTarget } from "./goalLogic";
import { missingSales } from "./missingData";
import { Problem, type PageProps } from "./page";
import { loadGoals, loadSales, saveGoal, type GoalMetric, type Sale } from "./performanceApi";
import { show } from "./salesLogic";

export function GoalsPage({ check, openBooks }: PageProps) {
  const today = todayLocal();
  const goals = useLoad(loadGoals);
  const sales = useLoad(() => loadSales(historyStart(today), today), today);
  if (!goals.data || !sales.data) return <Problem error={goals.error || sales.error} />;
  const missing = missingSales(sales.data, check);
  const saved = goals.data;
  return (
    <>
      <Problem error={goals.error || sales.error} />
      {missing ? <MissingNote missing={missing} openBooks={openBooks} /> : null}
      <div className="perf-goals">
        {GOALS.map(({ key, label }) => (
          <GoalCard
            key={`${key} ${saved[key]}`}
            metric={key}
            label={label}
            target={saved[key]}
            sales={sales.data ?? []}
            today={today}
            saved={goals.reload}
          />
        ))}
      </div>
      <section className="card">
        <div className="lbl">The last six months against today's goals</div>
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                {GOALS.map(({ key, label }) => (
                  <th key={key}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthHistory(sales.data, saved, today).map((month) => (
                <tr key={month.label}>
                  <td>{month.label}</td>
                  {GOALS.map(({ key }) => {
                    const { value, reached } = month.values[key];
                    return (
                      <td key={key}>
                        {show(key, value)}
                        {reached === null ? "" : reached ? " ✓" : " ✗"}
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
  metric: GoalMetric;
  label: string;
  target: number | null;
  sales: Sale[];
  today: string;
  saved: () => void;
}

function GoalCard({ metric, label, target, sales, today, saved }: GoalCardProps) {
  const current = target === null ? "" : String(metric === "cards" ? target : target / 100);
  const [typed, setTyped] = useState(current);
  const save = useAction();
  const wanted = readTarget(metric, typed);
  const now = target === null ? null : progress(metric, target, sales, today);
  return (
    <section className="card">
      <div className="lbl">{label} this month</div>
      {now ? (
        <>
          <div className="perf-goal-value">
            {show(metric, now.value)} <span>of {show(metric, now.target)}</span>
          </div>
          <div className="perf-track tall" role="img" aria-label={`${now.percent}% of the goal`}>
            <span className={now.percent === 100 ? "done" : ""} style={{ width: `${now.percent}%` }} />
          </div>
          <div className="perf-note">{now.text}</div>
        </>
      ) : (
        <div className="perf-empty">No goal yet. Set one below to track it.</div>
      )}
      <Problem error={save.error} />
      <form
        className="perf-goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (wanted !== undefined) save.run(() => saveGoal(metric, wanted), saved);
        }}
      >
        <input
          className="in"
          inputMode="decimal"
          aria-label={`Monthly goal for ${label.toLowerCase()}`}
          placeholder={metric === "cards" ? "Cards a month" : "$ a month"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button className="btn2" type="submit" disabled={wanted === undefined || wanted === target || save.busy}>
          {wanted === null && target !== null ? "Remove goal" : "Save goal"}
        </button>
      </form>
    </section>
  );
}
