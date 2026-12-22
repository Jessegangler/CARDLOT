/**
 * Whatnot after-show rules (flowchart B3 A). Before the show, cards are picked with a listed price. After the show,
 * Lucas marks each card Sold (winning price), No bids or Cancelled. A 2-for-1 bundle is one listing with two cards;
 * its price is split in proportion to each card's listed price. Pure functions in whole cents.
 */

export type ShowResult = "pending" | "sold" | "no_bids" | "cancelled";

export interface PlannedCard {
  cardId: number;
  serial: string;
  description: string;
  listedCents: number;
  /** Times this card was shown before this show (from the server once it keeps them; 0 until then). */
  timesShownBefore: number;
  result: ShowResult;
  /** Winning price for a sold card. For a bundle, the whole bundle's price sits on the first card. */
  soldCents: number;
  /** Cards sold together as a 2-for-1 share the same bundle number. */
  bundle: number | null;
}

export interface WhatnotShow {
  /** The server's id once the card list is saved; null while the show is still being planned. */
  id: number | null;
  name: string;
  date: string;
  cards: PlannedCard[];
  /** Low-value cards to give away: the plan before the show, and after it how many really went out. */
  giveawayCards: number;
}

/**
 * Splits a price across cards in proportion to their listed prices, the same way the server does (money.py
 * `split_proportional`, page B10): each share rounded down, leftover cents to the highest listed (first on a tie).
 */
export function splitByListed(totalCents: number, listedCents: number[]): number[] {
  if (listedCents.length === 0) return [];
  const weights = listedCents.every((each) => each === 0) ? listedCents.map(() => 1) : listedCents;
  const weightTotal = weights.reduce((sum, each) => sum + each, 0);
  const parts = weights.map((each) => Math.floor((totalCents * each) / weightTotal));
  const leftover = totalCents - parts.reduce((sum, each) => sum + each, 0);
  const top = weights.indexOf(Math.max(...weights));
  parts[top] += leftover;
  return parts;
}

export type NextStep = "sold_pending_payout" | "back_of_pile" | "suggest_two_for_one" | "bundle_box" | "unchanged";

/** What happens to the card after the show (B3 A, "No-bid path the app tracks"). */
export function nextStep(card: PlannedCard): NextStep {
  if (card.result === "sold") return "sold_pending_payout";
  if (card.result !== "no_bids") return "unchanged";
  const timesShown = card.timesShownBefore + 1;
  if (timesShown <= 1) return "back_of_pile";
  if (timesShown === 2) return "suggest_two_for_one";
  return "bundle_box";
}

export const NEXT_STEP_LABELS: Record<NextStep, string> = {
  sold_pending_payout: "Sold, waiting for payout. On Jaren's ship list.",
  back_of_pile: "Stays Hold, back of the pile.",
  suggest_two_for_one: "Second no-bid: try it in a 2-for-1.",
  bundle_box: "Still unsold: Hold, location Bundle box. Never sent to eBay.",
  unchanged: "",
};

export interface CardOutcome {
  cardId: number;
  serial: string;
  result: ShowResult;
  /** This card's share of the sale (its own price, or its part of a bundle). */
  soldCents: number;
  timesShown: number;
  nextStep: NextStep;
  bundle: number | null;
}

export interface ShowSummary {
  outcomes: CardOutcome[];
  soldCount: number;
  soldTotalCents: number;
  problems: string[];
  canSave: boolean;
}

export function summariseShow(show: Pick<WhatnotShow, "cards">): ShowSummary {
  const problems: string[] = [];
  const shares = new Map<number, number>();
  for (const card of show.cards) {
    if (card.result === "pending") problems.push(`${card.serial}: mark Sold, No bids or Cancelled.`);
    if (card.result === "sold" && card.bundle === null) {
      if (card.soldCents <= 0) problems.push(`${card.serial}: enter the winning price.`);
      shares.set(card.cardId, card.soldCents);
    }
  }
  const bundles = new Set(show.cards.filter((card) => card.bundle !== null).map((card) => card.bundle));
  for (const bundle of bundles) {
    const members = show.cards.filter((card) => card.bundle === bundle);
    if (members.length !== 2) problems.push("A 2-for-1 needs exactly two cards.");
    if (members.some((card) => card.result !== "sold")) problems.push("Both cards in a 2-for-1 must be Sold.");
    const price = members[0]?.soldCents ?? 0;
    if (price <= 0) problems.push(`${members[0]?.serial}: enter the 2-for-1 price.`);
    const split = splitByListed(
      price,
      members.map((card) => card.listedCents),
    );
    members.forEach((card, index) => shares.set(card.cardId, split[index]));
  }
  const outcomes = show.cards.map((card) => ({
    cardId: card.cardId,
    serial: card.serial,
    result: card.result,
    soldCents: shares.get(card.cardId) ?? 0,
    timesShown: card.timesShownBefore + (card.result === "cancelled" ? 0 : 1),
    nextStep: nextStep(card),
    bundle: card.bundle,
  }));
  const sold = outcomes.filter((outcome) => outcome.result === "sold");
  const unique = [...new Set(problems)];
  return {
    outcomes,
    soldCount: sold.length,
    soldTotalCents: sold.reduce((sum, outcome) => sum + outcome.soldCents, 0),
    problems: unique,
    canSave: unique.length === 0 && show.cards.length > 0,
  };
}

const STORAGE_KEY = "cardlot_whatnot_show";

export function loadWhatnotShow(): WhatnotShow | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    const show = JSON.parse(text) as WhatnotShow;
    return Array.isArray(show.cards) ? { ...show, id: show.id ?? null, giveawayCards: show.giveawayCards ?? 0 } : null;
  } catch {
    return null;
  }
}

export function storeWhatnotShow(show: WhatnotShow | null): void {
  try {
    if (show === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(show));
  } catch {
    // Storage blocked: the show still works until the page is closed.
  }
}
