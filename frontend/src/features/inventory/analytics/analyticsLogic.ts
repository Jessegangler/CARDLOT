/** Inventory analytics, worked out from the cards and their sales. Pure functions, whole cents. */

import type { Missing } from "../../performance/missingData";
import type { Sale } from "../../performance/performanceApi";
import { metricOf } from "../../performance/salesLogic";
import type { CardRow } from "../cards/cardsApi";
import { daysInStock } from "../cards/cardTableLogic";

/** How far back "at the recent pace" looks. */
export const PACE_DAYS = 90;
const OLD_DAYS = 90;
const LOTS_SHOWN = 8;
const TOP_UNLISTED = 6;

const IN_STOCK = new Set(["hold", "listed", "at_grader", "with_seller"]);
/** Someone else's cards are here to be sold, but they aren't our stock. */
export const inStock = (cards: CardRow[]) =>
  cards.filter((card) => IN_STOCK.has(card.status) && card.consignment?.direction !== "in");

/** A bulk group is one row that holds many cards. */
export const countCards = (cards: CardRow[]) => cards.reduce((total, card) => total + card.group_count, 0);
export const costOf = (cards: CardRow[]) => cards.reduce((total, card) => total + card.cost_cents, 0);
const costEach = (card: CardRow) => card.cost_cents / card.group_count;

export function percent(part: number, whole: number): number | null {
  return whole ? Math.round((100 * part) / whole) : null;
}

/** Listed cards with a price: what they cost and what they are listed for. */
export function askingPrices(stock: CardRow[]) {
  const listed = stock.filter((card) => card.status === "listed");
  const priced = listed.filter((card) => card.listed_price_cents !== null);
  return {
    listed: countCards(listed),
    unpriced: countCards(listed) - countCards(priced),
    askingCents: priced.reduce((total, card) => total + (card.listed_price_cents ?? 0), 0),
    costCents: costOf(priced),
  };
}

/** The average days since purchase, over the cards that have a purchase date. */
export function averageAge(stock: CardRow[]): number | null {
  const dated = stock.filter((card) => card.purchase_date);
  const days = dated.reduce((total, card) => total + (daysInStock(card) ?? 0) * card.group_count, 0);
  return dated.length ? Math.round(days / countCards(dated)) : null;
}

/** How many days the stock lasts if cards keep selling as they did in the last 90 days. */
export function daysOfStock(stock: CardRow[], recentSales: Sale[]): number | null {
  return recentSales.length ? Math.round((countCards(stock) * PACE_DAYS) / recentSales.length) : null;
}

export interface Bar {
  label: string;
  cards: number;
  costCents: number;
}

function bar(label: string, cards: CardRow[]): Bar {
  return { label, cards: countCards(cards), costCents: costOf(cards) };
}

/** Cost in stock by lot or sport, highest first, with the small ones added up at the end. */
export function moneyBy(stock: CardRow[], field: "lot" | "sport"): Bar[] {
  const groups = new Map<string, CardRow[]>();
  for (const card of stock) groups.set(card[field], [...(groups.get(card[field]) ?? []), card]);
  const bars = [...groups].map(([name, cards]) => bar(name || `No ${field} filled in`, cards));
  bars.sort((a, b) => b.costCents - a.costCents);
  if (bars.length <= LOTS_SHOWN) return bars;
  const rest = bars.slice(LOTS_SHOWN - 1);
  const other = {
    label: `${rest.length} others`,
    cards: rest.reduce((total, row) => total + row.cards, 0),
    costCents: rest.reduce((total, row) => total + row.costCents, 0),
  };
  return [...bars.slice(0, LOTS_SHOWN - 1), other];
}

const AGES = [
  { label: "0–30 days", upTo: 30 },
  { label: "31–90 days", upTo: OLD_DAYS },
  { label: "91–180 days", upTo: 180 },
  { label: "Over 180 days", upTo: Infinity },
];

