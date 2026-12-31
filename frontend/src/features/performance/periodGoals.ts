/**
 * Goals for a month, a quarter and a year, all kept on the server and shared by the partners (#262).
 * Quarterly and yearly goals used to be kept in each browser. The first load brings that copy over once: a goal the
 * server doesn't have yet is saved there, the server's own goal wins where both have one, and then the browser copy
 * goes.
 */

import { can } from "../../lib/whoIsIn";
import { loadGoals, loadGoalTargets, saveGoal, type GoalMetric, type Goals, type GoalTarget } from "./performanceApi";
import type { PeriodLength } from "./purchases/purchasesLogic";

// The goals a browser may still hold: days to sell came after they moved to the server.
const METRICS: GoalMetric[] = ["sales", "profit", "cards"];
const storageKey = (length: PeriodLength) => `cardlot.goals.${length}`;

export async function loadPeriodGoals(length: PeriodLength): Promise<Goals> {
  const goals = await loadGoals(length);
  // For someone who can't change goals, null can also mean that the goal isn't for them.
  if (length === "month" || !can("goals")) return goals;
  const kept = readBrowserGoals(length);
  if (!kept) return goals;
  let merged = goals;
  for (const metric of METRICS) {
    const target = kept[metric];
    if (merged[metric] === null && typeof target === "number" && target > 0) {
      const rounded = Math.round(target);
      merged = { ...merged, [metric]: rounded, ...(await saveGoal(metric, rounded, length)) };
    }
  }
  forgetBrowserGoals(length);
  return merged;
}

/** The goals, and what they were before. The goals are read first: that may bring over ones kept in the browser. */
export async function loadGoalsWithPast(length: PeriodLength): Promise<{ goals: Goals; past: GoalTarget[] }> {
  const goals = await loadPeriodGoals(length);
  return { goals, past: await loadGoalTargets(length) };
}

export async function savePeriodGoal(length: PeriodLength, metric: GoalMetric, target: number | null): Promise<void> {
  await saveGoal(metric, target, length);
}

function readBrowserGoals(length: PeriodLength): Partial<Record<GoalMetric, unknown>> | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(storageKey(length)) ?? "null");
    return kept && typeof kept === "object" ? (kept as Partial<Record<GoalMetric, unknown>>) : null;
  } catch {
    // Unreadable or blocked storage: nothing to bring over.
    return null;
  }
}

function forgetBrowserGoals(length: PeriodLength): void {
  try {
    localStorage.removeItem(storageKey(length));
  } catch {
    // Blocked storage: nothing was kept there either.
  }
}
