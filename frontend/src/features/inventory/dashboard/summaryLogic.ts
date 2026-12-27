/** Turns the inventory summary into the tiles, rows and bars the dashboard shows. Pure functions. */

import { uses } from "../../../lib/features";
import { formatCents } from "../purchase/purchaseLogic";
import type { InventorySummary } from "./summaryApi";

const TALLEST_BAR_PX = 120;
/** How many lots to show from each end of the best-to-worst list. */
const LOTS_PER_END = 2;

export function signedCents(cents: number): string {
  return cents < 0 ? `−${formatCents(-cents)}` : formatCents(cents);
}

function signedPercent(percent: number): string {
  if (percent === 0) return "0%";
  return percent < 0 ? `−${-percent}%` : `+${percent}%`;
}

export interface Tile {
  label: string;
  value: string;
  note: string;
}

export function tiles(summary: InventorySummary): Tile[] {
  const { sold_this_month: sold, sell_through_percent: sellThrough, average_days_to_sell: days } = summary;
  const unpriced = summary.listed_without_price;
  const lowValue = summary.low_value;
  return [
    {
      label: "Cards in stock",
      value: String(summary.cards_in_stock),
      note: uses("grading") ? "Hold, Listed, At grader" : "Hold, Listed",
    },
    ...(summary.cost_in_stock_cents === undefined
      ? []
      : [
          {
            label: "Cost in stock",
            value: formatCents(summary.cost_in_stock_cents),
            note: lowValue.cards > 0 ? "low-value cards included" : "what we paid",
          },
        ]),
    ...(lowValue.cards > 0
      ? [
          {
            label: "Low-value cards",
            value: lowValue.cards.toLocaleString("en-US"),
            note:
              lowValue.cost_cents === undefined
                ? "kept by count"
                : `kept by count · ${formatCents(lowValue.cost_cents)}`,
          },
        ]
      : []),
    { label: "Cards listed", value: String(summary.cards_listed), note: "on any channel" },
    {
      label: "Listed value",
      value: formatCents(summary.listed_value_cents),
      note: unpriced > 0 ? `${unpriced} listed with no price` : "sum of listed prices",
    },
    {
      label: "Sold this month",
      value: String(sold.cards),
      note:
        sold.sales_cents === undefined || sold.profit_cents === undefined
          ? "cards"
          : `${formatCents(sold.sales_cents)} sales · ${signedCents(sold.profit_cents)} profit`,
    },
    {
      label: "Sell-through, 90 days",
      value: sellThrough === null ? "—" : `${sellThrough}%`,
      note: "sold ÷ (sold + in stock)",
    },
    { label: "Avg days to sell", value: days === null ? "—" : String(days), note: "last 90 days" },
  ];
}

/** `tab` is the Inventory page that shows them. */
export function attentionRows({ attention }: InventorySummary): { label: string; count: number; tab: string }[] {
  return [
    { label: "Listed over 30 days, not sold", count: attention.listed_too_long, tab: "db" },
    { label: "On Hold with no Assigned to", count: attention.hold_unassigned, tab: "db" },
    { label: "At grader now", count: attention.at_grader, tab: "grading", about: "grading" as const },
    {
      label: "Sold on Whatnot, waiting for payout",
      count: attention.whatnot_awaiting_payout,
      tab: "db",
      about: "whatnot" as const,
    },
  ].filter(({ count, about }) => count || !about || uses(about));
}

export function ageBars({ stock_by_age: ages }: InventorySummary): { label: string; cards: number; height: string }[] {
  const most = Math.max(1, ...ages.map((age) => age.cards));
  return ages.map((age) => ({ ...age, height: `${Math.round((TALLEST_BAR_PX * age.cards) / most)}px` }));
}

export function sportBars({ stock_by_sport: sports = [] }: InventorySummary) {
  const most = Math.max(1, ...sports.map((sport) => sport.cost_cents));
  return sports.map(({ sport, cost_cents }) => ({
    label: sport || "No sport",
    cost: formatCents(cost_cents),
    width: `${Math.round((100 * cost_cents) / most)}%`,
  }));
}

export function bestAndWorstLots({ lot_returns: lots = [] }: InventorySummary): { lot: string; label: string }[] {
  const shown = lots.length <= 2 * LOTS_PER_END ? lots : [...lots.slice(0, LOTS_PER_END), ...lots.slice(-LOTS_PER_END)];
  return shown.map((row) => ({ lot: row.lot, label: signedPercent(row.return_percent) }));
}
