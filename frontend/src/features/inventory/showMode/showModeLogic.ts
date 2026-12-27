/**
 * Show mode rules (flowchart B1 C buying at a show, B4 B selling at a show). The open show is on the server, so any
 * device can pick it up. Each buy and each sale is booked straight away. The sales tax
 * is what the server says it is where the show is. Pure functions in whole cents.
 */

import type { TaxRule } from "../../../lib/salesTax";
import { type AccountPayment } from "../../../lib/moneyAccounts";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";
import type { ShowIn } from "./showModeApi";

type NamedShowPayment = "show_cash" | "venmo" | "paypal" | "zelle";
export type ShowPayment = NamedShowPayment | AccountPayment;

export const SHOW_PAYMENT_LABELS: Record<NamedShowPayment, string> = {
  show_cash: "Cash",
  venmo: "Venmo",
  paypal: "PayPal",
  zelle: "Zelle",
};

export interface ShowSaleLine {
  /** Null for cards from the low-value pile, which also stands for any card that isn't in CARDLOT. */
  card_id: number | null;
  /** The pile's, when it has a name. */
  pile_id?: number | null;
  serial: string;
  description: string;
  count: number;
  /** Without the sales tax. */
  price_cents: number;
  /** It was Listed when it was sold, so it may still be on eBay. */
  was_listed: boolean;
  /** What the buyer paid for this one, when the seller set it. */
  paid_cents: number | null;
}

/** What a sale, buy or trade was before someone changed it. */
export interface Change {
  at: string;
  by: string;
  was: string;
}

export interface ShowSale {
  /** Made on the device, so sending the sale twice logs it once. */
  client_id: string;
  at: string;
  /** "" unless someone typed it. */
  buyer: string;
  changes: Change[];
  payment_method: ShowPayment;
  /** What the buyer handed over, the tax included. */
  total_cents: number;
  tax_cents: number;
  /** What the card reader or app kept (#493), or null. */
  fee_cents?: number | null;
  lines: ShowSaleLine[];
}

/** Everything bought from one person, for one price. In a trade, that is the cash we paid on top, if we did. */
export interface ShowBuy {
  client_id: string;
  at: string;
  changes: Change[];
  /** Small cards for the low-value pile, by count. Then there are no `cards`. */
  pile_count: number;
  /** Who paid when a partner did, and whether to pay them back; "" otherwise. */
  partner: PartnerName | "";
  personal_choice: NonNullable<PersonalPaymentChoice> | "";
  /** The card's title, or "3 cards". */
  description: string;
  price_cents: number;
  /** The cash they paid us in a trade. */
  received_cents: number;
  payment_method: PaymentMethod;
  entry_id: number;
  vendor: string;
  cards: { card_id: number; description: string; price_cents: number }[];
  /** Our cards, when it was a trade. */
  cards_out: { card_id: number; serial: string; description: string; was_listed: boolean; credit_cents: number }[];
  /** The lot the card is in: one for everything bought from a vendor at this show. */
  lot: string;
}

/** A sale, buy or trade that someone is still typing, on any device. `content` is that screen's own draft. */
export interface UnfinishedEntry {
  client_id: string;
  kind: "sale" | "buy" | "trade";
  content: Record<string, unknown>;
  by: string;
  device_id: string;
  /** "phone", "tablet" or "computer". */
  device: string;
}

export type EventState = "planned" | "open" | "done";

export interface OpenShow {
  id: number;
  client_id: string;
  closed: boolean;
  /** Planned ones are made ahead of time and have no cash box yet. */
  state: EventState;
  name: string;
  show_date: string;
  place: string;
  /** Cash in the box when the show opened (already moved to 1280 Cash-on-Hand). */
  start_cash_cents: number;
  /** False on a shopping trip: no cash is counted. */
  has_cash_box: boolean;
  /** The lot for what we buy here, unless someone types another one: the event's name. */
  lot: string;
  /** What should be in the box now: start + cash sales and cash from trades - cash we paid. */
  /** Left out, like the cash counted and the buys, for someone who may not see costs (#582). */
  expected_cash_cents?: number;
  /** Only once it is closed. */
  counted_cash_cents?: number | null;
  sales: ShowSale[];
  buys?: ShowBuy[];
  drafts: UnfinishedEntry[];
  /** Where the show is, for the sales tax. Empty: the business's own state, and the state's usual rate. */
  tax_state: string;
  tax_place: string;
  /** What that means on the day of the show (#431). It stays on this device, so selling works offline. */
  tax: TaxRule;
}

