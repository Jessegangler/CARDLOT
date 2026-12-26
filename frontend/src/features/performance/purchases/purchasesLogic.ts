/**
 * Purchases summary (work plan item 7, decided: replaces Xero's Purchases menu). The server sends one row per
 * period, vendor and channel (GET /api/performance/purchases); these pure functions total them up the way the
 * screen shows them: by period, then by vendor or by channel. Whole cents throughout.
 */

import { placeOf } from "../../../lib/places";

export type PeriodLength = "month" | "quarter" | "year";
export type GroupBy = "vendor" | "channel";

export interface PurchaseRow {
  period: string;
  vendor_id: number | null;
  vendor: string;
  channel: string;
  purchases: number;
  cards: number;
  cards_cents: number;
  shipping_cents: number;
  sales_tax_cents: number;
  total_cents: number;
}

export interface Totals {
  purchases: number;
  cards: number;
  cardsCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
}

export interface Group extends Totals {
  key: string;
  label: string;
}

export interface PeriodGroup extends Totals {
  period: string;
  label: string;
  groups: Group[];
}

export const CHANNEL_LABELS: Record<string, string> = {
  ebay: "eBay",
  whatnot: "Whatnot",
  direct: "Direct",
  in_person: "In person",
  trade: "Trade",
  consignment: "Consignment",
  none: "No channel",
};

/** The words for a channel, the business's own places to sell (#493) included. */
export const channelName = (channel: string): string => CHANNEL_LABELS[channel] ?? placeOf(channel)?.name ?? channel;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" → "Dec 2026", "2026-Q4" → "Q4 2026", "2026" → "2026". */
export function periodLabel(period: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  if (month) return `${MONTHS[Number(month[2]) - 1]} ${month[1]}`;
  const quarter = /^(\d{4})-(Q\d)$/.exec(period);
  if (quarter) return `${quarter[2]} ${quarter[1]}`;
  return period;
}

function empty(): Totals {
  return { purchases: 0, cards: 0, cardsCents: 0, shippingCents: 0, taxCents: 0, totalCents: 0 };
}

function add(into: Totals, row: PurchaseRow) {
  into.purchases += row.purchases;
  into.cards += row.cards;
  into.cardsCents += row.cards_cents;
  into.shippingCents += row.shipping_cents;
  into.taxCents += row.sales_tax_cents;
  into.totalCents += row.total_cents;
}

function groupKey(row: PurchaseRow, by: GroupBy): { key: string; label: string } {
  if (by === "channel") return { key: row.channel, label: channelName(row.channel) };
  return row.vendor_id === null
    ? { key: "none", label: "No vendor" }
    : { key: String(row.vendor_id), label: row.vendor };
}

/** Rows grouped into periods (newest first), each split by vendor or channel (biggest spend first). */
export function summarize(rows: PurchaseRow[], by: GroupBy): PeriodGroup[] {
  type Building = PeriodGroup & { byKey: Map<string, Group> };
  const periods = new Map<string, Building>();
  for (const row of rows) {
    const period: Building = periods.get(row.period) ?? {
      period: row.period,
      label: periodLabel(row.period),
      groups: [],
      byKey: new Map(),
      ...empty(),
    };
    add(period, row);
    const { key, label } = groupKey(row, by);
    const group = period.byKey.get(key) ?? { key, label, ...empty() };
    add(group, row);
    period.byKey.set(key, group);
    periods.set(row.period, period);
  }
  return [...periods.values()]
    .sort((a, b) => b.period.localeCompare(a.period))
    .map(({ byKey, ...period }) => ({
      ...period,
      groups: [...byKey.values()].sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label)),
    }));
}

/** Everything in the range, split by vendor or channel: the "who did we buy from" list. */
export function overall(rows: PurchaseRow[], by: GroupBy): { totals: Totals; groups: Group[] } {
  const totals = empty();
  const groups = new Map<string, Group>();
  for (const row of rows) {
    add(totals, row);
    const { key, label } = groupKey(row, by);
    const group = groups.get(key) ?? { key, label, ...empty() };
    add(group, row);
    groups.set(key, group);
  }
  return {
    totals,
    groups: [...groups.values()].sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label)),
  };
}

/** Average cost per card in cents, or null when no cards. */
export function perCard(totals: Totals): number | null {
  return totals.cards === 0 ? null : Math.round(totals.cardsCents / totals.cards);
}

/** Date range presets: this year, last year, last 12 months (ending today). */
export function rangeFor(preset: string, today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4));
  if (preset === "last-year") return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  if (preset === "12-months") {
    const start = new Date(`${today}T12:00:00`);
    start.setFullYear(start.getFullYear() - 1);
    start.setDate(start.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, "0");
    return { from: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`, to: today };
  }
  return { from: `${year}-01-01`, to: today };
}
