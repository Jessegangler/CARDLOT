/** Sabo's selling assistant on the server: /api/sabo (backend/cardlot/routes/sabo.py). */

import { fetchBlob, getJson, postJson, putForm, putJson } from "../../../lib/apiClient";

/** Whether a price source could be read: `not_connected` is no eBay keys on the server yet. */
export type SourceState = "ready" | "not_connected" | "not_approved" | "failed" | "not_used";
export type PhotoSide = "front" | "back";
export type Condition = "near_mint_or_better" | "excellent" | "very_good" | "poor";

export interface EbayPrice {
  price_cents: number;
  title: string;
  url: string;
  /** YYYY-MM-DD, or "" for a card that is still for sale. */
  sold_on: string;
}

export interface PriceCheck {
  card_id: number;
  sold: EbayPrice | null;
  listed: EbayPrice | null;
  /** The sold price a person looked up on eBay and typed in. */
  seen_sold_price_cents: number | null;
  /** Which price the advice rests on: our own sale of the same card away from eBay (#265), or none. */
  basis: "own_sale" | "none";
  /** Our newest sale of the same card on Whatnot, by DM or in person. */
  own_sale: { price_cents: number; where: string; sold_on: string; title: string } | null;
  /** "Suggested $39.99. We sold this card for $40.00 on Whatnot on 2026-11-03.", or why there's no price. */
  reason: string;
  /** eBay's own page of cards like it for sale now, for a person to look at. */
  listed_search_url: string;
  market_cents: number | null;
  paid_percent_less: number | null;
  sell: boolean;
  suggested_price_cents: number | null;
  title_too_vague: boolean;
  sold_search_url: string;
  photos: PhotoSide[];
}

export interface CheckResults {
  sold_state: SourceState;
  listed_state: SourceState;
  error: string;
  checks: PriceCheck[];
}

/** `environment` is "" until the eBay keys are on the server, "sandbox" on eBay's pretend site. */
export interface EbayStatus {
  environment: string;
  connected: boolean;
  ready_to_list: boolean;
}

export interface PolicyChoice {
  id: string;
  name: string;
}

export interface ListingChoices {
  payment: PolicyChoice[];
  returns: PolicyChoice[];
  shipping: PolicyChoice[];
  has_location: boolean;
}

export interface ListingSettings {
  payment_policy_id: string;
  return_policy_id: string;
  shipping_policy_id: string;
  zip_code: string;
}

export interface NewListing {
  listing_id: string;
  url: string;
  price_cents: number;
  is_test: boolean;
}

export const loadEbayStatus = () => getJson<EbayStatus>("/api/sabo/ebay");
export const startEbaySignIn = () => postJson<{ url: string }>("/api/sabo/ebay/sign-in", {});
export const finishEbaySignIn = (address: string) => postJson<EbayStatus>("/api/sabo/ebay/finish", { address });
export const loadListingChoices = () => getJson<ListingChoices>("/api/sabo/ebay/listing-choices");
export const saveListingSettings = (settings: ListingSettings) =>
  putJson<EbayStatus>("/api/sabo/ebay/listing-settings", settings);

export const checkPrices = (cardIds: number[]) =>
  postJson<CheckResults>("/api/sabo/price-checks", { card_ids: cardIds });
export const saveSeenSold = (cardId: number, priceCents: number | null) =>
  putJson<unknown>(`/api/sabo/cards/${cardId}/seen-sold`, { price_cents: priceCents });

export const listOnEbay = (cardId: number, priceCents: number, condition: Condition) =>
  postJson<NewListing>("/api/sabo/listings", { card_id: cardId, price_cents: priceCents, condition });

const photoPath = (cardId: number, side: PhotoSide) => `/api/sabo/cards/${cardId}/photos/${side}`;
export const loadPhoto = (cardId: number, side: PhotoSide) => fetchBlob(photoPath(cardId, side));
export function savePhoto(cardId: number, side: PhotoSide, file: File): Promise<unknown> {
  const form = new FormData();
  form.append("file", file);
  return putForm<unknown>(photoPath(cardId, side), form);
}
