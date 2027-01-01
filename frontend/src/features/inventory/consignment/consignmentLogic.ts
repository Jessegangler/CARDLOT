/** Consignment rules for the screens (#294). The server works everything out again. Pure functions in whole cents. */

import { dayLabel } from "../../performance/dateRange";
import type { CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { Consignment, ConsignmentPage, Direction, Fee, NewPile, Payment } from "./consignmentApi";

/** As `fee_cents` on the server: never more than the price. */
export function feeCents(fee: Fee, priceCents: number, cards = 1): number {
  const perCard = fee.fee_per_card_cents ?? null;
  if (perCard !== null) return Math.min(perCard * cards, priceCents);
  return Math.floor((priceCents * (fee.fee_basis_points ?? 0) + 5000) / 10_000);
}

export function feeLabel(fee: Fee): string {
  const perCard = fee.fee_per_card_cents ?? null;
  if (perCard !== null) return `${formatCents(perCard)} a card`;
  return `${(fee.fee_basis_points ?? 0) / 100}%`;
}

/** Someone who may not see what we earn isn't sent the fee (#582). */
export const knowsFee = (fee: Fee): boolean => fee.fee_per_card_cents !== undefined;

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
  const low = lowest !== null && priceCents < lowest ? ` Below their lowest price, ${formatCents(lowest)}.` : "";
  if (!knowsFee(card.consignment)) return `${ownerNote(card)}.${low || least}`;
  const kept = feeCents(card.consignment, priceCents, cards);
  return `${ownerNote(card)}. They get ${formatCents(priceCents - kept)}, we keep ${formatCents(kept)}.${low}`;
}

export interface Person {
  contact_id: number;
  name: string;
  reach: string;
  /** Still to be paid. Below zero: too much was paid, as after a refund. Null for someone who may not see it (#582). */
  openCents: number | null;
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
      openCents: knowsFee(deal) ? (page.balances.find(same)?.open_cents ?? 0) : null,
      consignments: [],
      payments: page.payments.filter(same),
    };
    person.consignments.push(deal);
    people.set(deal.contact_id, person);
  }
  const isBusy = (person: Person) => Boolean(person.openCents) || openCards(person.consignments) > 0;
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

/** Who pays to settle up. After a refund it can be the other way around: an owner who got too much (#727). */
export function doWePay(direction: Direction, openCents: number): boolean {
  return (direction === "in") === openCents > 0;
}

/** "We owe them $80.00", seen from our side. */
export function balanceLabel(direction: Direction, openCents: number | null): string {
  if (openCents === null) return "";
  if (openCents === 0) return "Settled up";
  return `${doWePay(direction, openCents) ? "We owe them" : "They owe us"} ${formatCents(Math.abs(openCents))}`;
}

/** A statement to send to an owner: what sold, what we kept, and what they still get. Names nobody else. Only for someone
 * who may see the fee, so every amount is there. */
export function statementText(person: Person, today: string, seller: string): string {
  const cents = (amount: number | undefined) => formatCents(amount ?? 0);
  const cards = person.consignments.flatMap((deal) => deal.cards);
  const sales = cards.flatMap((card) =>
    card.sold.map((sale) => {
      const refunded = sale.refunded_cents ? `, ${cents(sale.refunded_cents)} refunded` : "";
      const split = `our fee ${cents(sale.fee_cents)}, yours ${cents(sale.owner_cents)}`;
      return `${dayLabel(sale.sold_date)}: ${card.description}, sold for ${cents(sale.price_cents)}${refunded}, ${split}`;
    }),
  );
  const lost = cards
    .filter((card) => card.lost_owed_cents)
    .map((card) => `${card.description}, lost with us, yours ${cents(card.lost_owed_cents)}`);
  const piles = person.consignments.flatMap((deal) => deal.piles ?? []);
  const soldByCount = piles
    .filter((pile) => pile.sold || pile.owner_cents)
    .map((pile) => {
      const fee = Math.max((pile.price_cents ?? 0) - (pile.owner_cents ?? 0), 0);
      const split = `our fee ${cents(fee)}, yours ${cents(pile.owner_cents)}`;
      return `${pile.name}: ${countCards(pile.sold)} sold for ${cents(pile.price_cents)}, ${split}`;
    });
  const lostByCount = piles
    .filter((pile) => pile.lost_owed_cents)
    .map((pile) => `${pile.name}: ${countCards(pile.lost)} lost with us, yours ${cents(pile.lost_owed_cents)}`);
  const leftByCount = piles.filter((pile) => pile.left).map((pile) => `${pile.name}: ${countCards(pile.left)}`);
  const paidOrBack = (amount = 0) => (amount < 0 ? `you paid back ${cents(-amount)}` : `paid ${cents(amount)}`);
  const paid = person.payments.map((each) => `${dayLabel(each.paid_date)}: ${paidOrBack(each.amount_cents)}`);
  const unsold = cards.filter((card) => card.state === "open").map((card) => card.description);
  const part = (title: string, lines: string[]) => (lines.length ? ["", title, ...lines] : []);
  const open = Math.abs(person.openCents ?? 0);
  return [
    `${seller}, consignment statement for ${person.name}, ${dayLabel(today)}`,
    ...part("Sold", [...sales, ...soldByCount, ...lost, ...lostByCount]),
    ...part("Paid to you", paid),
    ...part("Still for sale", [...unsold, ...leftByCount]),
    "",
    `${(person.openCents ?? 0) < 0 ? "Paid too much, to be settled" : "Still to be paid to you"}: ${cents(open)}`,
  ].join("\n");
}

/** "Saved. CL-000012 was Listed: end its eBay listing." */
export function withEbayNote(message: string, serials: string[]): string {
  if (!serials.length) return message;
  const one = serials.length === 1;
  return `${message} ${serials.join(", ")} ${one ? "was" : "were"} Listed: end ${one ? "its" : "their"} eBay listing.`;
}
