/** What a group of sales says about itself (#327): one line, what is worth knowing, and why a figure moved. It says what
 * happened, never what to charge. The figures are the ones the page already works out. Pure functions, whole cents. */

import { breakdownRow, type BreakdownRow } from "./breakdownLogic";
import type { Sale } from "./performanceApi";
import { costNotKnown, salesParts } from "./salesParts";
import { groupOf, metricOf, money, saleValue, total, type ChartMetric, type Split } from "./salesLogic";

const MOST_LINES = 3;
/** With fewer sales than this, nothing is called usual, faster or slower. */
const ENOUGH_TO_COMPARE = 3;
const MUCH_FASTER = 0.5;
const MUCH_SLOWER = 2;

const cardsWord = (count: number) => (count === 1 ? "1 card" : `${count.toLocaleString("en-US")} cards`);

/** "12 cards sold for $500. They cost $280, fees and shipping were $45, and $175 was left: 63 cents on every dollar the
 * cards cost." Unknown cost or fees are named, never counted as zero. */
export function sentence(sales: Sale[]): string {
  if (!sales.length) return "Nothing sold.";
  const parts = salesParts(sales);
  const feesUnknown = sales.filter((sale) => !sale.fees_known).length;
  const start = `${cardsWord(sales.length)} sold for ${money(parts.salesCents)}.`;
  const unknown = [
    parts.unknownCards ? `${costNotKnown(parts.unknownCards)}, so this isn't the whole profit.` : "",
    feesUnknown ? `Fees not known for ${cardsWord(feesUnknown)}, so less was left than this.` : "",
  ].filter(Boolean);
  if (parts.unknownCards === sales.length) return [start, ...unknown].join(" ");
  const they = sales.length === 1 ? "It" : "They";
  const left = parts.profitCents;
  const perDollar = parts.costCents ? Math.round((100 * left) / parts.costCents) : null;
  const result =
    left < 0
      ? `${money(-left)} was lost.`
      : `${money(left)} was left${
          perDollar === null ? "." : `: ${centsWords(perDollar)} on every dollar the cards cost.`
        }`;
  const cost = `${they} cost ${money(parts.costCents)}`;
  const middle = parts.feesCents ? `${cost}, fees and shipping were ${money(parts.feesCents)}, and` : `${cost}, and`;
  return [start, `${middle} ${result}`, ...unknown].join(" ");
}

const centsWords = (cents: number) =>
  cents >= 100 ? money(cents, true) : `${cents} ${cents === 1 ? "cent" : "cents"}`;

/** Up to three things worth knowing, and only when true. `usual` is every sale on the page, to compare the speed with. */
export function worthKnowing(sales: Sale[], usual: Sale[]): string[] {
  if (sales.length < 2) return [];
  const known = sales.filter((sale) => sale.cost_known !== false);
  const byProfit = [...known].sort((a, b) => b.profit_cents - a.profit_cents);
  const [best] = byProfit;
  const worst = byProfit.at(-1);
  const profit = total(known, "profit");
  const lines: string[] = [];
  if (best && best.profit_cents > 0) {
    const share = profit > 0 ? best.profit_cents / profit : 0;
    lines.push(
      share > 0.5 && share <= 1 && known.length > 2
        ? `One card made most of the profit: ${best.description}, ${money(best.profit_cents)} of ${money(profit)}.`
        : `Best sale: ${best.description}, with ${money(best.profit_cents)} left.`,
    );
  }
  if (worst && worst !== best && worst.profit_cents < 0) {
    const losses = known.filter((sale) => sale.profit_cents < 0).length;
    const others = losses > 1 ? ` ${losses} sales lost money.` : "";
    lines.push(`Biggest loss: ${worst.description}, ${money(-worst.profit_cents)}.${others}`);
  }
  const speed = speedLine(sales, usual);
  if (speed) lines.push(speed);
  return lines.slice(0, MOST_LINES);
}

const daysWord = (days: number) => (Math.round(days) === 1 ? "1 day" : `${Math.round(days)} days`);
const held = (sales: Sale[]) => sales.filter((sale) => sale.days_to_sell !== null);

function speedLine(sales: Sale[], usual: Sale[]): string {
  const [here, all] = [held(sales), held(usual)];
  if (here.length < ENOUGH_TO_COMPARE || all.length < here.length + ENOUGH_TO_COMPARE) return "";
  const [days, usually] = [metricOf(here, "days", 1) ?? 0, metricOf(all, "days", 1) ?? 0];
  if (!usually) return "";
  const word = days <= usually * MUCH_FASTER ? "faster" : days >= usually * MUCH_SLOWER ? "slower" : "";
  if (!word) return "";
  return `These sold much ${word} than usual: ${daysWord(days)} on average, against ${daysWord(usually)} (from ${here.length} and ${all.length} sales).`;
}

