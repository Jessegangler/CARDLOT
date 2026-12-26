// Matching the listings already on eBay to our cards (#474): backend/cardlot/services/ebay_listing_match.py.

import { postJson, putJson } from "../../lib/apiClient";

export interface CardFound {
  id: number;
  serial: string;
  description: string;
}

export interface MatchedListing {
  ebay_item_id: string;
  title: string;
  link: string;
  card: CardFound;
  /** Saved just now. */
  is_new: boolean;
  /** No Custom Label says which card it is, so another one may be picked. */
  can_change: boolean;
}

export interface OpenListing {
  ebay_item_id: string;
  title: string;
  link: string;
  /** Why it isn't matched, or "". */
  note: string;
  /** False when it has to be put right on eBay first. */
  can_pick: boolean;
  suggestions: CardFound[];
}

export interface Matches {
  /** How many are live on eBay. */
  listings: number;
  matched: MatchedListing[];
  not_sure: OpenListing[];
  not_in_cardlot: OpenListing[];
  skipped: OpenListing[];
  /** Marked Listed, without a live listing. */
  not_on_ebay: CardFound[];
}

/** Reads our own live listings from eBay and saves the certain matches. */
export const matchListings = () => postJson<Matches>("/api/sabo/ebay/matches", {});

/** `picks`: the card picked for each item number. All are saved, or none. */
export const confirmMatches = (picks: Record<string, CardFound>) =>
  postJson<Matches>("/api/sabo/ebay/matches/confirm", {
    picks: Object.entries(picks).map(([ebay_item_id, card]) => ({ ebay_item_id, card_id: card.id })),
  });

export const skipListing = (ebay_item_id: string, skipped: boolean) =>
  putJson<{ skipped: boolean }>("/api/sabo/ebay/matches/skipped", { ebay_item_id, skipped });
