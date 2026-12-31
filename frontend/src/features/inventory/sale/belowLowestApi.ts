/** Asking for a yes to sell a card below its lowest price (#583): /api/sales/below-lowest. A yes sells nothing. */

import { getJson, postJson, type NeedsYes } from "../../../lib/apiClient";

const BELOW_LOWEST = "/api/sales/below-lowest";

export interface BelowLowestRequest {
  id: number;
  serial: string;
  description: string;
  price_cents: number;
  lowest_price_cents: number;
  asked_by: string;
}

/** Those the signed-in person can answer. */
export const loadBelowLowest = () => getJson<BelowLowestRequest[]>(BELOW_LOWEST);

export const askBelowLowest = (ask: NeedsYes) => postJson<BelowLowestRequest>(BELOW_LOWEST, ask);

export const answerBelowLowest = (id: number, answer: "yes" | "no") => postJson(`${BELOW_LOWEST}/${id}/${answer}`, {});
