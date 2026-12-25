/** The cards we can sell, kept in this page while a card show is open (#81): a hall often has no signal, and the search
 * for a card asks the server. */

import { ApiError, isLost } from "../../../lib/apiClient";
import { hasEveryWord } from "../suggest/everyWord";
import { loadCards, type CardRow } from "./cardsApi";
import { NO_FILTERS } from "./cardTableLogic";

const MOST_KEPT = 5000;

let kept: CardRow[] | null = null;
let wanted = false;

/** Asked again now and then. When it can't be loaded, the list from before stays. */
export async function keepStock(): Promise<void> {
  wanted = true;
  const stock = await ask("", MOST_KEPT).catch(() => null);
  if (stock && wanted) kept = stock;
}

export function forgetStock(): void {
  wanted = false;
  kept = null;
}

/** Cards on Hold or Listed that match. Without a connection, from the kept list if there is one. */
export async function searchStock(search: string, limit: number): Promise<CardRow[]> {
  try {
    return await ask(search, limit);
  } catch (problem) {
    if (!kept || !(problem instanceof ApiError) || !isLost(problem.status)) throw problem;
    const typed = search.trim().toLowerCase();
    return kept
      .filter((card) => hasEveryWord([card.description, card.serial, card.lot, card.player].join(" "), typed))
      .slice(0, limit)
      .map((card) => ({ ...card, has_front_photo: false })); // the photo can't be loaded either
  }
}

async function ask(search: string, limit: number): Promise<CardRow[]> {
  const { items } = await loadCards({
    statuses: ["hold", "listed"],
    search,
    filters: NO_FILTERS,
    sort: { key: "description", ascending: true },
    limit,
  });
  return items;
}
