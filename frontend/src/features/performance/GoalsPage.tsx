// Performance › Goals: goals for sales, profit and cards sold by month, quarter or year, the progress so far, the periods
// before, and the recaps of the ones that are over.

import { useState } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { MissingNote } from "./MissingNote";
import { BEGINNING, todayLocal } from "./dateRange";
import { GOALS, HISTORY_TITLES, goalHistory, progress, readTarget } from "./goalLogic";
import { missingSales } from "./missingData";
import { Problem, type PageProps } from "./page";
import { loadSales, type GoalMetric, type Sale } from "./performanceApi";
import { keptInBrowser, loadPeriodGoals, savePeriodGoal } from "./periodGoals";
import { PERIOD_LENGTHS } from "./periods";
import type { PeriodLength } from "./purchases/purchasesLogic";
import { RecapShelf } from "./recap/RecapShelf";
import { show } from "./salesLogic";

export function GoalsPage({ check, openBooks, recap, viewer }: PageProps) {
  const today = todayLocal();
  const [length, setLength] = useState<PeriodLength>(recap?.length ?? "month");
  // The length is loaded with its goals, so the page never shows one period's goals against another's sales.
  const goals = useLoad(async () => ({ length, targets: await loadPeriodGoals(length) }), length);
  const sales = useLoad(() => loadSales(BEGINNING, today), today);
  if (!goals.data || !sales.data) return <Problem error={goals.error || sales.error} />;
  const missing = missingSales(sales.data, check);
  const { length: shown, targets } = goals.data;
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
      <div className="perf-goals">
        {GOALS.map(({ key, label }) => (
          <GoalCard
            key={`${shown} ${key} ${targets[key]}`}
            length={shown}
            metric={key}
            label={label}
            target={targets[key]}
            sales={sales.data ?? []}
            today={today}
            saved={goals.reload}
          />
        ))}
      </div>
      {keptInBrowser(shown) ? (
        <div className="perf-note">
          Goals for a {shown} are saved on this computer only for now, so your partners won't see them.
        </div>
      ) : null}
      <RecapShelf length={shown} sales={sales.data} goals={targets} today={today} startWith={recap} viewer={viewer} />
      <section className="card">
        <div className="lbl">{HISTORY_TITLES[shown]}</div>
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>{PERIOD_LENGTHS.find((one) => one.length === shown)?.label}</th>
                {GOALS.map(({ key, label }) => (
                  <th key={key}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {goalHistory(sales.data, targets, today, shown).map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  {GOALS.map(({ key }) => {
                    const { value, reached } = row.values[key];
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
  length: PeriodLength;
  metric: GoalMetric;
  label: string;
  target: number | null;
  sales: Sale[];
  today: string;
  saved: () => void;
}

function GoalCard({ length, metric, label, target, sales, today, saved }: GoalCardProps) {
  const current = target === null ? "" : String(metric === "cards" ? target : target / 100);
  const [typed, setTyped] = useState(current);
  const save = useAction();
  const wanted = readTarget(metric, typed);
  const now = target === null ? null : progress(metric, target, sales, today, length);
  return (
    <section className="card">
      <div className="lbl">
        {label} this {length}
      </div>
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
          if (wanted !== undefined) save.run(() => savePeriodGoal(length, metric, wanted), saved);
        }}
      >
        <input
          className="in"
          inputMode="decimal"
          aria-label={`Goal for ${label.toLowerCase()} each ${length}`}
          placeholder={metric === "cards" ? `Cards a ${length}` : `$ a ${length}`}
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
