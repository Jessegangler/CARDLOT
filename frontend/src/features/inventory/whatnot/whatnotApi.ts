/** Whatnot shows (backend/cardlot/routes/whatnot.py). Every change during the stream answers with the whole show. */

import { getJson, postJson, putJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { resultsOf, type Mark, type ShowDraft } from "./whatnotLogic";

const SHOWS = "/api/whatnot/shows";

export interface ShowCard {
  card: CardRow;
  listed_cents: number;
  mark: Mark | null;
  /** This card's own share, also in a 2-for-1. */
  mark_cents: number | null;
  /** The two cards of a 2-for-1 have the same number. */
  mark_bundle: number | null;
  marked_at: string | null;
}

export interface StreamShow {
  id: number;
  name: string;
  show_date: string;
  status: "open" | "done";
  /** Low-value cards planned as giveaways, and how many are gone so far. */
  giveaway_cards: number;
  giveaways_given: number;
  /** In the order they are shown. */
  cards: ShowCard[];
}

export function createShow(draft: ShowDraft): Promise<StreamShow> {
  return postJson<StreamShow>(SHOWS, {
    name: draft.name.trim(),
    show_date: draft.date,
    giveaway_cards: draft.giveawayCards,
    cards: draft.cards.map((card) => ({ card_id: card.cardId, listed_cents: parseDollarsToCents(card.listed) ?? 0 })),
  });
}

/** The first one on comes first. */
export async function loadOpenShows(): Promise<StreamShow[]> {
  const shows = await getJson<StreamShow[]>(`${SHOWS}?status=open`);
  return shows.sort((a, b) => a.show_date.localeCompare(b.show_date) || a.id - b.id);
}

/** `mark` null takes the mark back. With a second card, `soldCents` is the price of both. */
export function markCard(
  showId: number,
  cardId: number,
  mark: Mark | null,
  soldCents: number | null = null,
  withCardId: number | null = null,
): Promise<StreamShow> {
  const body = { mark, sold_cents: soldCents, with_card_id: withCardId };
  return putJson<StreamShow>(`${SHOWS}/${showId}/cards/${cardId}/mark`, body);
}

export function saveOrder(showId: number, cardIds: number[]): Promise<StreamShow> {
  return putJson<StreamShow>(`${SHOWS}/${showId}/order`, { card_ids: cardIds });
}

export function countGiveaway(showId: number, change: 1 | -1): Promise<StreamShow> {
  return postJson<StreamShow>(`${SHOWS}/${showId}/giveaways`, { change });
}

/** Ends the show: sold cards wait for the payout, and the giveaways are booked as advertising. */
export function saveResults(show: StreamShow, giveawayCards: number, postNow: boolean): Promise<StreamShow> {
  return postJson<StreamShow>(`${SHOWS}/${show.id}/results`, {
    giveaway_cards: giveawayCards,
    post_now: postNow,
    results: resultsOf(show),
  });
}
