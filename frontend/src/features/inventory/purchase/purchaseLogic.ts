/**
 * Rules for the New Purchase screen (flowchart page B1, section A).
 *
 * Pure functions with no React, so the rules can be tested on their own. The backend will repeat these checks
 * when the purchase is posted (the server is the one that decides); this file lets the screen show the same
 * result before Save, so nobody finds out about a mistake only after pressing it.
 *
 * Money is whole cents everywhere in this file.
 */

import type { CardKind } from "../cards/kinds";
import { usesChannel } from "../../../lib/features";
import { accountsToPayWith, paymentName, type AccountPayment } from "../../../lib/moneyAccounts";
import { allOwners, isWorker, OwnerWord } from "../../../lib/owners";
import type { CardFacts } from "../cards/cardFacts";

/** The values the backend accepts (backend/cardlot/services/accounts.py, `PaymentMethod`). Zelle lands in the bank. */
type NamedPayment = "bank" | "show_cash" | "paypal" | "venmo" | "zelle" | "partner_personal";
export type PaymentMethod = NamedPayment | AccountPayment;
/** The key of an owner (lib/owners.ts). */
export type PartnerName = string;
/** When a partner paid personally, pick each time (B1 A). `null` means not picked yet, which blocks Save. */
export type PersonalPaymentChoice = "pay_back" | "add_to_capital" | null;

/** The account each payment method is paid from, as the flowchart names them (B1 A, "App posts the purchase"). */
export const PAYMENT_ACCOUNTS: Record<NamedPayment, string> = {
  bank: "Business bank account",
  show_cash: "1280 Cash-on-Hand",
  paypal: "PayPal",
  venmo: "Venmo",
  zelle: "Business bank account",
  partner_personal: "2220 Due to Member",
};

export const PAYMENT_LABELS: Record<NamedPayment, string> = {
  bank: "Business debit",
  show_cash: "Cash",
  paypal: "PayPal",
  venmo: "Venmo business",
  zelle: "Zelle",
  get partner_personal() {
    return `${OwnerWord()} paid personally`;
  },
};

/** What a form says while nobody picked what happens with an owner's own money. */
export const pickPersonalChoice = (): string => `${OwnerWord()} paid personally: pick pay back or add to capital.`;

/** Every way to pay for something, with its words, in the order the forms list them. */
export const waysToPay = (): [PaymentMethod, string][] =>
  [...(Object.keys(PAYMENT_LABELS) as NamedPayment[]), ...accountsToPayWith()].map((payment) => [
    payment,
    paymentName(payment, PAYMENT_LABELS),
  ]);

export const ACCOUNT_CARD_INVENTORY = "1290 Card Inventory";
export const ACCOUNT_SHIPPING = "5300 Shipping and Postage";
export const ACCOUNT_SALES_TAX_PAID = "6391 Sales Tax Paid on Purchase";

export interface PurchaseCardInput {
  /** Card name as it will appear on the journal line and in inventory, e.g. "2025 Topps Chrome - Jackson Holliday". */
  description: string;
  /** Price paid for this card, as typed ("$6.00" or "6"). For a group row in a bulk lot, the total for the group. */
  price: string;
  /**
   * Bulk lots only (B1 B): how many cheap similar cards this row holds, as typed. Empty means one card.
   * Cost per card is the group total divided by the count. The lot is never split equally across every card.
   */
  count?: string;
  sport?: string;
  assignedTo?: string;
  /** Everything else the add-inventory forms ask about a card. */
  details?: PurchaseCardDetails;
}

/** In the server's names and units (`NewCardIn` in backend/cardlot/routes/events.py). */
export interface PurchaseCardDetails extends CardFacts {
  /** Left out: a sports card. */
  kind?: CardKind;
  location: string;
  listed_price_cents: number | null;
  /** Set for a card that is already up for sale: it comes in as Listed instead of Hold. */
  listed_date: string | null;
}

