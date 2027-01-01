/**
 * Whatnot shows (flowchart B3 A). Before the show, cards are picked with a listed price (`ShowDraft`, kept in this
 * browser until it is saved). During the stream each card is marked on the server, in the order they are shown; the
 * marks are only notes. "Save results" turns them into results. Pure functions in whole cents.
 */

import type { BundleBox } from "../../settings/businessApi";
import { keptApart } from "../../../lib/lookingAround";
import { can } from "../../../lib/whoIsIn";
import { costOfCard } from "../cards/cardsApi";
import type { ShowCard, StreamShow } from "./whatnotApi";

export type Mark = "sold" | "no_bids" | "cancelled";
/** "Skip" is the server's "cancelled": the card wasn't shown, and nothing changes for it. */
export const MARK_LABELS: Record<Mark, string> = { sold: "Sold", no_bids: "No bids", cancelled: "Skipped" };

export interface DraftCard {
  cardId: number;
  serial: string;
  description: string;
  /** As typed. */
  listed: string;
}

export interface ShowDraft {
  name: string;
  date: string;
  cards: DraftCard[];
  /** Low-value cards planned as giveaways. */
  giveawayCards: number;
}

export interface Stream {
  /** The card up now: the first one without a mark. */
  current: ShowCard | null;
  /** The cards after it, in order. */
  next: ShowCard[];
  marked: ShowCard[];
  /** The card marked last, to go back to. A sale from the pile has its own way back. */
  last: ShowCard | null;
  soldCount: number;
  soldCents: number;
  /** What the sold cards cost us. Null for someone who may not see it (#582). */
  costCents: number | null;
}

export function streamOf(show: StreamShow): Stream {
  const [current = null, ...next] = show.cards.filter((row) => !row.mark);
  const marked = show.cards.filter((row) => row.mark);
  const last = marked
    .filter((row) => !row.pile_cards)
    .reduce<ShowCard | null>(
      (latest, row) => (latest && (latest.marked_at ?? "") >= (row.marked_at ?? "") ? latest : row),
      null,
    );
  const sold = marked.filter((row) => row.mark === "sold");
  return {
    current,
    next,
    marked,
    last,
    soldCount: sold.length,
    soldCents: sold.reduce((sum, row) => sum + (row.mark_cents ?? 0), 0),
    costCents: can("see_cost") ? sold.reduce((sum, row) => sum + costOfCard(row.card), 0) : null,
  };
}

/** The order to save when a waiting card is dropped on another. Cards already shown keep their places at the top. */
export function movedOrder(show: StreamShow, cardId: number, ontoCardId: number): number[] {
  const { current, next, marked } = streamOf(show);
  const waiting = (current ? [current, ...next] : []).map((row) => row.card.id);
  const to = waiting.indexOf(ontoCardId);
  const rest = waiting.filter((id) => id !== cardId);
  const shown = marked.map((row) => row.card.id);
  if (to < 0 || rest.length === waiting.length) return [...shown, ...waiting];
  return [...shown, ...rest.slice(0, to), cardId, ...rest.slice(to)];
}

export interface CardResult {
  card_id: number;
  result: Mark;
  sold_cents: number | null;
  bundle: number | null;
}

/** One result per card. A card that never came up counts as skipped. */
export function resultsOf(show: StreamShow): CardResult[] {
  return show.cards.map((row) => ({
    card_id: row.card.id,
    result: row.mark ?? "cancelled",
    sold_cents: row.mark === "sold" ? row.mark_cents : null,
    bundle: row.mark_bundle,
  }));
}

/** The box as CARDLOT starts, as in backend/cardlot/services/whatnot.py. */
export const STARTING_BOX: BundleBox = { name: "Bundle box", after_showings: 3 };

/** What "Save results" does to the card (B3 A, "No-bid path the app tracks"). */
export function nextStep(mark: Mark | null, timesShownBefore: number, box: BundleBox = STARTING_BOX): string {
  if (mark === "sold") return "Waits for the payout";
  if (mark !== "no_bids") return "";
  if (box.after_showings && timesShownBefore + 1 >= box.after_showings) return `Goes to the ${box.name}`;
  return timesShownBefore === 0 ? "Back of the pile" : "Try it in a 2-for-1";
}

const STORAGE_KEY = "cardlot_whatnot_show";

/** What an older CARDLOT kept in the browser: also a saved show (`id`) and its marks. */
interface StoredShow extends Partial<ShowDraft> {
  id?: number | null;
  cards?: (DraftCard & { listedCents?: number; result?: string; soldCents?: number; bundle?: number | null })[];
}

function stored(): StoredShow | null {
  try {
    const show = JSON.parse(localStorage.getItem(keptApart(STORAGE_KEY)) ?? "null") as StoredShow | null;
    return show && Array.isArray(show.cards) ? show : null;
  } catch {
    return null;
  }
}

/** The show being planned in this browser, if there is one. */
export function loadDraft(): ShowDraft | null {
  const show = stored();
  if (!show || show.id) return null;
  return {
    name: show.name ?? "",
    date: show.date ?? "",
    giveawayCards: show.giveawayCards ?? 0,
    cards: (show.cards ?? []).map(({ cardId, serial, description, listed, listedCents }) => ({
      cardId,
      serial,
      description,
      listed: listed ?? ((listedCents ?? 0) / 100).toFixed(2),
    })),
  };
}

export interface OldMark {
  cardId: number;
  mark: Mark;
  soldCents: number | null;
  withCardId: number | null;
}

/** Marks made in this browser before they were kept on the server, for the show with this id. */
export function oldMarks(showId: number): OldMark[] {
  const show = stored();
  if (!show || show.id !== showId) return [];
  const cards = show.cards ?? [];
  return cards.flatMap((card, index) => {
    const partner = card.bundle ? cards.findIndex((each, i) => i !== index && each.bundle === card.bundle) : -1;
    if (partner >= 0 && partner < index) return []; // Marked together with the first card of the 2-for-1.
    if (card.result === "sold" && !card.soldCents) return [];
    if (card.result !== "sold" && card.result !== "no_bids" && card.result !== "cancelled") return [];
    const soldCents = card.result === "sold" ? (card.soldCents ?? null) : null;
    return [{ cardId: card.cardId, mark: card.result, soldCents, withCardId: cards[partner]?.cardId ?? null }];
  });
}

export function storeDraft(draft: ShowDraft | null): void {
  try {
    if (draft === null) localStorage.removeItem(keptApart(STORAGE_KEY));
    else localStorage.setItem(keptApart(STORAGE_KEY), JSON.stringify(draft));
  } catch {
    // Storage blocked: the draft still works until the page is closed.
  }
}
