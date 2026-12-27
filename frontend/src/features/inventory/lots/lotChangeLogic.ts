/** What a split does to both lots, worked out before it is saved, and the words for each change. Whole cents. */

import type { Lot } from "../../performance/performanceApi";
import { costOfCard, type CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { LotChange } from "./lotChangesApi";

/** The same for every spelling of a name, as the server compares them (`name_key`). */
export function nameKey(name: string): string {
  return name.trim().split(/\s+/).join(" ").toLowerCase();
}

/** The lot that has this name already, in any spelling. */
export function lotNamed(lots: Lot[], name: string): Lot | null {
  return lots.find((lot) => nameKey(lot.lot) === nameKey(name)) ?? null;
}

export interface SplitCheck {
  shareCents: number;
  shareCards: number | null;
  /** What the new lot costs, without the fees when buying, which the card list doesn't show. */
  newCostCents: number;
  problem: string;
}

/** `share` and `count` are the low-value cards that go along, as typed. */
export function checkSplit(lot: Lot, going: CardRow[], share: string, count: string): SplitCheck {
  const cents = parseDollarsToCents(share);
  const shareCents = cents ?? 0;
  const shareCards = count.trim() ? parseCards(count) : null;
  const cost = going.reduce((sum, card) => sum + costOfCard(card), 0);
  const check = { shareCents, shareCards, newCostCents: cost + shareCents };
  const problem = () => {
    if (cents === null) return "Type a dollar amount.";
    if (count.trim() && shareCards === null) return "Type a whole number of cards.";
    if (shareCents > lot.low_value_cost_cents)
      return `This lot has ${formatCents(lot.low_value_cost_cents)} in low-value cards.`;
    if (shareCents > 0 && lot.low_value_cards !== null && shareCards === null)
      return "Say how many low-value cards go along.";
    if (shareCents === 0 && shareCards !== null) return "Say what those low-value cards cost.";
    if (going.length === 0 && shareCents === 0) return "Tick the cards for the new lot.";
    return "";
  };
  return { ...check, problem: problem() };
}

export function describeChange(change: LotChange): string {
  if (change.kind === "split") return `${change.to_lot} was split off from ${change.from_lot}`;
  if (change.kind === "join") return `${change.from_lot} was joined with ${change.to_lot}`;
  return `${change.from_lot} was renamed to ${change.to_lot}`;
}
