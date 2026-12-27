/** What a sealed box cost, shared out over the cards that came out of it (#436). Pure functions. */

import { entryProblems, type CardEntry } from "../addCards/cardEntryLogic";
import { formatCents, parseCount, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { CardRecord } from "./cardEditLogic";
import { GAMES, isSealed, type CardKind } from "./kinds";

/** What one of them cost. The last one of a group takes what is left (cost_per_card_cents in services/cards.py). */
export const costOfOne = (box: { cost_cents: number; group_count: number }): number =>
  Math.floor(box.cost_cents / Math.max(box.group_count, 1));

/** With what it cost, which is not there for someone who may not see it. */
export type SealedBox = CardRecord & { cost_cents: number };

export const canOpen = (card: CardRecord): card is SealedBox =>
  isSealed(card.kind ?? "sports") && card.status === "hold" && card.cost_cents !== undefined;

/** The cards of a box are most likely of its own sport or game. */
export const kindInside = (sport: string): CardKind => (GAMES.includes(sport) ? "game" : "sports");

const cardsIn = (entry: CardEntry): number => parseCount(entry.count) ?? 1;

/** The same for every card, a group counting as all its cards. The cents that don't divide go to the first rows. */
export function shareEvenly(costCents: number, entries: CardEntry[]): CardEntry[] {
  const cards = entries.reduce((sum, entry) => sum + cardsIn(entry), 0);
  let before = 0;
  return entries.map((entry) => {
    const upTo = (count: number) => Math.ceil((costCents * count) / cards);
    const share = upTo(before + cardsIn(entry)) - upTo(before);
    before += cardsIn(entry);
    return { ...entry, price: (share / 100).toFixed(2) };
  });
}

/** A common can cost nothing here, but the box has to be filled in. */
export const openingEntryProblems = (entry: CardEntry): string[] =>
  entryProblems(entry).filter((each) => each !== "price" || !entry.price.trim() || centsOf(entry) === null);

const centsOf = (entry: CardEntry): number | null => parseDollarsToCents(entry.price);

/** What is in the way of saving, or "". */
export function openingProblem(costCents: number, entries: CardEntry[]): string {
  if (!entries.length) return "Add the cards that came out.";
  if (entries.some((entry) => openingEntryProblems(entry).length)) return "Some cards still need something.";
  const left = costCents - entries.reduce((sum, entry) => sum + (centsOf(entry) ?? 0), 0);
  if (left > 0) return `${formatCents(left)} of the cost still has to go to a card.`;
  return left < 0 ? `The cards cost ${formatCents(-left)} more than the box did.` : "";
}
