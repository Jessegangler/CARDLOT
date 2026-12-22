/**
 * Goals for a month, a quarter and a year. The server keeps the monthly ones. Its table has no room for a period yet,
 * so quarterly and yearly goals are kept in this browser until the maintainer agrees to a database change.
 *
 * BACKEND: GET and PUT /api/performance/goals?period=quarter|year -> {sales, profit, cards}. Then the browser copy goes.
 */

import { loadGoals, saveGoal, type GoalMetric, type Goals } from "./performanceApi";
import type { PeriodLength } from "./purchases/purchasesLogic";

const NO_GOALS: Goals = { sales: null, profit: null, cards: null };
const storageKey = (length: PeriodLength) => `cardlot.goals.${length}`;

/** Whether the goals are only on this computer, so the screen can say so. */
export function keptInBrowser(length: PeriodLength): boolean {
  return length !== "month";
}

export async function loadPeriodGoals(length: PeriodLength): Promise<Goals> {
  return keptInBrowser(length) ? readBrowserGoals(length) : loadGoals();
}

export async function savePeriodGoal(length: PeriodLength, metric: GoalMetric, target: number | null): Promise<void> {
  if (keptInBrowser(length)) {
    localStorage.setItem(storageKey(length), JSON.stringify({ ...readBrowserGoals(length), [metric]: target }));
  } else {
    await saveGoal(metric, target);
  }
}

function readBrowserGoals(length: PeriodLength): Goals {
  try {
    return { ...NO_GOALS, ...JSON.parse(localStorage.getItem(storageKey(length)) ?? "{}") };
  } catch {
    // Unreadable or blocked storage is the same as no goals set yet.
    return NO_GOALS;
  }
}
