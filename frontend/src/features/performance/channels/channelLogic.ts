/** The Channels page's graphs and comparison, worked out from the list of sales. They only report what happened: no
 * advice on prices or on where to sell, which eBay's rules don't allow from its data (.claude/skills/ebay). Pure functions,
 * whole cents. */

import { allPlaces } from "../../../lib/places";
import { SELLING_CHANNELS, type BreakdownRow } from "../breakdownLogic";
import type { Bucket } from "../dateRange";
import type { Sale } from "../performanceApi";
import { CHANNEL_LABELS } from "../purchases/purchasesLogic";
import { change, groupOf, metricOf, money, salesBetween, show, total, type Change, type Metric } from "../salesLogic";

/** How many colours channels.css has for the business's own places (#493). */
const PLACE_COLORS = 3;

/** A channel keeps its colour on every graph, whatever its rank. The colours are in channels.css. */
export function channelColor(label: string): string {
  const channel = SELLING_CHANNELS.find((key) => CHANNEL_LABELS[key] === label);
  if (channel) return `var(--channel-${channel})`;
  const place = allPlaces().findIndex((each) => each.name === label);
  return place < 0 ? "var(--channel-other)" : `var(--channel-place-${(place % PLACE_COLORS) + 1})`;
}

export const salesOn = (sales: Sale[], channel: string) => sales.filter((sale) => groupOf(sale, "channel") === channel);

/** Clicking a picked channel takes it off again. */
export function togglePicked(picked: string[], channel: string): string[] {
  return picked.includes(channel) ? picked.filter((one) => one !== channel) : [...picked, channel];
}

/** With more than this part of a channel's fees unknown, its profit looks too good to set against another channel's. */
const MOST_UNKNOWN_FEES = 0.1;

/** "Fees not known for 12 of 14 cards", when that is too many to compare the channel's fees and profit. */
export function feesMissing(sales: Sale[]): string {
  const unknown = sales.filter((sale) => !sale.fees_known).length;
  return unknown > MOST_UNKNOWN_FEES * sales.length ? `Fees not known for ${unknown} of ${sales.length} cards` : "";
}

/** Fewer sales than this say too little about a channel to name it the best at something. */
const ENOUGH_CARDS = 5;

/** One sentence on who sells the most and who earns the most, when there are two channels to compare. None when a
 * channel's fees are missing: it could look like the best earner only because of that. */
export function channelInsight(rows: BreakdownRow[], sales: Sale[]): string {
  const compared = rows.filter((row) => row.cards >= ENOUGH_CARDS);
  if (compared.some((row) => feesMissing(salesOn(sales, row.label)))) return "";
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

export type CardOrder = "profit" | "loss" | "price" | "cost" | "fees" | "fastest" | "newest";

export const CARD_ORDERS: { key: CardOrder; label: string }[] = [
  { key: "profit", label: "Most profit" },
  { key: "loss", label: "Least profit" },
  { key: "price", label: "Highest price" },
  { key: "cost", label: "Highest cost" },
  { key: "fees", label: "Most fees" },
  { key: "fastest", label: "Sold fastest" },
  { key: "newest", label: "Newest" },
];

const fees = (sale: Sale) => sale.price_cents - sale.net_cents;

const COMPARE: Record<CardOrder, (a: Sale, b: Sale) => number> = {
  profit: (a, b) => b.profit_cents - a.profit_cents,
  loss: (a, b) => a.profit_cents - b.profit_cents,
  price: (a, b) => b.price_cents - a.price_cents,
  cost: (a, b) => b.cost_cents - a.cost_cents,
  fees: (a, b) => fees(b) - fees(a),
  // A card without a purchase date goes last.
  fastest: (a, b) => (a.days_to_sell ?? Number.MAX_SAFE_INTEGER) - (b.days_to_sell ?? Number.MAX_SAFE_INTEGER),
  newest: (a, b) => b.sold_date.localeCompare(a.sold_date),
};

export function inOrder(sales: Sale[], order: CardOrder): Sale[] {
  return [...sales].sort(COMPARE[order]);
}

interface Measure {
  key: Metric;
  label: string;
  /** How the cards under it are sorted when the measure is clicked. */
  order: CardOrder;
  best: "highest" | "lowest";
  /** The figure is wrong while fees are missing. */
  needsFees?: boolean;
}

const MEASURES: Measure[] = [
  { key: "cards", label: "Cards sold", order: "newest", best: "highest" },
  { key: "sales", label: "Sales", order: "price", best: "highest" },
  { key: "profit", label: "Net profit", order: "profit", best: "highest", needsFees: true },
  { key: "average", label: "Profit per card", order: "profit", best: "highest", needsFees: true },
  { key: "margin", label: "Profit margin", order: "profit", best: "highest", needsFees: true },
  { key: "feeRate", label: "Fees and shipping", order: "fees", best: "lowest", needsFees: true },
  { key: "days", label: "Days to sell", order: "fastest", best: "lowest" },
];

export interface MeasuredChannel {
  channel: string;
  value: number | null;
  text: string;
  /** The bar's length against the longest one, from 0 to 100. A loss has no bar. */
  length: number;
  best: boolean;
}

export interface ComparedMeasure {
  label: string;
  order: CardOrder;
  channels: MeasuredChannel[];
}

/** Every measure for the picked channels side by side, with the best one marked unless they tie. While one of them has
 * missing fees, none is called the best at fees or profit. */
export function sideBySide(sales: Sale[], channels: string[]): ComparedMeasure[] {
  return MEASURES.map(({ key, label, order, best, needsFees }) => {
    const values = channels.map((channel) => {
      const sold = salesOn(sales, channel);
      return { channel, value: sold.length || key === "cards" ? metricOf(sold, key, 1) : null };
    });
    const known = values.flatMap(({ value }) => (value === null ? [] : [value]));
    const longest = Math.max(0, ...known);
    const winning = best === "highest" ? Math.max(...known) : Math.min(...known);
    const winners = known.filter((value) => value === winning).length;
    const fair = !needsFees || !channels.some((channel) => feesMissing(salesOn(sales, channel)));
    return {
      label,
      order,
      channels: values.map(({ channel, value }) => ({
        channel,
        value,
        text: show(key, value),
        length: value !== null && longest > 0 ? Math.max(0, (100 * value) / longest) : 0,
        best: fair && known.length > 1 && winners === 1 && value === winning,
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
