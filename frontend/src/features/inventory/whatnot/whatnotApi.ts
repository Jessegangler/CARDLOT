/** Whatnot shows (backend/cardlot/routes/whatnot.py). Every change during the stream answers with the whole show. */

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { resultsOf, type DraftCard, type Mark, type ShowDraft } from "./whatnotLogic";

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
  /** How many low-value cards this stands for, when they were sold by count on the stream. */
  pile_cards: number | null;
}

/** A card of a finished show, with what was saved at the end. */
export interface ShownCard extends ShowCard {
  result: Mark | null;
  /** This card's own share, also in a 2-for-1. */
  sold_cents: number | null;
  bundle: number | null;
  /** Whether a sold card's sale came in with the Whatnot payout. */
  in_books: boolean | null;
}

export interface OpenedShow extends StreamShow {
  cards: ShownCard[];
}

/** A card of a finished show, with what was saved at the end. */
export interface ShownCard extends ShowCard {
  result: Mark | null;
  /** This card's own share, also in a 2-for-1. */
  sold_cents: number | null;
  bundle: number | null;
  /** Whether a sold card's sale came in with the Whatnot payout. */
  in_books: boolean | null;
}

export interface OpenedShow extends StreamShow {
  cards: ShownCard[];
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

export const loadShow = (showId: number) => getJson<OpenedShow>(`${SHOWS}/${showId}`);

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

/** Low-value cards sold by count, for one amount. `lot` is "" when they are mixed. */
export function sellFromPile(showId: number, cards: number, soldCents: number, lot: string): Promise<StreamShow> {
  return postJson<StreamShow>(`${SHOWS}/${showId}/pile-sales`, { cards, sold_cents: soldCents, lot });
}

export function takeBackPileSale(showId: number, cardId: number): Promise<StreamShow> {
  return deleteJson<StreamShow>(`${SHOWS}/${showId}/pile-sales/${cardId}`);
}

/** Ends the show: sold cards wait for the payout, and the giveaways are booked as advertising. */
export function saveResults(show: StreamShow, giveawayCards: number, postNow: boolean): Promise<StreamShow> {
  return postJson<StreamShow>(`${SHOWS}/${show.id}/results`, {
    giveaway_cards: giveawayCards,
    post_now: postNow,
    results: resultsOf(show),
  });
}

/** The show being planned, kept on the server and shared by the partners (#262). */
const PLAN = "/api/whatnot/plan";

interface ServerPlan {
  name: string;
  show_date: string;
  giveaway_cards: number;
  cards: { card_id: number; listed: string; serial: string; description: string; gone: string }[];
  version: number;
  updated_at: string;
  updated_by: string;
}

export interface SharedPlan {
  draft: ShowDraft;
  /** Goes up with every save; a save with an older one is refused, so nobody's work is lost silently. */
  version: number;
  /** The cards picked that can't go in the show any more, by card id, with their status now (such as "sold"). */
  gone: Record<number, string>;
  updatedBy: string;
}

function shared(plan: ServerPlan): SharedPlan {
  const cards: DraftCard[] = plan.cards.map(({ card_id, serial, description, listed }) => ({
    cardId: card_id,
    serial,
    description,
    listed,
  }));
  const gone = Object.fromEntries(plan.cards.filter((card) => card.gone).map((card) => [card.card_id, card.gone]));
  return {
    draft: { name: plan.name, date: plan.show_date, giveawayCards: plan.giveaway_cards, cards },
    version: plan.version,
    gone,
    updatedBy: plan.updated_by,
  };
}

export async function loadPlan(): Promise<SharedPlan | null> {
  const plan = await getJson<ServerPlan | null>(PLAN);
  return plan ? shared(plan) : null;
}

/** ``version`` is the one last loaded, or null for a new plan. */
export async function savePlan(draft: ShowDraft, version: number | null): Promise<SharedPlan> {
  const plan = await putJson<ServerPlan>(PLAN, {
    name: draft.name,
    show_date: draft.date,
    giveaway_cards: draft.giveawayCards,
    cards: draft.cards.map((card) => ({ card_id: card.cardId, listed: card.listed })),
    version,
  });
  return shared(plan);
}

export function dropPlan(version: number): Promise<{ dropped: boolean }> {
  return deleteJson<{ dropped: boolean }>(`${PLAN}?version=${version}`);
}