export interface ShowTotals {
  sales: number;
  /** What the buyers handed over, tax included. */
  soldCents: number;
  /** The same, by way of paying: only the ones that were used, cash first. */
  paid: { payment: ShowPayment; cents: number }[];
  taxCents: number;
  /** On buys, however it was paid. A trade has its own numbers. */
  spentCents: number;
  /** The same, by way of paying. */
  spent: { payment: PaymentMethod; cents: number }[];
  /** Cards, counting everything from the low-value pile. */
  cardsSold: number;
  cardsBought: number;
  tradedAway: number;
  tradedIn: number;
  /** What we paid on top in trades. */
  tradeCashCents: number;
  /** What they paid us on top in trades. */
  tradeCashInCents: number;
}

export function showTotals(show: OpenShow): ShowTotals {
  const total = (sales: ShowSale[]) => sales.reduce((sum, sale) => sum + sale.total_cents, 0);
  const named = Object.keys(SHOW_PAYMENT_LABELS) as ShowPayment[];
  const payments = [...new Set([...named, ...show.sales.map((sale) => sale.payment_method)])];
  const everyBuy = show.buys ?? [];
  const trades = everyBuy.filter((buy) => buy.cards_out.length > 0);
  const buys = everyBuy.filter((buy) => buy.cards_out.length === 0);
  const price = (some: ShowBuy[]) => some.reduce((sum, buy) => sum + buy.price_cents, 0);
  const cards = (some: ShowBuy[]) => some.reduce((sum, buy) => sum + (buy.pile_count || buy.cards.length), 0);
  return {
    sales: show.sales.length,
    soldCents: total(show.sales),
    paid: payments
      .map((payment) => ({ payment, cents: total(show.sales.filter((sale) => sale.payment_method === payment)) }))
      .filter(({ cents }) => cents > 0),
    taxCents: show.sales.reduce((sum, sale) => sum + sale.tax_cents, 0),
    spentCents: price(buys),
    spent: [...new Set(buys.map((buy) => buy.payment_method))].map((payment) => ({
      payment,
      cents: price(buys.filter((buy) => buy.payment_method === payment)),
    })),
    cardsSold: show.sales.flatMap((sale) => sale.lines).reduce((sum, line) => sum + line.count, 0),
    cardsBought: cards(buys),
    tradedAway: trades.reduce((sum, trade) => sum + trade.cards_out.length, 0),
    tradedIn: cards(trades),
    tradeCashCents: price(trades),
    tradeCashInCents: trades.reduce((sum, trade) => sum + trade.received_cents, 0),
  };
}

/** Did the server save what was sent with this id? */
export function hasSaved(show: OpenShow, clientId: string): boolean {
  return [show, ...show.sales, ...(show.buys ?? [])].some((one) => one.client_id === clientId);
}

/** An id the server hasn't seen. `crypto.randomUUID` is missing on a phone that opens CARDLOT without https. */
export function newClientId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What a sale, buy or trade put in the box, or below zero, took out of it. */
export function cashInBox(entry: ShowSale | ShowBuy): number {
  if ("lines" in entry) return entry.payment_method === "show_cash" ? entry.total_cents : 0;
  if (entry.cards_out.length > 0) return entry.received_cents - entry.price_cents;
  return entry.payment_method === "show_cash" ? -entry.price_cents : 0;
}

const STORAGE_KEY = "cardlot_open_show";

/** The show as CARDLOT kept it in the browser before it was on the server. */
interface BrowserShow {
  name: string;
  date: string;
  startCashCents: number;
  sales: { cardId: number; priceCents: number; payment: ShowPayment }[];
  buys: { description: string; priceCents: number; entryId: number; vendor?: string; cardId?: number }[];
  /** Added the first time it is sent, so sending it again opens it once. */
  clientId?: string;
}

/** A show still open in this browser, ready to send to the server, or null. */
export function browserShow(): ShowIn | null {
  try {
    const show = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as BrowserShow | null;
    if (!show || !Array.isArray(show.sales) || !Array.isArray(show.buys)) return null;
    const clientId = show.clientId ?? newClientId();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...show, clientId }));
    return {
      client_id: clientId,
      name: show.name,
      show_date: show.date,
      start_cash_cents: show.startCashCents,
      sales: show.sales.map(({ cardId, priceCents, payment }, index) => ({
        client_id: `${clientId}-sale-${index}`,
        payment_method: payment,
        cards: [{ card_id: cardId, price_cents: priceCents }],
      })),
      buys: show.buys.map(({ description, priceCents, entryId, vendor, cardId }, index) => ({
        client_id: `${clientId}-buy-${index}`,
        description,
        price_cents: priceCents,
        entry_id: entryId,
        vendor: vendor ?? "",
        card_id: cardId ?? null,
      })),
    };
  } catch {
    // Storage blocked or holding junk: no show.
    return null;
  }
}

export function forgetBrowserShow(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: there was nothing to forget.
  }
}
