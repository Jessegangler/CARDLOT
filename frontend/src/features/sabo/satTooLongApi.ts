// Sabo's "sat too long" list (#264): backend/cardlot/routes/sabo.py and services/sat_too_long.py.

import { getJson, putJson } from "../../lib/apiClient";

export interface SatCard {
  id: number;
  serial: string;
  description: string;
  status: string;
  /** The asking price, or the cost when there is none. Null instead of a cost for someone who may not see it (#582). */
  price_cents: number | null;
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
  /** Every card under the cheap line: these only go in Monday's summary. Left out without costs. */
  cheap?: boolean;
  /** "31 of the 50 cards from the Dallas show (August 2025) haven't sold". */
  words: string;
  rows: SatCard[];
}

export function loadSatTooLong(): Promise<SatPurchase[]> {
  return getJson<SatPurchase[]>("/api/sabo/sat-too-long");
}

/** The usual first and last day of a sport's season, by month and day (1 is January). */
export interface Season {
  sport: string;
  start_month: number;
  start_day: number;
  end_month: number;
  end_day: number;
}

const SEASONS = "/api/sabo/seasons";

export const loadSeasons = () => getJson<Season[]>(SEASONS);

export const saveSeason = (season: Season) => putJson<Season[]>(SEASONS, season);
