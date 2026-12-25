/** Sales and profit: what a click on a graph picks, and the figures behind the graphs. Pure functions, whole cents. */

import { getPriceGroups } from "../../../lib/priceGroups";
import { inPriceBand } from "../breakdownLogic";
import type { Bucket } from "../dateRange";
import type { Sale } from "../performanceApi";
import { money, salesBetween, total } from "../salesLogic";

/** The boxes at the top: sales, minus the card cost, minus the fees, is profit. */
export type Part = "cards" | "sales" | "cost" | "fees" | "profit";

export const PART_NAMES: Record<Part, string> = {
  cards: "Cards sold",
  sales: "Sales",
  cost: "Card cost",
  fees: "Fees and shipping",
  profit: "Profit",
};

export function partOf(sales: Sale[], part: Part): number {
  if (part === "cost") return total(sales, "sales") - total(sales, "gross");
  return total(sales, part);
}

export function showPart(part: Part, value: number): string {
  return part === "cards" ? String(value) : money(value);
}

/** What was clicked, by the graph it was clicked in: a period (its first day), a price or a result. */
export interface Picks {
  period?: string;
  price?: string;
  result?: string;
}
export type PickedIn = keyof Picks;

interface ResultBand {
  label: string;
  /** Profit in cents: from `from`, up to but not including `below`. */
  from: number;
  below: number;
}

/** How a sale turned out. The first ones lost money. */
export const RESULT_BANDS: ResultBand[] = [
  { label: "Lost $20 or more", from: -Infinity, below: -1999 },
  { label: "Lost $5 to $20", from: -1999, below: -499 },
  { label: "Lost under $5", from: -499, below: 0 },
  { label: "Made under $5", from: 0, below: 500 },
  { label: "Made $5 to $20", from: 500, below: 2000 },
  { label: "Made $20 to $50", from: 2000, below: 5000 },
  { label: "Made $50 or more", from: 5000, below: Infinity },
];

const inResult = (sale: Sale, label: string) => {
  const band = RESULT_BANDS.find((one) => one.label === label);
  return band !== undefined && sale.profit_cents >= band.from && sale.profit_cents < band.below;
};

/** The sales that fit every pick. A graph leaves out its own (`except`), so its other bars stay there to click. */
export function pickedSales(sales: Sale[], picks: Picks, bars: Bucket[], except?: PickedIn): Sale[] {
  const used: Picks = { ...picks };
  if (except) delete used[except];
  const { period, price, result } = used;
  const bar = bars.find((one) => one.from === period);
  return (bar ? salesBetween(sales, bar) : sales).filter(
    (sale) => (!price || inPriceBand(sale, price)) && (!result || inResult(sale, result)),
  );
}

export function byResult(sales: Sale[]): { label: string; loss: boolean; sales: Sale[] }[] {
  return RESULT_BANDS.map(({ label, below }) => ({
    label,
    loss: below <= 0,
    sales: sales.filter((sale) => inResult(sale, label)),
  }));
}

export interface PriceSplit {
  label: string;
  sales: Sale[];
  /** Out of every $100 sold: these three add up to 100. Profit is below zero when the cards lost money. */
  cost: number;
  fees: number;
  profit: number;
}

/** What became of every $100, for each price the cards sold at. */
export function splitByPrice(sales: Sale[]): PriceSplit[] {
  return getPriceGroups().map(({ label }) => {
    const inBand = sales.filter((sale) => inPriceBand(sale, label));
    const sold = partOf(inBand, "sales");
    const share = (part: Part) => (sold ? (100 * partOf(inBand, part)) / sold : 0);
    return { label, sales: inBand, cost: share("cost"), fees: share("fees"), profit: share("profit") };
  });
}

/** Each bar's figure, or with `addUp` everything up to and including that bar. */
export function barValues(sales: Sale[], bars: Bucket[], part: Part, addUp: boolean): number[] {
  const each = bars.map((bar) => partOf(salesBetween(sales, bar), part));
  if (!addUp) return each;
  let soFar = 0;
  return each.map((value) => (soFar += value));
}

const ROUND_STEPS = [1, 2, 5, 10];
const MOST_STEPS = 4;

/** Round amounts for the lines behind a graph, from the lowest value (or 0) to the highest. */
export function gridAmounts(values: number[]): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = Math.max(1, (high - low) / MOST_STEPS);
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = (ROUND_STEPS.find((one) => one * size >= rough) ?? 10) * size;
  const first = Math.floor(low / step);
  const last = Math.max(first + 1, Math.ceil(high / step));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

export type Order = "most" | "newest" | "fastest";
export const ORDERS: { key: Order; label: string }[] = [
  { key: "most", label: "Most money" },
  { key: "newest", label: "Newest" },
  { key: "fastest", label: "Sold fastest" },
];

export function inOrder(sales: Sale[], order: Order): Sale[] {
  const daysHeld = (sale: Sale) => sale.days_to_sell ?? Number.MAX_SAFE_INTEGER;
  return [...sales].sort((a, b) => {
    if (order === "newest") return b.sold_date.localeCompare(a.sold_date);
    if (order === "fastest") return daysHeld(a) - daysHeld(b);
    return Math.abs(b.profit_cents) - Math.abs(a.profit_cents);
  });
}