export function moneyByAge(stock: CardRow[]): Bar[] {
  const ageOf = (card: CardRow) => {
    const days = daysInStock(card);
    return days === null ? null : AGES.find((age) => days <= age.upTo)?.label;
  };
  const undated = stock.filter((card) => ageOf(card) === null);
  const bars = AGES.map(({ label }) =>
    bar(
      label,
      stock.filter((card) => ageOf(card) === label),
    ),
  );
  return undated.length ? [...bars, bar("No purchase date", undated)] : bars;
}

export function olderThan90(stock: CardRow[]): Bar {
  return bar(
    "",
    stock.filter((card) => (daysInStock(card) ?? 0) > OLD_DAYS),
  );
}

const BANDS = [
  { label: "Under $5", from: 0, to: 500 },
  { label: "$5 to $20", from: 500, to: 2000 },
  { label: "$20 to $70", from: 2000, to: 7000 },
  { label: "$70 and up", from: 7000, to: Infinity },
];

export interface BandRow extends Bar {
  sold: number;
  /** Sold ÷ (sold + still here). */
  soldPercent: number | null;
  daysToSell: number | null;
  profitPerCardCents: number | null;
}

/** What each price we pay does: how much sells, how fast and for how much profit. */
export function priceBands(stock: CardRow[], sales: Sale[]): BandRow[] {
  return BANDS.map(({ label, from, to }) => {
    const cards = stock.filter((card) => costEach(card) >= from && costEach(card) < to);
    const sold = sales.filter((sale) => sale.cost_cents >= from && sale.cost_cents < to);
    const row = bar(label, cards);
    return {
      ...row,
      sold: sold.length,
      soldPercent: percent(sold.length, sold.length + row.cards),
      daysToSell: metricOf(sold, "days", 0),
      profitPerCardCents: metricOf(sold, "average", 0),
    };
  });
}

/** The cards on Hold that cost the most: money that nobody can buy yet. */
export function biggestUnlisted(stock: CardRow[]): CardRow[] {
  const held = stock.filter((card) => card.status === "hold");
  return held.sort((a, b) => b.cost_cents - a.cost_cents).slice(0, TOP_UNLISTED);
}

export interface FilledIn {
  label: string;
  filled: number;
  of: number;
  /** What the blank ones hold back. */
  use: string;
}

/** How much of the information is there, over the cards in stock. */
export function filledIn(stock: CardRow[]): FilledIn[] {
  const listed = stock.filter((card) => card.status === "listed");
  const row = (label: string, cards: CardRow[], has: (card: CardRow) => boolean, use: string) => ({
    label,
    filled: cards.filter(has).length,
    of: cards.length,
    use,
  });
  return [
    row("Sport", stock, (card) => card.sport !== "", "splits by sport"),
    row("Lot", stock, (card) => card.lot !== "", "the lot tracker"),
    row("Purchase date", stock, (card) => card.purchase_date !== null, "age and days to sell"),
    row("Assigned to", stock, (card) => card.assigned_to !== "", "where a card will be sold"),
    row("Listed price", listed, (card) => card.listed_price_cents !== null, "asking prices"),
  ];
}

export const NO_SPORTS: Missing = {
  short: "Stock by sport requires a sport on the cards",
  how:
    "None of these cards has a sport: the sheet’s Sport column is blank, and importing the sheet again does not fill " +
    "it in. Set it on Card details in the inventory database.",
};

/** What the inventory sheet has no column for, and where it has to come from. */
export const NOT_IN_THE_SHEET: Missing[] = [
  {
    short: "Market value requires the eBay hookup",
    how:
      "What a card is worth today comes from recent eBay sales. Until eBay is connected, this page compares your cost " +
      "with your own asking prices.",
  },
  {
    short: "Top players and sets require a player and set for each card",
    how:
      "The sheet has them only inside the card title. They need their own columns in the sheet, or have to be read out " +
      "of the titles. For now, search for a name in the inventory database.",
  },
  {
    short: "Graded against raw requires grades",
    how: "The sheet has no grade column. Cards sent in with “Grading” in the inventory database show as At grader.",
  },
];
