/** What Sabo says about a card, and what still stands in the way of listing it. Pure functions. */

import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { NO_CHOICES, NO_FILTERS } from "../cards/cardTableLogic";
import type { CardFilters, CardRow, FilterChoices } from "../cards/cardsApi";
import type { CheckResults, Condition, EbayStatus, ListingPreview, PriceCheck, SourceState } from "./saboSellerApi";

/** How many cards Sabo checks at the press of the button. */
export const BATCH_SIZE = 30;
/** The most cards one price check takes (MAX_CARDS_PER_CHECK in backend/cardlot/services/price_check.py). */
export const MOST_CARDS_PER_CHECK = 50;
const EBAY = "eBay";
export const LOWEST_EBAY_PRICE_CENTS = 99;

/** The assistant opens on the cards assigned to eBay. */
export const EBAY_CARDS: CardFilters = { ...NO_FILTERS, assigned_to: [EBAY] };

/** eBay is always offered, also before any card is assigned to it. */
export function withEbay(choices: FilterChoices | null): FilterChoices {
  const known = choices ?? NO_CHOICES;
  return { ...known, assigned_to: [...new Set([...known.assigned_to, EBAY])] };
}

export const CONDITIONS: { value: Condition; label: string }[] = [
  { value: "near_mint_or_better", label: "Near mint or better" },
  { value: "excellent", label: "Excellent" },
  { value: "very_good", label: "Very good" },
  { value: "poor", label: "Poor" },
];

/** Sabo's advice for one card, in a sentence. Only from our own sales away from eBay (#265). */
export function advice(check: PriceCheck): string {
  if (check.market_cents === null || check.paid_percent_less === null) {
    return check.title_too_vague
      ? "The title needs a year and a name before I can match it to a sale."
      : "I have no sale to go by. What do you want to ask for it? See this card on eBay to decide.";
  }
  const where = check.own_sale ? ` ${check.own_sale.where}` : "";
  const goesFor = `We sold it for ${formatCents(check.market_cents)}${where}`;
  const paid =
    check.paid_percent_less >= 0
      ? `we paid ${check.paid_percent_less}% less`
      : `we paid ${-check.paid_percent_less}% more`;
  return check.sell ? `Sell it! ${goesFor} and ${paid}.` : `Hold on to it. ${goesFor} and ${paid}.`;
}

/** Cards to sell first, the biggest gap on top; then the ones to hold, then the ones without a price. */
export function bestFirst(cards: CardRow[], checks: Map<number, PriceCheck>): CardRow[] {
  const rank = (card: CardRow) => checks.get(card.id)?.paid_percent_less ?? Number.NEGATIVE_INFINITY;
  return [...cards].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)));
}

const SOURCE_NOTES: Record<SourceState, ((source: string) => string) | null> = {
  ready: null,
  not_connected: null, // the eBay set-up box says it already
  not_approved: (source) => `eBay has not approved CARDLOT for ${source} yet.`,
  failed: (source) => `eBay did not answer for some of the ${source}.`,
  not_used: null,
};

/** What to know about the sources behind these prices. */
export function sourceNotes(results: CheckResults): string[] {
  const notes = [
    SOURCE_NOTES[results.sold_state]?.("sold prices"),
    SOURCE_NOTES[results.listed_state]?.("prices of cards listed now"),
  ].filter((note) => note !== undefined);
  if (results.sold_state === "not_used") {
    notes.push(
      "I don't use eBay's prices to suggest one: eBay's rules don't allow it. I go by our own sales on Whatnot, by DM " +
        "and in person. Look at eBay's pages yourself to decide.",
    );
  }
  return results.error ? [...notes, results.error] : notes;
}

/** Why the List button is off, or "" when the card can go. */
export function listingBlock(check: PriceCheck, status: EbayStatus | null, price: string): string {
  if (!status?.ready_to_list) return "Connect eBay first.";
  if (!check.photos.includes("front")) return "Add a front photo.";
  const cents = parseDollarsToCents(price);
  if (cents === null || cents < LOWEST_EBAY_PRICE_CENTS) return "Enter a price of $0.99 or more.";
  return "";
}

const MOST_TOGETHER = { lot: 50, choices: 30 };

/** Why several cards can't go up in one listing yet, or "". The server has the last word (ebay_several.py). */
export function severalBlock(kind: "lot" | "choices", count: number, title: string, prices: string[]): string {
  const most = MOST_TOGETHER[kind];
  if (count < 2 || count > most) return `Pick 2 to ${most} cards.`;
  if (!title.trim()) return "Give the listing a title.";
  const cents = prices.map(parseDollarsToCents);
  if (cents.some((price) => price === null || price < LOWEST_EBAY_PRICE_CENTS)) {
    return kind === "lot" ? "Enter a price of $0.99 or more." : "Each card needs a price of $0.99 or more.";
  }
  return "";
}

/** The listing in words, to copy into eBay's own form. The serial goes in Custom label, so the payout finds the card. */
export function textToCopy(
  serial: string,
  preview: ListingPreview,
  conditionLabel: string,
  priceCents: number | null,
  format: string,
): string {
  const grade = [`${preview.grader} ${preview.grade}`.trim(), preview.cert_number && `cert ${preview.cert_number}`];
  return [
    `Title: ${preview.title}`,
    `Custom label (SKU): ${serial}`,
    priceCents === null ? "" : `Price: ${formatCents(priceCents)}`,
    format,
    preview.graded ? `Grade: ${grade.filter(Boolean).join(", ")}` : `Condition: ${conditionLabel}`,
    ...Object.entries(preview.details).map(([name, value]) => `${name}: ${value}`),
  ]
    .filter(Boolean)
    .join("\n");
}

/** "PSA 9" in the title: eBay then wants the grade, not a condition. Same graders as the server's card_match.py. */
export function isGraded(title: string): boolean {
  return /\b(PSA|BGS|BVG|SGC|CGC|CSG|TAG|HGA)[\s-]*(10|[1-9](\.5)?)(?![\d.])/i.test(title);
}
