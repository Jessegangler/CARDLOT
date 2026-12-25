/** Avoidable costs and lessons learned: backend/cardlot/services/avoidable_costs.py. Whole cents. */

import { deleteJson, getJson, postJson } from "../../lib/apiClient";

/** A lost card, or a sale whose fees and postage took more than half the price. */
export interface AvoidableCost {
  kind: "lost_card" | "high_fees";
  card_id: number;
  description: string;
  on: string | null;
  amount_cents: number;
  price_cents: number | null;
  note: string;
}

export type NoteKind = "cost" | "lesson";

/** Written down by a partner, and seen by all of them. */
export interface ExpenseNote {
  id: number;
  kind: NoteKind;
  text: string;
  amount_cents: number | null;
  /** The written cost that a lesson answers. */
  about_id: number | null;
}

export interface AvoidableCosts {
  costs: AvoidableCost[];
  notes: ExpenseNote[];
}

const NOTES_PATH = "/api/performance/expense-notes";

export function loadAvoidableCosts(): Promise<AvoidableCosts> {
  return getJson<AvoidableCosts>("/api/performance/avoidable-costs");
}

export function addNote(
  kind: NoteKind,
  text: string,
  amountCents: number | null,
  aboutId: number | null = null,
): Promise<unknown> {
  return postJson(NOTES_PATH, { kind, text, amount_cents: amountCents, about_id: aboutId });
}

export function deleteNote(id: number): Promise<unknown> {
  return deleteJson(`${NOTES_PATH}/${id}`);
}
