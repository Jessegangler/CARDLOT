/**
 * Whatnot screen requests (backend/cardlot/routes/whatnot.py and routes/inventory.py):
 * GET /api/inventory/cards/by-serial/{serial} to find a card (with `times_shown` and `listed_price_cents`),
 * POST /api/whatnot/shows to save the cards picked for a show, GET /api/whatnot/shows?status=open to pick it up
 * again, and POST /api/whatnot/shows/{id}/results once the show is over (one result per card; then it is done).
 */

import { getJson, postJson } from "../../../lib/apiClient";
import type { ShowSummary, WhatnotShow } from "./whatnotLogic";

export interface FoundCard {
  id: number;
  serial: string;
  description: string;
  status: string;
  times_shown: number;
  listed_price_cents: number | null;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

export interface ServerShow {
  id: number;
  name: string;
  show_date: string;
  status: "open" | "done";
  giveaway_cards: number;
  cards: { card: FoundCard; listed_cents: number }[];
}

export function createShow(show: WhatnotShow): Promise<ServerShow> {
  return postJson<ServerShow>("/api/whatnot/shows", {
    name: show.name.trim(),
    show_date: show.date,
    giveaway_cards: show.giveawayCards,
    cards: show.cards.map((card) => ({ card_id: card.cardId, listed_cents: card.listedCents })),
  });
}

export function loadOpenShows(): Promise<ServerShow[]> {
  return getJson<ServerShow[]>("/api/whatnot/shows?status=open");
}

/** Turns a saved open show back into the screen's show, with every card still to be marked. */
export function fromServer(show: ServerShow): WhatnotShow {
  return {
    id: show.id,
    name: show.name,
    date: show.show_date,
    giveawayCards: show.giveaway_cards,
    cards: show.cards.map((row) => ({
      cardId: row.card.id,
      serial: row.card.serial,
      description: row.card.description,
      listedCents: row.listed_cents,
      timesShownBefore: row.card.times_shown,
      result: "pending",
      soldCents: 0,
      bundle: null,
    })),
  };
}

/** One result per card, and how many giveaway cards went out (booked as advertising). `sold_cents` is each card's own share, so a 2-for-1 is already split. */
export function saveResults(
  showId: number,
  summary: ShowSummary,
  giveawayCards: number,
  postNow: boolean,
): Promise<ServerShow> {
  return postJson<ServerShow>(`/api/whatnot/shows/${showId}/results`, {
    giveaway_cards: giveawayCards,
    post_now: postNow,
    results: summary.outcomes.map((outcome) => ({
      card_id: outcome.cardId,
      result: outcome.result,
      sold_cents: outcome.result === "sold" ? outcome.soldCents : null,
      bundle: outcome.bundle,
    })),
  });
}
