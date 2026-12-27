/** The Performance tab's figures, worked out from the list of sales. Pure functions, whole cents. */

import { uses } from "../../lib/features";
import type { InventorySummary } from "../inventory/dashboard/summaryApi";
import type { ExpenseRow, Sale } from "./performanceApi";
import { CHANNEL_LABELS, periodLabel } from "./purchases/purchasesLogic";

export type ChartMetric = "sales" | "gross" | "profit" | "cards" | "fees";
/** Rates and averages: worked out per bar from its own sales, never added up. */
export type RateMetric = "margin" | "average" | "feeRate" | "days";
/** What the bars over time can show. "Sold per week" isn't here: its bars would repeat Transactions. */
export type BarMetric = ChartMetric | RateMetric;
export type Metric = BarMetric | "pace";
export type Split = "sport" | "channel" | "lot";
export type Filters = Partial<Record<Split, string>>;

export interface Tile {
  key: Metric;
  label: string;
  hint: string;
  /** Set when the tile can be charted. */
  chart?: BarMetric;
}

/** The boxes across the top, in pairs: the one on top leads to the one below it. */
export const TILE_PAIRS: [Tile, Tile][] = [
  [
    { key: "cards", label: "Transactions", hint: "cards sold", chart: "cards" },
    { key: "sales", label: "Sales", hint: "sold price", chart: "sales" },
  ],
  [
    { key: "gross", label: "Gross profit", hint: "sales − card cost", chart: "gross" },
    { key: "profit", label: "Net profit", hint: "after fees and shipping too", chart: "profit" },
  ],
  [
    { key: "margin", label: "Profit margin", hint: "net profit ÷ sales", chart: "margin" },
    { key: "average", label: "Profit per sale", hint: "average", chart: "average" },
  ],
  [
    { key: "feeRate", label: "Fee rate", hint: "fees and shipping ÷ sales", chart: "feeRate" },
    { key: "fees", label: "Fees paid", hint: "selling fees and shipping", chart: "fees" },
  ],
  [
    { key: "pace", label: "Sold per week", hint: "cards, on average" },
    { key: "days", label: "Days to sell", hint: "average, purchase to sale", chart: "days" },
  ],
];

export const CHART_TITLES: Record<BarMetric, string> = {
  cards: "Transactions",
  sales: "Sales",
  gross: "Gross profit",
  profit: "Net profit",
  fees: "Fees paid",
  margin: "Profit margin",
  average: "Profit per sale",
  feeRate: "Fee rate",
  days: "Days to sell",
};

/** For each rate: the amount that does add up, for the donut and a sale's share of a bar, and the words after its
 * figure in an open bar. */
const RATES: Record<RateMetric, { amount: ChartMetric; words: string }> = {
  margin: { amount: "profit", words: "margin" },
  average: { amount: "profit", words: "profit per sale" },
  feeRate: { amount: "fees", words: "fee rate" },
  days: { amount: "cards", words: "on average to sell" },
};

export const isRate = (metric: BarMetric): metric is RateMetric => metric in RATES;

/** The amount behind a bar, for what needs parts that add up. */
export const amountBehind = (metric: BarMetric): ChartMetric => (isRate(metric) ? RATES[metric].amount : metric);

/** "52% margin", or just "$41" for an amount. */
export const figureWords = (metric: BarMetric, value: number | null) =>
  isRate(metric) ? `${show(metric, value)} ${RATES[metric].words}` : show(metric, value);

export const SPLITS: { key: Split; label: string }[] = [
  { key: "lot", label: "Lot" },
  { key: "channel", label: "Channel" },
  { key: "sport", label: "Sport" },
];