const DAYS_BANDS = [
  { label: "Within a week", upTo: 7 },
  { label: "8 to 30 days", upTo: 30 },
  { label: "31 to 90 days", upTo: 90 },
  { label: "More than 90 days", upTo: Infinity },
];
const NO_DAYS = "Purchase date not known";

/** How long a card took to sell, in words. */
export function daysBand(sale: Sale): string {
  const days = sale.days_to_sell;
  return days === null ? NO_DAYS : (DAYS_BANDS.find((band) => days <= band.upTo)?.label ?? NO_DAYS);
}

/** One row per length of time, the fastest first. */
export function byDays(sales: Sale[]): BreakdownRow[] {
  return [...DAYS_BANDS.map((band) => band.label), NO_DAYS]
    .map((label) =>
      breakdownRow(
        label,
        sales.filter((sale) => daysBand(sale) === label),
      ),
    )
    .filter((row) => row.cards > 0);
}

export type SortKey = "price_cents" | "cost_cents" | "fees" | "profit_cents" | "days_to_sell";

/** Highest first; what isn't known goes last. */
export function sortedSales(sales: Sale[], key: SortKey): Sale[] {
  const value = (sale: Sale) => {
    if (key === "fees") return sale.fees_known ? saleValue(sale, "fees") : null;
    if (key === "days_to_sell") return sale.days_to_sell;
    if (key !== "price_cents" && sale.cost_known === false) return null;
    return sale[key];
  };
  return [...sales].sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity) || a.card_id - b.card_id);
}

const FIGURE_NAMES: Record<ChartMetric, string> = {
  cards: "Cards sold",
  sales: "Sales",
  gross: "Gross profit",
  profit: "Net profit",
  fees: "Fees",
};
const BY: { split: Split; from: string }[] = [
  { split: "channel", from: "from" },
  { split: "lot", from: "from" },
];

/** Why a figure moved since the period before: "Fees went up $30, mostly from eBay." Empty when it didn't move. */
export function whyItMoved(metric: ChartMetric, now: Sale[], before: Sale[]): string[] {
  const moved = total(now, metric) - total(before, metric);
  if (!moved) return [];
  const amount = (value: number) => (metric === "cards" ? String(Math.abs(value)) : money(Math.abs(value)));
  const lines: string[] = [];
  const [main, ...rest] = BY.map(({ split }) => mostlyFrom(metric, now, before, split, moved));
  lines.push(
    `${FIGURE_NAMES[metric]} went ${moved > 0 ? "up" : "down"} ${amount(moved)}${main ? `, mostly from ${main}` : ""}.`,
  );
  for (const group of rest) if (group) lines.push(`By lot, mostly from ${group}.`);
  if (metric === "profit" || metric === "gross") {
    const change = (key: ChartMetric) => total(now, key) - total(before, key);
    const cost = change("sales") - change("gross");
    const parts: [string, number][] = [
      ["sales", change("sales")],
      ["what the cards cost", cost],
    ];
    if (metric === "profit") parts.push(["fees", change("fees")]);
    lines.push(
      `Behind it: ${parts
        .filter(([, cents]) => cents)
        .map(([name, cents]) => `${name} ${cents < 0 ? "down" : "up"} ${money(Math.abs(cents))}`)
        .join(", ")}.`,
    );
  } else if (metric === "sales") {
    lines.push(`${cardsWord(now.length)} sold, against ${before.length} before.`);
  }
  return lines.slice(0, MOST_LINES);
}

/** The group that explains more than half of the move, in the same direction. */
function mostlyFrom(metric: ChartMetric, now: Sale[], before: Sale[], split: Split, moved: number): string {
  const changes = new Map<string, number>();
  const add = (sales: Sale[], sign: number) => {
    for (const sale of sales) {
      if (split === "lot" && !sale.lot) continue;
      const group = groupOf(sale, split);
      changes.set(group, (changes.get(group) ?? 0) + sign * saleValue(sale, metric));
    }
  };
  add(now, 1);
  add(before, -1);
  const [top] = [...changes].sort((a, b) => Math.sign(moved) * (b[1] - a[1]));
  return top && top[1] / moved > 0.5 ? top[0] : "";
}
