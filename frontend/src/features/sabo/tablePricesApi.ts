// Prices at a show table (#153): backend/cardlot/services/table_prices.py.

import { postJson } from "../../lib/apiClient";
import { formatCents } from "../inventory/purchase/purchaseLogic";

/** Our newest sale of the same card away from eBay. */
export interface OwnSale {
  price_cents: number;
  /** Such as "on Whatnot". */
  where: string;
  sold_on: string;
  title: string;
}

export interface BuyCheck {
  /** `unknown`: no sale of ours to go by. */
  verdict: "buy" | "counter" | "pass" | "unknown";
  own_sale: OwnSale | null;
  most_to_pay_cents: number | null;
  title_too_vague: boolean;
  listed_search_url: string;
  sold_search_url: string;
}

export interface TablePrice {
  card_id: number;
  own_sale: OwnSale | null;
  asking_cents: number | null;
  lowest_cents: number | null;
}

export const checkBuy = (title: string, askedCents: number) =>
  postJson<BuyCheck>("/api/sabo/buy-check", { title, asked_cents: askedCents });

/** The server takes this many cards at a time. */
const AT_ONCE = 50;

export async function loadTablePrices(cardIds: number[]): Promise<Map<number, TablePrice>> {
  const groups = Array.from({ length: Math.ceil(cardIds.length / AT_ONCE) }, (_, i) =>
    cardIds.slice(i * AT_ONCE, (i + 1) * AT_ONCE),
  );
  const prices = await Promise.all(
    groups.map((ids) => postJson<TablePrice[]>("/api/sabo/table-prices", { card_ids: ids })),
  );
  return new Map(prices.flat().map((price) => [price.card_id, price]));
}

export const saleWords = (sale: OwnSale) =>
  `${formatCents(sale.price_cents)} ${sale.where} on ${new Date(`${sale.sold_on}T12:00:00`).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  )}`;
