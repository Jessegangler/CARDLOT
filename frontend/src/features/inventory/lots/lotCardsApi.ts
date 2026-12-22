/** The cards of one lot with their sales: GET /api/inventory/cards?lot= and GET /api/performance/sales. */

import { BEGINNING, todayLocal } from "../../performance/dateRange";
import { loadSales } from "../../performance/performanceApi";
import { loadCards } from "../cards/cardsApi";
import { NO_FILTERS } from "../cards/cardTableLogic";
import { withSales, type LotCard } from "./lotCardsLogic";

/** Every card of the lot, whatever its status: cards on hand first, then sold and lost ones. */
export async function loadLotCards(lot: string): Promise<LotCard[]> {
  const [cards, sales] = await Promise.all([
    loadCards({
      statuses: [],
      search: "",
      filters: { ...NO_FILTERS, lot: [lot] },
      sort: { key: "status", ascending: true },
      limit: Infinity,
    }),
    loadSales(BEGINNING, todayLocal()),
  ]);
  return withSales(cards.items, sales);
}