/** Where the cards were bought (`Channel` in the backend), for the purchases summary on Performance. */
export const PURCHASE_CHANNELS = {
  none: "Not sure / other",
  ebay: "eBay",
  whatnot: "Whatnot",
  in_person: "In person (show, shop)",
  direct: "Direct (DM, social media)",
};
export type PurchaseChannel = keyof typeof PURCHASE_CHANNELS;

/** The ones to pick from: what the business uses, and the one already chosen. */
export const purchaseChannels = (chosen: string): [string, string][] =>
  Object.entries(PURCHASE_CHANNELS).filter(([key]) => key === chosen || usesChannel(key));

export interface PurchaseInput {
  cards: PurchaseCardInput[];
  /** The card total printed on the receipt. The card prices must add up to this (B1 A, "Check, then save"). */
  receiptCardTotal: string;
  shippingPaid: string;
  salesTaxPaid: string;
  payment: PaymentMethod;
  /** Which partner paid. Only used when `payment` is "partner_personal". */
  partner: PartnerName;
  /** Only used when `payment` is "partner_personal". */
  personalChoice: PersonalPaymentChoice;
  /** Does this vendor accept our resale certificate? Recorded on the vendor contact. */
  vendorAcceptsResaleCertificate: boolean;
}

export interface JournalLinePreview {
  account: string;
  /** What the line is for, e.g. the card name. */
  memo: string;
  debitCents: number;
  creditCents: number;
}

export interface PurchasePreview {
  lines: JournalLinePreview[];
  totalPaidCents: number;
  cardsTotalCents: number;
  /** Reasons Save is blocked. Empty when the purchase can be saved. */
  problems: string[];
  /** Things worth a second look that do not block Save. */
  warnings: string[];
  canSave: boolean;
}

/**
 * Turns what a person typed into whole cents.
 * Empty text counts as zero. Anything that is not a plain dollar amount returns null.
 */
export function parseDollarsToCents(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "");
  if (cleaned === "") return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [dollars, cents = ""] = cleaned.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}

/** Reads a group count. Empty means one card. Anything that is not a whole number of 1 or more returns null. */
export function parseCount(text: string | undefined): number | null {
  const cleaned = (text ?? "").trim();
  if (cleaned === "") return 1;
  if (!/^\d+$/.test(cleaned)) return null;
  const count = Number(cleaned);
  return count >= 1 ? count : null;
}

export function formatCents(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const remainder = String(cents % 100).padStart(2, "0");
  return `$${dollars.toLocaleString("en-US")}.${remainder}`;
}

/** The account that is credited for the money paid out. A partner's own payment is either owed back or capital. */
export function creditAccount(input: Pick<PurchaseInput, "payment" | "partner" | "personalChoice">): string {
  if (input.payment === "partner_personal" && input.personalChoice === "add_to_capital") {
    return allOwners().find((owner) => owner.key === input.partner)?.capital_account ?? "Capital Account";
  }
  if (input.payment === "partner_personal" && isWorker(input.partner)) return "2000 Accounts Payable";
  return paymentName(input.payment, PAYMENT_ACCOUNTS);
}

/** Cost per card in a group, shown to the cent. "about" when the total does not divide evenly. */
function costPerCard(groupCents: number, count: number): string {
  const each = formatCents(Math.round(groupCents / count));
  return groupCents % count === 0 ? each : `about ${each}`;
}

