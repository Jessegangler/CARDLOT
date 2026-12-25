/**
 * What we buy from one person at a show (#233): the cards, one price for all of them, and how we pay. A card without a
 * price of its own shares the rest evenly, as services/show_prices.py does when it books the buy. Pure functions.
 */

import { firstPick } from "../../../lib/owners";
import {
  PAYMENT_LABELS,
  parseDollarsToCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { parseCards } from "../lowValue/lowValueLogic";
import { checkPrices, splitByWeight, typedPrice, type CheckedPrices } from "./saleLogic";
import type { BuyIn } from "./showModeApi";
import { newClientId, SHOW_PAYMENT_LABELS, type OpenShow, type ShowBuy } from "./showModeLogic";

export const BUY_PAYMENT_LABELS: Record<PaymentMethod, string> = {
  ...SHOW_PAYMENT_LABELS,
  bank: PAYMENT_LABELS.bank,
  get partner_personal() {
    return PAYMENT_LABELS.partner_personal;
  },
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
  /** The lot the cards go in, as typed. Null: nobody touched it, so it is the one from `lotFor`. */
  lot: string | null;
  cards: BuyCard[];
  /** How many small cards for the low-value pile, as typed. A buy of their own, without `cards`. */
  pileCount: string;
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
    lot: null,
    cards: [{ title: "", price: "" }],
    pileCount: "",
    total: "",
    payment: "show_cash",
    partner: firstPick(),
    personalChoice: null,
  };
}

/** The rows with something in them. The last one is often still empty. */
const filledIn = (draft: BuyDraft) => draft.cards.filter((card) => card.title.trim() || card.price.trim());

/** Is there more in it than who we bought from last? */
export function isTyped(draft: BuyDraft): boolean {
  return filledIn(draft).length > 0 || draft.pileCount.trim() !== "" || draft.total.trim() !== "";
}

/** The shares are those of the rows that are filled in, in order. */
export function checkBuy(draft: BuyDraft): CheckedPrices {
  const cards = filledIn(draft);
  if (draft.pileCount.trim()) return checkPileBuy(draft, cards.length > 0);
  const prices = checkPrices(
    draft.total,
    cards.map((card) => ({ price: card.price, weight: 1 })),
    "Type what we pay.",
  );
  const missing = cards.some((card) => !card.title.trim()) ? "Every card needs a title." : "";
  return { ...prices, problem: prices.problem || missing || personalProblem(draft) };
}

function checkPileBuy(draft: BuyDraft, hasCards: boolean): CheckedPrices {
  const totalCents = parseDollarsToCents(draft.total) ?? 0;
  const problem = hasCards
    ? "Book the cards with a title and the ones for the pile as two buys."
    : parseCards(draft.pileCount) === null
      ? "Type how many cards, like 300."
      : totalCents <= 0
        ? "Type what we pay."
        : personalProblem(draft);
  return { totalCents, shares: [], problem };
}

function personalProblem({ payment, personalChoice }: BuyDraft): string {
  return payment === "partner_personal" && !personalChoice ? "Pick pay back, or add to capital." : "";
}

/** Who it was, or "" when nobody typed a name: then the server calls them this (`_person` in services/card_shows.py). */
export function vendorName({ vendor }: ShowBuy): string {
  return vendor.startsWith("Unknown seller at ") ? "" : vendor;
}

/** A buy in the books, ready to correct. Prices that only shared the total are left empty, so they share a new one. */
export function draftOfBuy(buy: ShowBuy): BuyDraft {
  const even = splitByWeight(
    buy.price_cents,
    buy.cards.map(() => 1),
  );
  const shared = buy.cards.every((card, index) => card.price_cents === even[index]);
  return {
    ...emptyBuy(vendorName(buy)),
    lot: buy.lot,
    cards: buy.pile_count
      ? [{ title: "", price: "" }]
      : buy.cards.map((card) => ({ title: card.description, price: shared ? "" : typedPrice(card.price_cents) })),
    pileCount: buy.pile_count ? String(buy.pile_count) : "",
    total: typedPrice(buy.price_cents),
    payment: buy.payment_method,
    ...(buy.partner ? { partner: buy.partner } : {}),
    personalChoice: buy.personal_choice || null,
  };
}

export function buyToSend(draft: BuyDraft, show: OpenShow): BuyIn {
  const personal = draft.payment === "partner_personal";
  return {
    client_id: draft.id,
    vendor: spelledBefore(show, draft.vendor),
    total_cents: checkBuy(draft).totalCents,
    cards: filledIn(draft).map((card) => ({
      description: card.title.trim(),
      price_cents: card.price.trim() ? parseDollarsToCents(card.price) : null,
    })),
    pile_count: draft.pileCount.trim() ? (parseCards(draft.pileCount) ?? 0) : 0,
    payment: {
      method: draft.payment,
      partner: personal ? draft.partner : null,
      personal_choice: personal ? draft.personalChoice : null,
    },
    lot: (draft.lot ?? lotFor(show, draft.vendor)).trim(),
  };
}

/** This show's buys from the vendor, however the name was capitalised. */
function buysFrom(show: OpenShow, vendor: string): ShowBuy[] {
  const name = vendor.trim().toLowerCase();
  return name ? show.buys.filter((buy) => buy.vendor.toLowerCase() === name) : [];
}

/** The vendor's name as it was typed the first time at this show. */
export function spelledBefore(show: OpenShow, vendor: string): string {
  return buysFrom(show, vendor)[0]?.vendor ?? vendor.trim();
}

/** Someone's cards stay together in the lot the earlier ones got. All others go in the event's own lot. */
export function lotFor(show: OpenShow, vendor: string): string {
  return (
    buysFrom(show, vendor)
      .filter((buy) => buy.lot)
      .at(-1)?.lot ?? show.lot
  );
}
