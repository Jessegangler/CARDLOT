// Whether CARDLOT can still work with eBay, and cards to list again: backend/cardlot/routes/sabo.py (#231).

import { getJson, postJson } from "../../lib/apiClient";
import type { LiveCard } from "./stillLiveApi";

export interface EbayHealth {
  connected: boolean;
  /** The last time eBay answered, or null before that. */
  last_checked_at: string | null;
  /** When eBay last answered about payouts, which are fetched once an hour. */
  payouts_checked_at: string | null;
  problem: { kind: string; since: string; title: string; body: string } | null;
  /** Connecting eBay again is the fix. */
  sign_in_helps: boolean;
  /** As in EbayStatus. */
  comes_back?: boolean;
  /** The cards that could sell twice, only while something is wrong. */
  at_risk: LiveCard[];
}

/** A card whose listing was ended because it left, and that came back unsold. */
export interface ToListAgain {
  id: number;
  serial: string;
  description: string;
  price_cents: number | null;
}

export const loadEbayHealth = () => getJson<EbayHealth>("/api/sabo/ebay-health");

export const loadToListAgain = () => getJson<ToListAgain[]>("/api/sabo/list-again");

/** Puts the ended listing live on eBay again as it was. */
export const listAgain = (id: number) => postJson<unknown>(`/api/sabo/list-again/${id}`, {});

export const keepOffEbay = (id: number) => postJson<unknown>(`/api/sabo/list-again/${id}/no`, {});
