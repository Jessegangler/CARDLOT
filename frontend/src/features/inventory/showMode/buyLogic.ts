/**
 * What we buy from one person at a show (#233): the cards, one price for all of them, and how we pay. A card without a
 * price of its own shares the rest evenly, as services/show_prices.py does when it books the buy. Pure functions.
 */

import {
  PAYMENT_LABELS,
  parseDollarsToCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { checkPrices, type CheckedPrices } from "./saleLogic";
import type { BuyIn } from "./showModeApi";
import { newClientId, SHOW_PAYMENT_LABELS, type OpenShow, type ShowBuy } from "./showModeLogic";

export const BUY_PAYMENT_LABELS: Record<PaymentMethod, string> = {
  ...SHOW_PAYMENT_LABELS,
  bank: PAYMENT_LABELS.bank,
  partner_personal: PAYMENT_LABELS.partner_personal,
};

export interface BuyCard {
  title: string;
  /** What we paid for this one, as typed. Empty: it shares what is left of the total. */
  price: string;
}

/** The buy being typed. */
export interface BuyDraft {
  /** Made here, so sending the buy twice books it once. */
  id: string;
  vendor: string;
  cards: BuyCard[];
  total: string;
  payment: PaymentMethod;
  partner: PartnerName;
  personalChoice: PersonalPaymentChoice;
}

/** The vendor stays after a buy, ready for the next cards from the same table. */
export function emptyBuy(vendor = ""): BuyDraft {
  return {
    id: newClientId(),
    vendor,
    cards: [{ title: "", price: "" }],
    total: "",
    payment: "show_cash",
    partner: "lucas",
    personalChoice: null,
  };
}

/** The rows with something in them. The last one is often still empty. */
const filledIn = (draft: BuyDraft) => draft.cards.filter((card) => card.title.trim() || card.price.trim());

/** Is there more in it than who we bought from last? */
export function isTyped(draft: BuyDraft): boolean {
  return filledIn(draft).length > 0 || draft.total.trim() !== "";
}

/** The shares are those of the rows that are filled in, in order. */
export function checkBuy(draft: BuyDraft): CheckedPrices {
  const cards = filledIn(draft);
  const prices = checkPrices(
    draft.total,
    cards.map((card) => ({ price: card.price, weight: 1 })),
    "Type what we pay.",
  );
  const missing = !draft.vendor.trim()
    ? "Say who we're buying from."
    : cards.some((card) => !card.title.trim())
      ? "Every card needs a title."
      : draft.payment === "partner_personal" && !draft.personalChoice
        ? "Pick pay back, or add to capital."
        : "";
  return { ...prices, problem: prices.problem || missing };
}

export function buyToSend(draft: BuyDraft, vendor: string, lot: string): BuyIn {
  const personal = draft.payment === "partner_personal";
  return {
    client_id: draft.id,
    vendor,
    total_cents: checkBuy(draft).totalCents,
    cards: filledIn(draft).map((card) => ({
      description: card.title.trim(),
      price_cents: card.price.trim() ? parseDollarsToCents(card.price) : null,
    })),
    payment: {
      method: draft.payment,
      partner: personal ? draft.partner : null,
      personal_choice: personal ? draft.personalChoice : null,
    },
    lot,
  };
}

/** This show's buys from the vendor, however the name was capitalised. */
export function buysFrom(show: OpenShow, vendor: string): ShowBuy[] {
  const name = vendor.trim().toLowerCase();
  return show.buys.filter((buy) => buy.vendor.toLowerCase() === name);
}

const STORAGE_KEY = "cardlot_show_buy";

/** Keeps what is typed, so a refresh in the middle loses nothing. */
export function keepBuy(showId: number, draft: BuyDraft): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ showId, draft }));
  } catch {
    // Storage blocked: it is still on the screen.
  }
}

export function keptBuy(showId: number): BuyDraft {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { showId: number; draft: BuyDraft } | null;
    if (kept?.showId === showId && Array.isArray(kept.draft?.cards)) return kept.draft;
  } catch {
    // Storage blocked or holding junk.
  }
  return emptyBuy();
}
