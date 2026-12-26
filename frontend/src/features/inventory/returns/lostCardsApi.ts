/** Cards lost in the mail and their claims: backend/cardlot/services/lost_cards.py. Days are YYYY-MM-DD. */

import { getJson, patchJson, postJson } from "../../../lib/apiClient";

const PATH = "/api/inventory/lost-cards";

export type Claim = "to_file" | "filed" | "paid" | "not_paid";

/** A card marked Lost. The claim and its days are null for one that was lost before claims were tracked. */
export interface LostCard {
  card_id: number;
  serial: string;
  description: string;
  claim: Claim | null;
  /** Who files it. "" puts the note on everyone's board. */
  owner: string | null;
  shipped_on: string | null;
  claim_from: string | null;
  claim_by: string | null;
  /** Set when the card is back but the books still count it as gone. */
  came_back_on: string | null;
}

export function loadLostCards(): Promise<LostCard[]> {
  return getJson<LostCard[]>(PATH);
}

export function postLostInMail(serial: string, shippedOn: string, owner: string): Promise<{ serial: string }> {
  return postJson(PATH, { serial, shipped_on: shippedOn, owner });
}

export function saveClaim(
  cardId: number,
  change: { claim?: Claim; shipped_on?: string; owner?: string },
): Promise<unknown> {
  return patchJson(`${PATH}/${cardId}`, change);
}

export function postCameBack(cardId: number): Promise<{ status: "listed" | "hold" | "lost" }> {
  return postJson(`${PATH}/${cardId}/came-back`, {});
}

/** An eBay order whose buyer says it never arrived (backend services/not_received.py). */
export interface NotReceived {
  inquiry_id: string;
  order_id: string;
  opened_on: string;
  /** "waiting": closed at eBay, the refund or the sale isn't in yet. "look": refunded, a person says which card. */
  state: "open" | "waiting" | "look";
  cards: { id: number; serial: string; description: string }[];
}

/** ``problem``: why eBay can't be asked for these, or "". */
export function loadNotReceived(): Promise<{ requests: NotReceived[]; problem: string }> {
  return getJson(`${PATH}/not-received`);
}

export function postNotReceivedDone(inquiryId: string): Promise<unknown> {
  return postJson(`${PATH}/not-received/${encodeURIComponent(inquiryId)}/done`, {});
}
