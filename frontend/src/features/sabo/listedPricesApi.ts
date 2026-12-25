// Listed cards whose price needs a look (#265): backend/cardlot/services/listed_prices.py.

import { getJson } from "../../lib/apiClient";

export interface ListedPrice {
  id: number;
  serial: string;
  description: string;
  /** What we ask. */
  price_cents: number | null;
  /** Our newest sale of the same card away from eBay. */
  worth_cents: number | null;
  /** Such as "on Whatnot". */
  sold_where: string;
  sold_on: string;
  listed_search_url: string;
  sold_search_url: string;
}

export interface ListedPrices {
  too_low: ListedPrice[];
  too_high: ListedPrice[];
  /** Only the most expensive ones, those first. */
  nothing_to_compare: ListedPrice[];
  /** How many there are in all. */
  nothing_to_compare_count: number;
}

export const loadListedPrices = () => getJson<ListedPrices>("/api/sabo/listed-prices");
