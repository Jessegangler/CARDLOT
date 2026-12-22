/**
 * Show mode rules (flowchart B1 C buying at a show, B4 B selling at a show), for a phone at the table.
 * A show is kept on the phone while it is open, so a closed browser or a dead battery loses nothing. Each buy is
 * booked straight away (paid from show cash). Sales are kept and sent together when the show is closed, with the
 * cash count, as /show-sales wants. Pure functions in whole cents.
 */

export type ShowPayment = "show_cash" | "venmo" | "paypal" | "zelle";

export const SHOW_PAYMENT_LABELS: Record<ShowPayment, string> = {
  show_cash: "Cash",
  venmo: "Venmo",
  paypal: "PayPal",
  zelle: "Zelle",
};

export interface ShowSale {
  cardId: number;
  serial: string;
  description: string;
  priceCents: number;
  /** Michigan sales tax collected on top of the price (B4 C). */
  taxCents: number;
  payment: ShowPayment;
}

export interface ShowBuy {
  description: string;
  priceCents: number;
  /** The draft entry the purchase was booked as. */
  entryId: number;
  /** Missing on buys kept on the phone from before these were recorded. */
  vendor?: string;
  cardId?: number;
  /** The lot the card is in: one for everything bought from a vendor at this show. */
  lot?: string;
}

export interface OpenShow {
  name: string;
  date: string;
  /** Cash in the box when the show opened (already moved to 1280 Cash-on-Hand). */
  startCashCents: number;
  sales: ShowSale[];
  buys: ShowBuy[];
}

/** B4 C: 6% of the card price for a Michigan buyer, rounded half up, the same as the server. */
export function michiganTaxCents(priceCents: number): number {
  return Math.floor((priceCents * 6 + 50) / 100);
}

export interface ShowTotals {
  salesCents: number;
  taxCents: number;
  cashFromSalesCents: number;
  cashSpentCents: number;
  /** What should be in the box now: start + cash sales (with tax) - cash buys. */
  expectedCashCents: number;
}

export function showTotals(show: OpenShow): ShowTotals {
  const salesCents = show.sales.reduce((sum, sale) => sum + sale.priceCents, 0);
  const taxCents = show.sales.reduce((sum, sale) => sum + sale.taxCents, 0);
  const cashFromSalesCents = show.sales
    .filter((sale) => sale.payment === "show_cash")
    .reduce((sum, sale) => sum + sale.priceCents + sale.taxCents, 0);
  const cashSpentCents = show.buys.reduce((sum, buy) => sum + buy.priceCents, 0);
  return {
    salesCents,
    taxCents,
    cashFromSalesCents,
    cashSpentCents,
    expectedCashCents: show.startCashCents + cashFromSalesCents - cashSpentCents,
  };
}

/** A card can be sold once per show. */
export function alreadySold(show: OpenShow, cardId: number): boolean {
  return show.sales.some((sale) => sale.cardId === cardId);
}

const STORAGE_KEY = "cardlot_open_show";

/** The show kept on this phone, or null. Storage can be blocked or hold junk: both mean no show. */
export function loadShow(): OpenShow | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    const show = JSON.parse(text) as OpenShow;
    return Array.isArray(show.sales) && Array.isArray(show.buys) ? show : null;
  } catch {
    return null;
  }
}

export function storeShow(show: OpenShow | null): void {
  try {
    if (show === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(show));
  } catch {
    // Storage blocked: the show still works until the page is closed.
  }
}

/** This show's buys from the vendor, however the name was capitalised. */
export function buysFrom(show: OpenShow, vendor: string): ShowBuy[] {
  const name = vendor.trim().toLowerCase();
  return show.buys.filter((buy) => buy.vendor?.toLowerCase() === name);
}
