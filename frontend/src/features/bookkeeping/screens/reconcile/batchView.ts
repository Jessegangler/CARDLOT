/** The choices on the payout batch review (PayoutBatch.tsx): which payouts are ticked, and each one's deposit. */

import type { BatchApproval, BatchReview, Entry } from "../../api";

export interface BatchChoices {
  /** Payouts Jesse unticked. Everything that can be booked starts ticked. */
  unticked: Set<string>;
  /** The deposit picked by hand, by payout. */
  picked: Record<string, number>;
}

export const NO_CHOICES: BatchChoices = { unticked: new Set(), picked: {} };

export function depositOf(row: BatchReview, choices: BatchChoices): number | null {
  return choices.picked[row.payout_ref] ?? row.deposit_id;
}

/** Whether OK can do something with the row now: book it, or put it in Payouts to be fixed. */
export function canApprove(row: BatchReview, choices: BatchChoices): boolean {
  if (row.status === "blocked") return false;
  return row.status === "needs_a_look" || depositOf(row, choices) !== null;
}

export function approvals(rows: BatchReview[], choices: BatchChoices): BatchApproval[] {
  return rows
    .filter((row) => canApprove(row, choices) && !choices.unticked.has(row.payout_ref))
    .map((row) => ({ payout_ref: row.payout_ref, line_id: depositOf(row, choices) }));
}

/** Two payouts can't be the same deposit: the payout refs that share one. */
export function sharedDeposits(chosen: BatchApproval[]): string[] {
  const lineIds = chosen.map((item) => item.line_id);
  return chosen
    .filter((item) => item.line_id !== null && lineIds.filter((id) => id === item.line_id).length > 1)
    .map((item) => item.payout_ref);
}

/** What the payout's cards cost, from the cost of goods entry it would post; null when it has none. */
export function costOfGoods(entries: Entry[]): number | null {
  return entries.find((entry) => entry.source === "cogs")?.total_cents ?? null;
}
