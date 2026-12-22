/** Where the balance line goes on the chart. The scale always includes zero, so a small change looks small. */

import type { DailyBalance } from "../../api";

export const CHART_WIDTH = 460;
export const CHART_HEIGHT = 96;
/** Room for the 2px line and the hover dot at the very edge. */
const PADDING = 6;
const DAYS_SHOWN = 90;

export interface ChartPoint extends DailyBalance {
  x: number;
  y: number;
}

/** The last 90 days, today included. */
export function chartDates(today: Date): { from: string; to: string } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - DAYS_SHOWN + 1);
  return { from: iso(start), to: iso(today) };
}

export function chartPoints(balances: DailyBalance[]): { points: ChartPoint[]; zeroY: number } {
  const cents = balances.map((item) => item.balance_cents);
  const top = Math.max(0, ...cents);
  const span = top - Math.min(0, ...cents) || 1;
  const y = (value: number) => PADDING + ((top - value) / span) * (CHART_HEIGHT - 2 * PADDING);
  const step = (CHART_WIDTH - 2 * PADDING) / Math.max(1, balances.length - 1);
  return {
    points: balances.map((item, index) => ({ ...item, x: PADDING + index * step, y: y(item.balance_cents) })),
    zeroY: y(0),
  };
}

/** The day under the pointer; `share` is how far across the chart it is, 0 to 1. */
export function pointAt(points: ChartPoint[], share: number): ChartPoint | undefined {
  const index = Math.round(((share * CHART_WIDTH - PADDING) / (CHART_WIDTH - 2 * PADDING)) * (points.length - 1));
  return points[Math.min(points.length - 1, Math.max(0, index))];
}

function iso(day: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
