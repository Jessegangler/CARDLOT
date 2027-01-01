/** How a card sells on eBay: the choices on the listing form, and what still stands in the way. Pure functions.
 * The limits are eBay's own, as in backend/cardlot/services/ebay_terms.py, which has the last word. */

import { parseDollarsToCents } from "../purchase/purchaseLogic";
import type { ListingTerms, UsualWay } from "./saboSellerApi";

export const AUCTION_DAYS = [1, 3, 5, 7, 10];
const USUAL_DAYS = 7;
const BUY_NOW_ABOVE_START_PERCENT = 30;

/** The form's boxes as typed. */
export interface SellingWay {
  sellAs: "fixed_price" | "auction";
  takesOffers: boolean;
  lowestOffer: string;
  days: number;
  reserve: string;
  buyNow: string;
  /** The value of a date and time box, on this computer's clock. "" starts it now. */
  startsAt: string;
  /** How many of a group go up. Not used for a single card. */
  quantity: string;
  isUsual: boolean;
}

export function startingWay(usual: UsualWay | undefined, groupCount = 1): SellingWay {
  return {
    sellAs: usual?.sell_as ?? "fixed_price",
    takesOffers: usual?.takes_offers ?? false,
    lowestOffer: "",
    days: usual?.days ?? USUAL_DAYS,
    reserve: "",
    buyNow: "",
    startsAt: "",
    quantity: String(groupCount),
    isUsual: false,
  };
}

export const isAuction = (way: SellingWay) => way.sellAs === "auction";

/** Whether the form could start this way next time: it differs from how it starts now. */
export function differsFromUsual(way: SellingWay, usual: UsualWay | undefined): boolean {
  const now = startingWay(usual);
  if (way.sellAs !== now.sellAs) return true;
  return isAuction(way) ? way.days !== now.days : way.takesOffers !== now.takesOffers;
}

/** What goes to the server besides the price. A plain fixed price of one card sends nothing more. */
export function listingTerms(way: SellingWay, groupCount = 1): ListingTerms {
  const cents = (typed: string) => parseDollarsToCents(typed) || undefined;
  const terms: ListingTerms = isAuction(way)
    ? { sell_as: "auction", days: way.days, reserve_cents: cents(way.reserve), buy_now_cents: cents(way.buyNow) }
    : way.takesOffers
      ? { takes_offers: true, lowest_offer_cents: cents(way.lowestOffer) }
      : {};
  if (groupCount > 1 && !isAuction(way)) terms.quantity = Number(way.quantity);
  if (way.startsAt) terms.starts_at = new Date(way.startsAt).toISOString();
  if (way.isUsual) terms.is_usual = true;
  return terms;
}

/** Why the List button is off because of these boxes, or "". */
export function wayBlock(way: SellingWay, priceCents: number | null, groupCount = 1): string {
  const wholeNumber = /^\d+$/.test(way.quantity.trim()) ? Number(way.quantity) : 0;
  if (groupCount > 1 && !isAuction(way) && (wholeNumber < 1 || wholeNumber > groupCount)) {
    return `You have ${groupCount} of this card: put up 1 to ${groupCount}.`;
  }
  const boxes = isAuction(way) ? [way.reserve, way.buyNow] : way.takesOffers ? [way.lowestOffer] : [];
  if (boxes.some((typed) => typed.trim() && !parseDollarsToCents(typed))) return "One of the amounts isn't a price.";
  if (priceCents === null) return "";
  const [reserve, buyNow, lowest] = [way.reserve, way.buyNow, way.lowestOffer].map(parseDollarsToCents);
  if (!isAuction(way)) {
    return way.takesOffers && lowest && lowest >= priceCents ? "The lowest offer has to be less than the price." : "";
  }
  if (reserve && reserve <= priceCents) return "The reserve has to be more than the starting price.";
  if (buyNow && buyNow * 100 < priceCents * (100 + BUY_NOW_ABOVE_START_PERCENT)) {
    return `Buy It Now has to be at least ${BUY_NOW_ABOVE_START_PERCENT}% above the starting price.`;
  }
  return reserve && buyNow && buyNow < reserve ? "Buy It Now can't be less than the reserve." : "";
}

/** "ReservePriceFee" from eBay, in words. */
export const feeName = (name: string) =>
  name
    .replace(/Fee$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();

/** For listing it on eBay's own site by hand. */
export function wayInWords(way: SellingWay): string {
  if (!isAuction(way)) return way.takesOffers ? "Format: Buy It Now, with offers" : "Format: Buy It Now";
  const extras = [way.reserve && `reserve $${way.reserve}`, way.buyNow && `Buy It Now $${way.buyNow}`];
  return [`Format: Auction, ${way.days} ${way.days === 1 ? "day" : "days"}`, ...extras].filter(Boolean).join(", ");
}
