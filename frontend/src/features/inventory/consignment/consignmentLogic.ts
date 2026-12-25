/** Consignment rules for the screens (#294). The server works everything out again. Pure functions in whole cents. */

import { dayLabel } from "../../performance/dateRange";
import type { CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { Consignment, ConsignmentPage, Direction, Fee, NewPile, Payment } from "./consignmentApi";

/** As `fee_cents` on the server: never more than the price. */
export function feeCents(fee: Fee, priceCents: number, cards = 1): number {
  if (fee.fee_per_card_cents !== null) return Math.min(fee.fee_per_card_cents * cards, priceCents);
  return Math.floor((priceCents * (fee.fee_basis_points ?? 0) + 5000) / 10_000);
}

export function feeLabel(fee: Fee): string {
  if (fee.fee_per_card_cents !== null) return `${formatCents(fee.fee_per_card_cents)} a card`;
  return `${(fee.fee_basis_points ?? 0) / 100}%`;
}

export type FeeKind = "percent" | "amount";

/** What was typed as the fee, or null when it isn't one. */
export function readFee(kind: FeeKind, typed: string): Fee | null {
  if (!typed.trim()) return null;
  if (kind === "amount") {
    const cents = parseDollarsToCents(typed);
    return cents === null ? null : { fee_basis_points: null, fee_per_card_cents: cents };
  }
  const percent = typed.trim().replace(/\s*%$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(percent) || Number(percent) > 100) return null;
  return { fee_basis_points: Math.round(Number(percent) * 100), fee_per_card_cents: null };
}

/** A pile as it is typed. */
export interface PileBoxes {
  key: string;
  name: string;
  count: string;
  asking: string;
}

/** Null while something is missing or wrong. */
export function newPileOf({ name, count, asking }: PileBoxes): NewPile | null {
  const cards = parseCards(count);
  const cents = asking.trim() ? parseDollarsToCents(asking) : null;
  if (!name.trim() || cards === null || (asking.trim() && !cents)) return null;
  return { name: name.trim(), cards, asking_price_cents: cents };
}

type OwnedCard = Pick<CardRow, "consignment" | "lowest_price_cents">;

/** "Belongs to Mike", for a card we sell for someone. Empty for our own. */
export function ownerNote({ consignment }: OwnedCard): string {
  return consignment?.direction === "in" ? `Belongs to ${consignment.name}` : "";
}

/** What the seller has to know before saying yes: "They get $80.00, we keep $20.00." Empty for our own cards. */
export function splitNote(card: OwnedCard, priceCents: number | null, cards = 1): string {
  if (!ownerNote(card) || !card.consignment) return "";
  const lowest = card.lowest_price_cents ?? null;
  const least = lowest === null ? "" : ` Lowest price ${formatCents(lowest)}.`;
  if (!priceCents) return `${ownerNote(card)}.${least}`;
  const kept = feeCents(card.consignment, priceCents, cards);
  const low = lowest !== null && priceCents < lowest ? ` Below their lowest price, ${formatCents(lowest)}.` : "";
  return `${ownerNote(card)}. They get ${formatCents(priceCents - kept)}, we keep ${formatCents(kept)}.${low}`;
}

export interface Person {
  contact_id: number;
  name: string;
  reach: string;
  /** Still to be paid. Below zero: too much was paid, as after a refund. */
  openCents: number;
  consignments: Consignment[];
  payments: Payment[];
}

/** Everyone we consign with in this direction: who is still owed money or has cards out comes first. */
export function peopleOf(page: ConsignmentPage, direction: Direction): Person[] {
  const people = new Map<number, Person>();
  for (const deal of page.consignments.filter((each) => each.direction === direction)) {
    const same = <Row extends { contact_id: number; direction: Direction }>(row: Row) =>
      row.contact_id === deal.contact_id && row.direction === direction;
    const person = people.get(deal.contact_id) ?? {
      contact_id: deal.contact_id,
      name: deal.name,
      reach: deal.reach,
      openCents: page.balances.find(same)?.open_cents ?? 0,
      consignments: [],
      payments: page.payments.filter(same),
    };
    person.consignments.push(deal);
    people.set(deal.contact_id, person);
  }
  const isBusy = (person: Person) => person.openCents !== 0 || openCards(person.consignments) > 0;
  return [...people.values()].sort(
    (a, b) => Number(isBusy(b)) - Number(isBusy(a)) || a.name.localeCompare(b.name, "en-US"),
  );
}

export function openCards(deals: Consignment[]): number {
  const inPiles = (deal: Consignment) => (deal.piles ?? []).reduce((total, pile) => total + pile.left, 0);
  const single = (deal: Consignment) => deal.cards.filter((card) => card.state === "open").length;
  return deals.reduce((total, deal) => total + single(deal) + inPiles(deal), 0);
}

/** "1,200 cards" */
export function countCards(count: number): string {
  return `${count.toLocaleString("en-US")} card${count === 1 ? "" : "s"}`;
}

/** "We owe them $80.00", seen from our side. */
export function balanceLabel(direction: Direction, openCents: number): string {
  if (openCents === 0) return "Settled up";
  const weOwe = (direction === "in") === openCents > 0;
  return `${weOwe ? "We owe them" : "They owe us"} ${formatCents(Math.abs(openCents))}`;
}

/** A statement to send to an owner: what sold, what we kept, and what they still get. Names nobody else. */
export function statementText(person: Person, today: string, seller: string): string {
  const cards = person.consignments.flatMap((deal) => deal.cards);
  const sales = cards.flatMap((card) =>
    card.sold.map((sale) => {
      const refunded = sale.refunded_cents ? `, ${formatCents(sale.refunded_cents)} refunded` : "";
      const split = `our fee ${formatCents(sale.fee_cents)}, yours ${formatCents(sale.owner_cents)}`;
      return `${dayLabel(sale.sold_date)}: ${card.description}, sold for ${formatCents(sale.price_cents)}${refunded}, ${split}`;
    }),
  );
  const lost = cards
    .filter((card) => card.lost_owed_cents)
    .map((card) => `${card.description}, lost with us, yours ${formatCents(card.lost_owed_cents)}`);
  const piles = person.consignments.flatMap((deal) => deal.piles ?? []);
  const soldByCount = piles
    .filter((pile) => pile.sold || pile.owner_cents)
    .map((pile) => {
      const fee = Math.max(pile.price_cents - pile.owner_cents, 0);
      const split = `our fee ${formatCents(fee)}, yours ${formatCents(pile.owner_cents)}`;
      return `${pile.name}: ${countCards(pile.sold)} sold for ${formatCents(pile.price_cents)}, ${split}`;
    });
  const lostByCount = piles
    .filter((pile) => pile.lost_owed_cents)
    .map((pile) => `${pile.name}: ${countCards(pile.lost)} lost with us, yours ${formatCents(pile.lost_owed_cents)}`);
  const leftByCount = piles.filter((pile) => pile.left).map((pile) => `${pile.name}: ${countCards(pile.left)}`);
  const paid = person.payments.map((each) => `${dayLabel(each.paid_date)}: paid ${formatCents(each.amount_cents)}`);
  const unsold = cards.filter((card) => card.state === "open").map((card) => card.description);
  const part = (title: string, lines: string[]) => (lines.length ? ["", title, ...lines] : []);
  const open = Math.abs(person.openCents);
  return [
    `${seller}, consignment statement for ${person.name}, ${dayLabel(today)}`,
    ...part("Sold", [...sales, ...soldByCount, ...lost, ...lostByCount]),
    ...part("Paid to you", paid),
    ...part("Still for sale", [...unsold, ...leftByCount]),
    "",
    `${person.openCents < 0 ? "Paid too much, to be settled" : "Still to be paid to you"}: ${formatCents(open)}`,
  ].join("\n");
}

/** "Saved. CL-000012 was Listed: end its eBay listing." */
export function withEbayNote(message: string, serials: string[]): string {
  if (!serials.length) return message;
  const one = serials.length === 1;
  return `${message} ${serials.join(", ")} ${one ? "was" : "were"} Listed: end ${one ? "its" : "their"} eBay listing.`;
}
