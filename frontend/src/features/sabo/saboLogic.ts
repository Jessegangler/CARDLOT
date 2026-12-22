import { NO_FILTERS } from "../inventory/cards/cardTableLogic";
import type { CardQuery } from "../inventory/cards/cardsApi";

/** Every card on Hold, the most expensive first. */
export const HOLD_BY_COST: Omit<CardQuery, "limit"> = {
  statuses: ["hold"],
  search: "",
  filters: NO_FILTERS,
  sort: { key: "cost_cents", ascending: false },
};
