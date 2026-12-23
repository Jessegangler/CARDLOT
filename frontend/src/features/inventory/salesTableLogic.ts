/** The Sales tab's rules: searching, the channel tabs, sorting, and the CSV file. Pure functions. */

import type { Sale } from "../performance/performanceApi";
import { groupOf } from "../performance/salesLogic";
import { toCsv } from "./cards/cardsCsv";

export type SaleSortKey =
  | "sport"
  | "description"
  | "sold_date"
  | "channel"
  | "price_cents"
  | "net_cents"
  | "cost_cents"
  | "profit_cents"
  | "days_to_sell";

export interface SaleSort {
  key: SaleSortKey;
  ascending: boolean;
}

export const NEWEST_FIRST: SaleSort = { key: "sold_date", ascending: false };

const A_TO_Z: SaleSortKey[] = ["sport", "description", "channel"];

/** Clicking the column already sorted flips it. Words start at A; dates, money and days start newest or highest. */
export function nextSaleSort(current: SaleSort, key: SaleSortKey): SaleSort {
  if (current.key === key) return { key, ascending: !current.ascending };
  return { key, ascending: A_TO_Z.includes(key) };
}

/** Like the card search: each word must be somewhere in the serial, title, lot, player or location, ignoring case. */
export function searchSales(sales: Sale[], search: string): Sale[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return sales;
  return sales.filter((sale) => {
    const text = [sale.serial, sale.description, sale.lot, sale.player ?? "", sale.location ?? ""]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export interface ChannelTab {
  label: string;
  count: number;
}

/** The channels these sales were made on, the busiest first. By name, as two channels can share one ("In person"). */
export function channelTabs(sales: Sale[]): ChannelTab[] {
  const tabs = new Map<string, ChannelTab>();
  for (const sale of sales) {
    const label = groupOf(sale, "channel");
    const tab = tabs.get(label);
    if (tab) tab.count += 1;
    else tabs.set(label, { label, count: 1 });
  }
  return [...tabs.values()].sort((a, b) => b.count - a.count);
}

function sortValue(sale: Sale, key: SaleSortKey): string | number | null {
  return key === "channel" ? groupOf(sale, "channel") : sale[key];
}

/** Sorted, with the newest sale first among equals. Sales without the value come last either way. */
export function sortSales(sales: Sale[], { key, ascending }: SaleSort): Sale[] {
  const direction = ascending ? 1 : -1;
  return [...sales].sort((a, b) => {
    const [first, second] = [sortValue(a, key), sortValue(b, key)];
    if (first !== second) {
      if (first === null || first === "") return 1;
      if (second === null || second === "") return -1;
      const order = typeof first === "string" ? first.localeCompare(String(second)) : first - Number(second);
      if (order !== 0) return order * direction;
    }
    return b.sold_date.localeCompare(a.sold_date) || b.serial.localeCompare(a.serial);
  });
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

const CSV_COLUMNS: { title: string; cell: (sale: Sale) => string }[] = [
  { title: "Sold date", cell: (sale) => sale.sold_date },
  { title: "Serial #", cell: (sale) => sale.serial },
  { title: "Card title", cell: (sale) => sale.description },
  { title: "Sport", cell: (sale) => sale.sport },
  { title: "Lot", cell: (sale) => sale.lot },
  { title: "Channel", cell: (sale) => groupOf(sale, "channel") },
  { title: "Sold price", cell: (sale) => dollars(sale.price_cents) },
  { title: "After fees", cell: (sale) => (sale.fees_known ? dollars(sale.net_cents) : "") },
  { title: "Cost", cell: (sale) => dollars(sale.cost_cents) },
  { title: "Profit", cell: (sale) => dollars(sale.profit_cents) },
  { title: "Fees known", cell: (sale) => (sale.fees_known ? "Yes" : "No") },
  { title: "Days to sell", cell: (sale) => (sale.days_to_sell === null ? "" : String(sale.days_to_sell)) },
  { title: "Location", cell: (sale) => sale.location ?? "" },
];

export function salesCsv(sales: Sale[]): string {
  return toCsv(CSV_COLUMNS, sales);
}
