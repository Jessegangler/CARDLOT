/** When a claim for a lost card is due, in words. Pure functions; days are YYYY-MM-DD, which sort as text. */

import { dayLabel } from "../../performance/dateRange";
import type { LostCard } from "./lostCardsApi";

export interface ClaimDue {
  /** "early": too soon to file. "open": file it now. "late": eBay's last day has passed. */
  state: "early" | "open" | "late";
  text: string;
}

/** Null when there is nothing to file (any more). */
export function claimDue(card: LostCard, today: string): ClaimDue | null {
  if (card.claim !== "to_file" || card.came_back_on || !card.claim_from || !card.claim_by) return null;
  if (today < card.claim_from) return { state: "early", text: `File it from ${dayLabel(card.claim_from)}` };
  if (today <= card.claim_by) return { state: "open", text: `File it now, by ${dayLabel(card.claim_by)}` };
  return { state: "late", text: `It was due ${dayLabel(card.claim_by)}` };
}

export function claimStatus(card: LostCard, today: string): string {
  if (card.came_back_on) {
    return `Back since ${dayLabel(card.came_back_on)}. Jesse still has to put its cost back in the books`;
  }
  if (card.claim === "filed") return "Claim filed, waiting for the money";
  if (card.claim === "paid") return "Claim paid";
  if (card.claim === "not_paid") return "No claim";
  const due = claimDue(card, today);
  return due ? `Claim to file. ${due.text}` : "No claim tracked. eBay takes one up to 90 days after the label";
}
