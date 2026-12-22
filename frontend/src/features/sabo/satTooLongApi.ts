// Sabo's "sat too long" list (#264): backend/cardlot/routes/sabo.py and services/sat_too_long.py.

import { getJson } from "../../lib/apiClient";

export interface SatCard {
  id: number;
  serial: string;
  description: string;
  status: string;
  /** The asking price, or the cost when there is none. */
  price_cents: number;
  /** "Owned 480 days, through 1 full season". */
  owned: string;
  /** One short suggestion: "Try a lower price", "List it, or take it to a show" or "Try a card show". */
  suggestion: string;
}

export interface SatPurchase {
  purchase_date: string;
  lot: string;
  card_ids: number[];
  cards: number;
  /** Every card under the cheap line: these only go in Monday's summary. */
  cheap: boolean;
  /** "31 of the 50 cards from the Dallas show (August 2025) haven't sold". */
  words: string;
  rows: SatCard[];
}

export function loadSatTooLong(): Promise<SatPurchase[]> {
  return getJson<SatPurchase[]>("/api/sabo/sat-too-long");
}