/** Works out the journal entry the app will post and every reason Save should be blocked. */
export function buildPurchasePreview(input: PurchaseInput): PurchasePreview {
  const problems: string[] = [];
  const warnings: string[] = [];
  const lines: JournalLinePreview[] = [];

  const shippingCents = parseDollarsToCents(input.shippingPaid);
  const salesTaxCents = parseDollarsToCents(input.salesTaxPaid);
  const receiptCardTotalCents = parseDollarsToCents(input.receiptCardTotal);
  if (shippingCents === null) problems.push("Shipping paid is not a dollar amount.");
  if (salesTaxCents === null) problems.push("Sales tax paid is not a dollar amount.");
  if (receiptCardTotalCents === null) problems.push("The receipt card total is not a dollar amount.");

  let cardsTotalCents = 0;
  if (input.cards.length === 0) problems.push("Add at least one card.");
  input.cards.forEach((card, index) => {
    const position = `Card ${index + 1}`;
    const priceCents = parseDollarsToCents(card.price);
    const count = parseCount(card.count);
    if (card.description.trim() === "") problems.push(`${position} needs a name.`);
    if (count === null) problems.push(`${position} needs a count of 1 or more.`);
    if (priceCents === null || priceCents <= 0) {
      problems.push(`${position} needs a price paid.`);
      return;
    }
    cardsTotalCents += priceCents;
    const name = card.description.trim() || position;
    lines.push({
      account: ACCOUNT_CARD_INVENTORY,
      memo: count && count > 1 ? `${name} (group of ${count}, ${costPerCard(priceCents, count)} each)` : name,
      debitCents: priceCents,
      creditCents: 0,
    });
  });

  if (receiptCardTotalCents !== null && cardsTotalCents !== receiptCardTotalCents) {
    problems.push(
      `Card prices add up to ${formatCents(cardsTotalCents)} but the receipt says ${formatCents(receiptCardTotalCents)}.`,
    );
  }

  if (shippingCents) {
    lines.push({ account: ACCOUNT_SHIPPING, memo: "Shipping paid", debitCents: shippingCents, creditCents: 0 });
  }
  if (salesTaxCents) {
    lines.push({
      account: ACCOUNT_SALES_TAX_PAID,
      memo: "Sales tax paid",
      debitCents: salesTaxCents,
      creditCents: 0,
    });
    if (input.vendorAcceptsResaleCertificate) {
      warnings.push("This vendor accepts our resale certificate. Ask for the sales tax back.");
    }
  }

  const totalPaidCents = cardsTotalCents + (shippingCents ?? 0) + (salesTaxCents ?? 0);
  lines.push({
    account: creditAccount(input),
    memo: "Paid",
    debitCents: 0,
    creditCents: totalPaidCents,
  });
  if (input.payment === "partner_personal") {
    // The server refuses a partner payment without this choice, even for a draft.
    if (input.personalChoice === null) problems.push(pickPersonalChoice());
    warnings.push(`${OwnerWord()} paid personally. Flagged for the approver.`);
  }

  const canSave = problems.length === 0;
  return { lines, totalPaidCents, cardsTotalCents, problems, warnings, canSave };
}

/** Several cards bought together are a lot. A single card is not. */
export function isLot(cardCount: number): boolean {
  return cardCount > 1;
}

/**
 * The name for a new lot from this vendor: "Schultz Purchase 1", then "Schultz Purchase 2". Lots from before the
 * numbering count as earlier purchases: the vendor's bare name, or with a date as the inventory sheet and older bulk
 * adds have it ("Schultz, Apr 30"). The name is spelled the way it was the first time.
 */
export function nextLotName(vendor: string, lots: string[]): string {
  let name = vendor.trim();
  const wanted = name.toLowerCase();
  let earlier = 0;
  let highest = 0;
  for (const lot of lots) {
    const [, lotVendor, number] = /^(.*?)(?: Purchase (\d+)|, [A-Z][a-z]{2} \d{1,2})?$/.exec(lot.trim()) ?? [];
    if (lotVendor?.toLowerCase() !== wanted) continue;
    if (earlier === 0) name = lotVendor;
    earlier += 1;
    highest = Math.max(highest, Number(number ?? 0));
  }
  return `${name} Purchase ${Math.max(earlier, highest) + 1}`;
}

/** How many cards the rows hold, counting every card in a group. */
export function countCards(cards: PurchaseCardInput[]): number {
  return cards.reduce((total, card) => total + (parseCount(card.count) ?? 1), 0);
}