const IS_PERCENT = new Set<Metric>(["margin", "feeRate"]);
const LOWER_IS_BETTER = new Set<Metric>(["days", "fees", "feeRate"]);
const OTHER = "Other";
const MOST_SLICES = 7;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** "−$1,235", or with cents "−$1,234.50". */
export function money(cents: number, withCents = false): string {
  const digits = withCents ? 2 : 0;
  const amount = Math.abs(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${cents < 0 && Number(amount.replace(/,/g, "")) !== 0 ? "−" : ""}$${amount}`;
}

/** What one sale adds to a bar or a slice. */
export function saleValue(sale: Sale, metric: ChartMetric): number {
  if (metric === "cards") return 1;
  if (metric === "sales") return sale.price_cents;
  if (metric === "gross") return sale.price_cents - sale.cost_cents;
  if (metric === "profit") return sale.profit_cents;
  return sale.price_cents - sale.net_cents;
}

/** A tile's figure for sales made over `days` days. null when there is nothing to work it out from, so the tile shows
 * a dash and not a misleading zero. */
export function metricOf(sales: Sale[], metric: Metric, days: number): number | null {
  if (metric === "margin") return percentOfSales(sales, "profit");
  // A sale with unknown fees would count as a sale without fees, and make the rate too low.
  if (metric === "feeRate") {
    return percentOfSales(
      sales.filter((sale) => sale.fees_known),
      "fees",
    );
  }
  if (metric === "pace") return (7 * sales.length) / days;
  if (metric === "average") return sales.length ? total(sales, "profit") / sales.length : null;
  if (metric === "days") {
    const daysHeld = sales.flatMap((sale) => (sale.days_to_sell === null ? [] : [sale.days_to_sell]));
    return daysHeld.length ? sum(daysHeld) / daysHeld.length : null;
  }
  return total(sales, metric);
}

function percentOfSales(sales: Sale[], metric: ChartMetric): number | null {
  const price = total(sales, "sales");
  return price ? (100 * total(sales, metric)) / price : null;
}

export function total(sales: Sale[], metric: ChartMetric): number {
  return sum(sales.map((sale) => saleValue(sale, metric)));
}

export function show(metric: Metric, value: number | null): string {
  if (value === null) return "—";
  if (metric === "cards") return String(value);
  if (metric === "pace") return value.toFixed(1);
  if (IS_PERCENT.has(metric)) return `${Math.round(value)}%`.replace("-", "−");
  if (metric === "days") return `${Math.round(value)} d`;
  return money(value, metric === "average");
}

export interface Change {
  text: string;
  good: boolean | null;
}

/** "▲ 12%" against the period before. Fewer days to sell and lower fees are the good direction. */
export function change(metric: Metric, now: number | null, before: number | null): Change {
  if (now === null || before === null || (before === 0 && !IS_PERCENT.has(metric))) {
    return { text: "nothing to compare", good: null };
  }
  const difference = IS_PERCENT.has(metric) ? now - before : (100 * (now - before)) / Math.abs(before);
  const rounded = Math.round(difference);
  if (rounded === 0) return { text: "no change", good: null };
  const up = rounded > 0;
  const unit = IS_PERCENT.has(metric) ? " pts" : "%";
  return { text: `${up ? "▲" : "▼"} ${Math.abs(rounded)}${unit}`, good: up !== LOWER_IS_BETTER.has(metric) };
}

/** The group a sale falls in, in the words the screen uses. */
export function groupOf(sale: Sale, split: Split): string {
  if (split === "channel") {
    if (sale.channel === "unknown") return "Imported, unknown";
    // The business sells on eBay, on Whatnot and in person. The books keep a sale we take ourselves as "direct".
    const channel = sale.channel === "direct" ? "in_person" : sale.channel;
    return CHANNEL_LABELS[channel] ?? channel;
  }
  return sale[split] || (split === "sport" ? "No sport" : "No lot");
}

export function applyFilters(sales: Sale[], filters: Filters): Sale[] {
  const entries = Object.entries(filters) as [Split, string][];
  return sales.filter((sale) => entries.every(([split, group]) => groupOf(sale, split) === group));
}

export function salesBetween(sales: Sale[], range: { from: string; to: string }): Sale[] {
  return sales.filter((sale) => sale.sold_date >= range.from && sale.sold_date <= range.to);
}

export interface Slice {
  label: string;
  value: number;
  share: number;
  /** "Other" gathers the small groups, so it can't be used as a filter. */
  canFilter: boolean;
}

/** The donut: biggest group first, and the small ones together as Other. A group that lost money has no slice. */
export function slices(sales: Sale[], split: Split, metric: ChartMetric): Slice[] {
  const values = new Map<string, number>();
  for (const sale of sales) {
    const group = groupOf(sale, split);
    values.set(group, (values.get(group) ?? 0) + saleValue(sale, metric));
  }
  const groups = [...values].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const whole = sum(groups.map(([, value]) => value));
  const kept = groups.length > MOST_SLICES ? groups.slice(0, MOST_SLICES - 1) : groups;
  const rest = groups.slice(kept.length);
  const slice = (label: string, value: number, canFilter: boolean) => ({
    label,
    value,
    share: value / whole,
    canFilter,
  });
  return [
    ...kept.map(([label, value]) => slice(label, value, true)),
    ...(rest.length ? [slice(OTHER, sum(rest.map(([, value]) => value)), false)] : []),
  ];
}

/** One sentence on the lot that earned the most, when there is more than one lot to compare. */
export function insight(sales: Sale[]): string {
  const profit = total(sales, "profit");
  const best = slices(
    sales.filter((sale) => sale.lot),
    "lot",
    "profit",
  )[0];
  if (!best || profit <= 0 || new Set(sales.map((sale) => sale.lot)).size < 2) return "";
  const cards = sales.filter((sale) => sale.lot === best.label).length;
  const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;
  return (
    `${best.label} is the best earner: ${percent(best.value, profit)} of the profit from ` +
    `${percent(cards, sales.length)} of the cards sold (${money(best.value / cards, true)} profit per card).`
  );
}

export interface ExpenseAccount {
  id: number;
  name: string;
  cents: number;
  months: { label: string; cents: number }[];
}

/** Each expense account's total and its months, biggest first. A row without a month is an account with nothing yet. */
export function expenseAccounts(rows: ExpenseRow[]): ExpenseAccount[] {
  const accounts = new Map<number, ExpenseAccount>();
  for (const row of rows) {
    const account = accounts.get(row.account_id) ?? { id: row.account_id, name: row.name, cents: 0, months: [] };
    account.cents += row.amount_cents;
    if (row.month) account.months.push({ label: periodLabel(row.month), cents: row.amount_cents });
    accounts.set(row.account_id, account);
  }
  return [...accounts.values()].sort((a, b) => b.cents - a.cents);
}

export interface AttentionItem {
  title: string;
  detail: string;
  button: string;
  tab: "db" | "lots";
}

const cardsText = (count: number) => (count === 1 ? "1 card" : `${count} cards`);

/** What the inventory says needs a look today, whatever dates are chosen. */
export function attentionItems(summary: InventorySummary): AttentionItem[] {
  const items: AttentionItem[] = [];
  const { listed_too_long: slow, whatnot_awaiting_payout: awaiting } = summary.attention;
  if (slow) {
    items.push({
      title: `${cardsText(slow)} listed 30+ days with no sale.`,
      detail: `Consider a price drop${uses("whatnot") ? " or moving them to Whatnot" : ""}.`,
      button: "Open inventory",
      tab: "db",
    });
  }
  const worst = [...(summary.lot_returns ?? [])].sort((a, b) => a.return_percent - b.return_percent)[0];
  if (worst && worst.return_percent < 0) {
    items.push({
      title: `${worst.lot} is only ${100 + worst.return_percent}% paid back.`,
      detail: "Money back from its sold cards, against the cost of the whole lot.",
      button: "Open lot tracker",
      tab: "lots",
    });
  }
  if (summary.listed_without_price) {
    items.push({
      title: `${cardsText(summary.listed_without_price)} listed without a price here.`,
      detail: "Their asking price is missing from the listed value.",
      button: "Open inventory",
      tab: "db",
    });
  }
  if (awaiting) {
    items.push({
      title: `${cardsText(awaiting)} sold on Whatnot, waiting for the payout.`,
      detail: "They count as sales here once the payout is imported.",
      button: "Open inventory",
      tab: "db",
    });
  }
  return items;
}
