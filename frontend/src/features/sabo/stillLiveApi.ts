// The "Still live on eBay" list: backend/cardlot/routes/sabo.py and services/still_live.py (#231, step 1), and
// ending a listing from CARDLOT: services/ebay_ending.py (step 2).

import { getJson, postJson, putJson } from "../../lib/apiClient";

export interface StillLive {
  id: number;
  card_id: number;
  serial: string;
  description: string;
  /** How the card left, in words: "sold in person or at a card show", "traded"… */
  how: string;
  left_at: string;
  ebay_item_id: string;
  /** The listing on eBay, or the seller's active listings when CARDLOT has no item number. */
  link: string;
  say: string;
  /** "End the listing" is offered: eBay is connected and CARDLOT made the listing. */
  can_end: boolean;
  /** Why CARDLOT's last try to end it by itself failed, or "". */
  end_problem: string;
  /** Its listing has other cards to pick from and goes on without this one. */
  take_out?: boolean;
  /** Of a group with cards left: how many eBay may still sell. 0 when the whole listing has to end. */
  lower_to?: number;
}

/** A card eBay may be selling now, with the way to its listing. */
export interface LiveCard {
  card_id: number;
  serial: string;
  description: string;
  link: string;
  say: string;
}

/** Which of these cards are live on eBay, to warn before they leave. */
export function loadListedNow(cardIds: number[]): Promise<LiveCard[]> {
  return getJson<LiveCard[]>(`/api/sabo/listed-now?${cardIds.map((id) => `card_id=${id}`).join("&")}`);
}

/** Jesse's switch "End a listing by itself when its card is sold somewhere else". */
export interface AutoEnd {
  on: boolean;
  changed_at: string | null;
  changed_by: string;
  /** Only the approver may change it. */
  can_change: boolean;
}

export function loadStillLive(): Promise<StillLive[]> {
  return getJson<StillLive[]>("/api/sabo/still-live");
}

/** A person ended the listing on eBay: it comes off the list. */
export function tickEnded(rowId: number): Promise<{ ended: boolean }> {
  return postJson<{ ended: boolean }>(`/api/sabo/still-live/${rowId}/ended`, {});
}

/** Takes a card that is still here off eBay. It goes back on Hold. Throws eBay's answer when that didn't work. */
export function takeOffEbay(cardId: number): Promise<{ ended: boolean }> {
  return postJson<{ ended: boolean }>(`/api/sabo/cards/${cardId}/end-listing`, {});
}

/** CARDLOT ends the listing on eBay and checks that it ended; it comes off the list. Throws eBay's answer when not. */
export function endListing(rowId: number): Promise<{ ended: boolean }> {
  return postJson<{ ended: boolean }>(`/api/sabo/still-live/${rowId}/end`, {});
}

export function loadAutoEnd(): Promise<AutoEnd> {
  return getJson<AutoEnd>("/api/sabo/ebay-auto-end");
}

export function saveAutoEnd(on: boolean): Promise<AutoEnd> {
  return putJson<AutoEnd>("/api/sabo/ebay-auto-end", { on });
}
