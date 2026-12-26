/** Tables of sales: by period, by price and by channel, and the way from sales down to profit. Whole cents. */

import { usesChannel } from "../../lib/features";
import { allPlaces, placesToSell } from "../../lib/places";
import { getPriceGroups } from "../../lib/priceGroups";
import type { Bucket } from "./dateRange";
import type { ExpenseRow, Sale } from "./performanceApi";
import { CHANNEL_LABELS, channelName } from "./purchases/purchasesLogic";
import { groupOf, metricOf, salesBetween, total, type Split } from "./salesLogic";

export interface BreakdownRow {
  label: string;
  cards: number;
  salesCents: number;
  costCents: number;
  feesCents: number;
  profitCents: number;
  /** Percent, or null without sales. */
  margin: number | null;
  days: number | null;
}

export function breakdownRow(label: string, sales: Sale[]): BreakdownRow {
  const salesCents = total(sales, "sales");
  return {
    label,
    cards: sales.length,
    salesCents,
    costCents: salesCents - total(sales, "gross"),
    feesCents: total(sales, "fees"),
    profitCents: total(sales, "profit"),
    margin: metricOf(sales, "margin", 1),
    days: metricOf(sales, "days", 1),
  };
}

/** One row per period that had sales, newest first. */
export function byPeriod(sales: Sale[], bars: Bucket[]): BreakdownRow[] {
  return bars
    .map((bar) => breakdownRow(bar.label, salesBetween(sales, bar)))
    .filter((row) => row.cards > 0)
    .reverse();
}

/** Whether a card sold at a price in the band with this label. */
export function inPriceBand(sale: Sale, label: string): boolean {
  const groups = getPriceGroups();
  const index = groups.findIndex((group) => group.label === label);
  if (index < 0) return false;
  // The first group takes anything below its top, a price under zero too.
  const from = index === 0 ? -Infinity : groups[index].from;
  return sale.price_cents >= from && sale.price_cents < groups[index].to;
}

export function byPrice(sales: Sale[]): BreakdownRow[] {
  return getPriceGroups()
    .map(({ label }) =>
      breakdownRow(
        label,
        sales.filter((sale) => inPriceBand(sale, label)),
      ),
    )
    .filter((row) => row.cards > 0);
}

/** One row per group, most profit first. */
export function byGroup(sales: Sale[], split: Split): BreakdownRow[] {
  const groups = new Map<string, Sale[]>();
  for (const sale of sales) {
    const group = groupOf(sale, split);
    groups.set(group, [...(groups.get(group) ?? []), sale]);
  }
  return [...groups].map(([label, group]) => breakdownRow(label, group)).sort((a, b) => b.profitCents - a.profitCents);
}

/** The three places every business can sell. */
export const SELLING_CHANNELS = ["ebay", "whatnot", "in_person"];

/** Where this business sells: the ones above that it uses, and its own places (#493). */
export const sellingChannels = (): string[] => [
  ...SELLING_CHANNELS.filter(usesChannel),
  ...placesToSell().map((place) => place.channel),
];

/** One row per selling channel the business uses, also before its first sale, and per channel with sales. Trades are not a selling channel, so they are left out. */
export function byChannel(sales: Sale[]): BreakdownRow[] {
  const rows = byGroup(
    sales.filter((sale) => sale.channel !== "trade"),
    "channel",
  );
  const withoutSales = sellingChannels()
    .map(channelName)
    .filter((label) => !rows.some((row) => row.label === label))
    .map((label) => breakdownRow(label, []));
  return [...rows, ...withoutSales];
}

/** Where booked selling fees go: merchant fees (Whatnot's in the Xero books), eBay fees and Whatnot fees. */
const SELLING_FEE_ACCOUNTS = new Set(["6040", "6041", "6042"]);

/** Real accounts have ids above zero, so a channel's place in this list, below zero, can't be mixed up with one. */
const channelIds = () => ["unknown", ...Object.keys(CHANNEL_LABELS), ...allPlaces().map((place) => place.channel)];

/** The fees and shipping on the sales, as expense rows by month and channel, for the months whose selling fees are not
 * booked. They come from the inventory sheet: a platform sale made in the app has fees only once its payout is in, and
 * that books them. Leaving out a month with booked selling fees keeps them from being counted twice. */
export function unbookedFees(sales: Sale[], booked: ExpenseRow[]): ExpenseRow[] {
  const bookedMonths = new Set(
    booked.filter((expense) => SELLING_FEE_ACCOUNTS.has(expense.code)).map((expense) => expense.month),
  );
  const rows = new Map<string, ExpenseRow>();
  for (const sale of sales) {
    const month = sale.sold_date.slice(0, 7);
    const cents = sale.price_cents - sale.net_cents;
    if (!cents || bookedMonths.has(month)) continue;
    const key = `${month} ${sale.channel}`;
    const row = rows.get(key) ?? {
      month,
      account_id: -1 - channelIds().indexOf(sale.channel),
      code: "",
      name: `${sale.channel === "unknown" ? "Selling" : groupOf(sale, "channel")} fees and shipping (spreadsheet)`,
      amount_cents: 0,
    };
    rows.set(key, { ...row, amount_cents: row.amount_cents + cents });
  }
  return [...rows.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** The expenses a card business usually has, besides selling fees, by their code and name in the chart of accounts. */
const USUAL_EXPENSES = [
  { code: "5300", name: "Shipping & Postage Expense" },
  { code: "6351", name: "Shipping and Packaging Supplies" },
  { code: "6440", name: "Vehicle Expense" },
  { code: "6340", name: "Software & Web" },
  { code: "6110", name: "Dues and Subscriptions" },
  { code: "6140", name: "Equipment & Tools" },
  { code: "6000", name: "Advertising" },
  { code: "6160", name: "Licenses and Fees" },
  { code: "6230", name: "Meals" },
  { code: "6290", name: "Professional Fees" },
  { code: "6391", name: "Taxes - Sales Tax Paid on Purchase" },
];

/** Below every channel's id in ``unbookedFees``. */
const FIRST_USUAL_ID = -100;

/** A row at zero for each usual expense that is not booked, so the page always lists it. */
export function usualExpensesNotIn(booked: ExpenseRow[]): ExpenseRow[] {
  const codes = new Set(booked.map((expense) => expense.code));
  return USUAL_EXPENSES.map(({ code, name }, index) => ({
    month: "",
    account_id: FIRST_USUAL_ID - index,
    code,
    name,
    amount_cents: 0,
  })).filter((expense) => !codes.has(expense.code));
}

export interface AccountChange {
  id: number;
  name: string;
  cents: number;
  beforeCents: number;
}

/** Each expense account now and in the period before, biggest first. */
export function compareAccounts(now: ExpenseRow[], before: ExpenseRow[]): AccountChange[] {
  const accounts = new Map<number, AccountChange>();
  const add = (rows: ExpenseRow[], field: "cents" | "beforeCents") => {
    for (const row of rows) {
      const account = accounts.get(row.account_id) ?? { id: row.account_id, name: row.name, cents: 0, beforeCents: 0 };
      account[field] += row.amount_cents;
      accounts.set(row.account_id, account);
    }
  };
  add(now, "cents");
  add(before, "beforeCents");
  return [...accounts.values()].sort((a, b) => b.cents - a.cents || b.beforeCents - a.beforeCents);
}
