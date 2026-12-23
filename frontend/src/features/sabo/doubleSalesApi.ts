// Cards sold on eBay and another way: backend/cardlot/routes/sabo.py and services/double_sales.py (#231, step 4).

import { getJson, postJson } from "../../lib/apiClient";

const DOUBLE_SALES = "/api/sabo/double-sales";

export interface DoubleSale {
  id: number;
  serial: string;
  description: string;
  /** How it left us, in words: "sold at TEST show". */
  where_sold: string;
  sold_at: string | null;
  sold_by: string;
  order_id: string;
  order_cents: number;
  ordered_at: string | null;
  /** More cards in the same eBay order: cancelling it cancels them too. */
  other_cards: number;
  cancelled_at: string | null;
  refund_failed: boolean;
  /** CARDLOT can't see a refund under way on eBay, so a person may say it is done. */
  can_tick_refund: boolean;
}

export interface DoubleSales {
  open: DoubleSale[];
  /** Our own count of eBay orders cancelled for this, in the last 12 months. */
  cancels_last_year: number;
}

export function loadDoubleSales(): Promise<DoubleSales> {
  return getJson<DoubleSales>(DOUBLE_SALES);
}

/** A person cancelled the order on eBay's page. CARDLOT asks eBay, and throws when eBay doesn't agree. */
export function sayCancelled(id: number): Promise<DoubleSales> {
  return postJson<DoubleSales>(`${DOUBLE_SALES}/${id}/cancelled`, {});
}

export function sayRefunded(id: number): Promise<DoubleSales> {
  return postJson<DoubleSales>(`${DOUBLE_SALES}/${id}/refunded`, {});
}

/** We still have the card and undid the other sale, so the eBay order takes it. */
export function keepEbayOrder(id: number): Promise<DoubleSales> {
  return postJson<DoubleSales>(`${DOUBLE_SALES}/${id}/keep`, {});
}
