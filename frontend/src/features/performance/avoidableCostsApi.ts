/** Avoidable costs: backend/cardlot/services/avoidable_costs.py. Whole cents. */

import { getJson } from "../../lib/apiClient";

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

export function loadAvoidableCosts(): Promise<AvoidableCost[]> {
  return getJson<AvoidableCost[]>("/api/performance/avoidable-costs");
}
