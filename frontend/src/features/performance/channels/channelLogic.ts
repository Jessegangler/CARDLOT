/** The Channels page's graphs and comparison, worked out from the list of sales. They only report what happened: no
 * advice on prices or on where to sell, which eBay's rules don't allow from its data (CONTRIBUTING.md). Pure functions,
 * whole cents. */

import { SELLING_CHANNELS, type BreakdownRow } from "../breakdownLogic";
import type { Bucket } from "../dateRange";
import type { Sale } from "../performanceApi";
import { CHANNEL_LABELS } from "../purchases/purchasesLogic";
import { change, groupOf, metricOf, money, salesBetween, show, total, type Change, type Metric } from "../salesLogic";

/** A channel keeps its colour on every graph, whatever its rank. The colours are in channels.css. */
export function channelColor(label: string): string {
  const channel = SELLING_CHANNELS.find((key) => CHANNEL_LABELS[key] === label);
  return `var(--channel-${channel ?? "other"})`;
}

export const salesOn = (sales: Sale[], channel: string) => sales.filter((sale) => groupOf(sale, "channel") === channel);

/** Clicking a picked channel takes it off again. */
export function togglePicked(picked: string[], channel: string): string[] {
  return picked.includes(channel) ? picked.filter((one) => one !== channel) : [...picked, channel];
}

/** Fewer sales than this say too little about a channel to name it the best at something. */
const ENOUGH_CARDS = 5;

/** One sentence on who sells the most and who earns the most, when there are two channels to compare. */
export function channelInsight(rows: BreakdownRow[]): string {
  const compared = rows.filter((row) => row.cards >= ENOUGH_CARDS);
  if (compared.length < 2) return "";
  const most = (value: (row: BreakdownRow) => number) =>
    compared.reduce((best, row) => (value(row) > value(best) ? row : best));
  const perCard = (row: BreakdownRow) => row.profitCents / row.cards;
  const busiest = most((row) => row.cards);
  const best = most(perCard);
  if (perCard(best) <= 0) return "";
  const earned = `${money(perCard(best), true)} profit per card`;
  return best === busiest
    ? `${best.label} sold the most cards (${best.cards}) and also earned the most on each one: ${earned}.`
    : `${busiest.label} sold the most cards (${busiest.cards}), but ${best.label} earned the most on each one: ` +
        `${earned}, against ${money(perCard(busiest), true)}.`;
}

export interface Share {
  label: string;
  value: number;
  percent: number;
}

/** Each channel's part of a total. A channel that lost money has no part of the profit, so it is left out. */
export function shares(rows: BreakdownRow[], value: (row: BreakdownRow) => number): Share[] {
  const counted = rows.filter((row) => value(row) > 0);
  const whole = counted.reduce((sum, row) => sum + value(row), 0);
  return counted.map((row) => ({ label: row.label, value: value(row), percent: (100 * value(row)) / whole }));
}

export interface HundredDollars {
  cost: number;
  fees: number;
  /** Below zero when the channel lost money. */
  profit: number;
}

/** Where every $100 of a channel's sales went, in whole dollars that add up to 100. null without sales. */
export function hundredDollars(row: BreakdownRow): HundredDollars | null {
  if (row.salesCents <= 0) return null;
  const part = (cents: number) => Math.round((100 * cents) / row.salesCents);
  const fees = part(row.feesCents);
  const profit = part(row.profitCents);
  return { cost: 100 - fees - profit, fees, profit };
}

export type TrendMetric = "sales" | "profit" | "cards";

/** A channel's figure in each stretch of time, for its line. */
export function trend(sales: Sale[], bars: Bucket[], metric: TrendMetric): number[] {
  return bars.map((bar) => total(salesBetween(sales, bar), metric));
}

const TICKS = 4;

/** Round numbers for a graph's scale, from at or below the lowest value to at or above the highest, zero included. */
export function scaleTicks(values: number[]): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = Math.max(1, (high - low) / TICKS);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((times) => times * power).find((size) => size >= rough) ?? rough;
  const first = Math.floor(low / step);
  const last = Math.max(first + 1, Math.ceil(high / step));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

/** How far along the scale a value sits, from 0 to 100. */
export function placeOn(ticks: number[], value: number): number {
  const low = ticks[0];
  return (100 * (value - low)) / (ticks[ticks.length - 1] - low);
}

interface Measure {
  key: Metric;
  label: string;
  best: "highest" | "lowest";
}

const MEASURES: Measure[] = [
  { key: "cards", label: "Cards sold", best: "highest" },
  { key: "sales", label: "Sales", best: "highest" },
  { key: "profit", label: "Net profit", best: "highest" },
  { key: "average", label: "Profit per card", best: "highest" },
  { key: "margin", label: "Profit margin", best: "highest" },
  { key: "feeRate", label: "Fees and shipping", best: "lowest" },
  { key: "days", label: "Days to sell", best: "lowest" },
];

export interface MeasuredChannel {
  channel: string;
  value: number | null;
  text: string;
  /** The bar's length against the longest one, from 0 to 100. A loss has no bar. */
  length: number;
  best: boolean;
}

/** Every measure for the picked channels side by side, with the best one marked unless they tie. */
export function sideBySide(sales: Sale[], channels: string[]): { label: string; channels: MeasuredChannel[] }[] {
  return MEASURES.map(({ key, label, best }) => {
    const values = channels.map((channel) => {
      const sold = salesOn(sales, channel);
      return { channel, value: sold.length || key === "cards" ? metricOf(sold, key, 1) : null };
    });
    const known = values.flatMap(({ value }) => (value === null ? [] : [value]));
    const longest = Math.max(0, ...known);
    const winning = best === "highest" ? longest : Math.min(...known);
    const winners = known.filter((value) => value === winning).length;
    return {
      label,
      channels: values.map(({ channel, value }) => ({
        channel,
        value,
        text: show(key, value),
        length: value !== null && longest > 0 ? Math.max(0, (100 * value) / longest) : 0,
        best: known.length > 1 && winners === 1 && value === winning,
      })),
    };
  });
}

export interface Moved extends Change {
  label: string;
}

/** How a channel did against the period before. Empty when either period has no sales on it. */
export function movedSince(now: Sale[], before: Sale[]): Moved[] {
  if (!now.length || !before.length) return [];
  return MEASURES.filter(({ key }) => ["cards", "sales", "profit"].includes(key)).map(({ key, label }) => ({
    label,
    ...change(key, metricOf(now, key, 1), metricOf(before, key, 1)),
  }));
}
