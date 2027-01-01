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
  /** After the sign-in eBay sends the browser back to CARDLOT, so nobody has to paste an address. */
  comes_back?: boolean;
}

export interface PolicyChoice {
  id: string;
  name: string;
}

export interface ListingChoices {
  payment: PolicyChoice[];
  returns: PolicyChoice[];
  shipping: PolicyChoice[];
  /** The shipping policy every listing uses unless another is picked. */
  usual_shipping_id?: string;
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
  /** "Auction, ends Sunday 8:00 PM", or "" for sale at a fixed price. */
  how?: string;
}

/** How the business usually sells: what the listing form starts with. */
export interface UsualWay {
  sell_as: "fixed_price" | "auction";
  takes_offers: boolean;
  days: number;
}

/** How a listing sells, besides its price (backend services/ebay_terms.py). Nothing here is a plain fixed price. */
export interface ListingTerms {
  sell_as?: "fixed_price" | "auction";
  takes_offers?: boolean;
  lowest_offer_cents?: number;
  days?: number;
  /** Of a group of the same card, each at the price. */
  quantity?: number;
  reserve_cents?: number;
  buy_now_cents?: number;
  /** In UTC. Left out, it starts now. */
  starts_at?: string;
  /** The form starts this way from now on. */
  is_usual?: boolean;
}

/** What would go to eBay for one card, as a buyer reads it (backend services/ebay_listing.py `Preview`). The price
 * and shipping are not in it: the price is the one in the box, and shipping is the usual policy from eBay set-up. */
export interface ListingPreview {
  title: string;
  /** Longer than eBay's 80 characters, so cut at a word. */
  title_was_cut: boolean;
  category_id: string;
  graded: boolean;
  /** As eBay is told it, such as "BGS" for Beckett; "" when ungraded. */
  grader: string;
  grade: string;
  cert_number: string;
  /** An ungraded card's saved condition in eBay's words, or "" for a person to pick. */
  condition: string;
  /** eBay's item specifics, such as {"Sport": "Hockey"}. */
  details: Record<string, string>;
  /** The sides that have a photo, front first. */
  photos: PhotoSide[];
  required: string[];
  required_known: boolean;
  /** Each thing to fix before it can be listed, in plain words. Listing is refused with the same words. */
  missing: string[];
  /** The ones of these that can be typed right here: `field` is the card's own name for it, `says` its line above. */
  to_fill?: { field: string; label: string; says: string }[];
  usual_way?: UsualWay;
}

export const loadEbayStatus = () => getJson<EbayStatus>("/api/sabo/ebay");
/** What to leave out when eBay refuses the full sign-in: `without_claims` only the permission to see "item not
 * received" claims, `without_cancelling` that and cancelling orders, `basic` everything that listing doesn't need. */
export type SignInFallback = "without_claims" | "without_cancelling" | "basic";
export const startEbaySignIn = (fallback?: SignInFallback, beforeAsking?: () => void) =>
  postJson<{ url: string }>("/api/sabo/ebay/sign-in", fallback ? { [fallback]: true } : {}, beforeAsking);
export const finishEbaySignIn = (address: string) => postJson<EbayStatus>("/api/sabo/ebay/finish", { address });
export const loadListingChoices = () => getJson<ListingChoices>("/api/sabo/ebay/listing-choices");
export const saveListingSettings = (settings: ListingSettings) =>
  putJson<EbayStatus>("/api/sabo/ebay/listing-settings", settings);

/** The item specifics eBay requires on every card. `required` is null until eBay has answered once. */
export const loadRequiredDetails = () => getJson<{ required: string[] | null }>("/api/sabo/ebay/required-details");

export const checkPrices = (cardIds: number[]) =>
  postJson<CheckResults>("/api/sabo/price-checks", { card_ids: cardIds });
export const saveSeenSold = (cardId: number, priceCents: number | null) =>
  putJson<unknown>(`/api/sabo/cards/${cardId}/seen-sold`, { price_cents: priceCents });

export const loadListingPreview = (cardId: number) =>
  getJson<ListingPreview>(`/api/sabo/cards/${cardId}/listing-preview`);

/** `priceCents`: what an auction starts at, or the fixed price. `shippingId`: another of our shipping policies for this
 * listing only; "" is the usual one. */
export const listOnEbay = (
  cardId: number,
  priceCents: number,
  condition: Condition,
  shippingId = "",
  terms: ListingTerms = {},
) => postJson<NewListing>("/api/sabo/listings", asked(cardId, priceCents, condition, shippingId, terms));

export interface ListingFee {
  /** eBay's own word for it, such as "ReservePriceFee". */
  name: string;
  amount_cents: number;
}

/** What eBay charges for putting this up. Takes the same as `listOnEbay`, and puts nothing up. */
export const loadListingFees = (...listing: Parameters<typeof asked>) =>
  postJson<ListingFee[]>("/api/sabo/listing-fees", asked(...listing));

const asked = (cardId: number, priceCents: number, condition: Condition, shippingId: string, terms: ListingTerms) => ({
  card_id: cardId,
  price_cents: priceCents,
  condition,
  ...(shippingId ? { shipping_policy_id: shippingId } : {}),
  ...terms,
});

/** Several cards as one lot, for one price or in one auction (backend services/ebay_several.py). */
export const listLot = (cardIds: number[], title: string, priceCents: number, terms: ListingTerms) =>
  postJson<NewListing>("/api/sabo/lots", { card_ids: cardIds, title, price_cents: priceCents, ...terms });

/** One listing where buyers pick a card. `price_cents` in the answer is the lowest. */
export const listChoices = (
  cards: { card_id: number; price_cents: number }[],
  title: string,
  condition: Condition,
  startsAt?: string,
) => postJson<NewListing>("/api/sabo/choices", { cards, title, condition, starts_at: startsAt });

const photoPath = (cardId: number, side: PhotoSide) => `/api/sabo/cards/${cardId}/photos/${side}`;
export const loadPhoto = (cardId: number, side: PhotoSide) => fetchBlob(photoPath(cardId, side));
export function savePhoto(cardId: number, side: PhotoSide, file: File): Promise<unknown> {
  const form = new FormData();
  form.append("file", file);
  return putForm<unknown>(photoPath(cardId, side), form);
}
