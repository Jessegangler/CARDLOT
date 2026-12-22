// The "Still live on eBay" list: backend/cardlot/routes/sabo.py and services/still_live.py (#231, step 1).

import { getJson, postJson } from "../../lib/apiClient";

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
}

export function loadStillLive(): Promise<StillLive[]> {
  return getJson<StillLive[]>("/api/sabo/still-live");
}

/** A person ended the listing on eBay: it comes off the list. */
export function tickEnded(rowId: number): Promise<{ ended: boolean }> {
  return postJson<{ ended: boolean }>(`/api/sabo/still-live/${rowId}/ended`, {});
}
