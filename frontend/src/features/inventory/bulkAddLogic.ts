/** Bulk add: many cards bought together, one price each, saved as one purchase. Pure functions. */

import { firstPick } from "../../lib/owners";
import { todayLocal } from "../performance/dateRange";
import {
  NOTHING_SHARED,
  changeKind,
  changeSport,
  entryProblems,
  purchaseCard,
  type CardEntry,
  type SharedFields,
} from "./addCards/cardEntryLogic";
import { offeredSports } from "./cards/cardEditLogic";
import { hasSport, usualKind, type CardKind } from "./cards/kinds";
import { buildPurchaseRequest, type PurchaseRequest } from "./purchase/purchaseApi";
import {
  formatCents,
  parseDollarsToCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
  type PurchaseChannel,
  pickPersonalChoice,
} from "./purchase/purchaseLogic";
import { newClientId } from "./showMode/showModeLogic";

export interface Batch {
  /** Sent with every publish of this batch, so a lost answer can't book it twice (#524). */
  id: string;
  date: string;
  from: string;
  /** For the cards alone. Shipping and sales tax are booked separately. */
  paid: string;
  shipping: string;
  salesTax: string;
  channel: PurchaseChannel;
  method: PaymentMethod;
  /** Who paid, and pay back or capital: only used when a partner paid personally. */
  partner: PartnerName;
  personalChoice: PersonalPaymentChoice;
  /** Filled in on every card that has no answer of its own. */
  shared: SharedFields;
  rows: CardEntry[];
  error: string;
  saving: boolean;
}

export function emptyBatch(): Batch {
  return {
    id: newClientId(),
    date: todayLocal(),
    from: "",
    paid: "",
    shipping: "",
    salesTax: "",
    channel: "none",
    method: "bank",
    partner: firstPick(),
    personalChoice: null,
    shared: NOTHING_SHARED,
    rows: [],
    error: "",
    saving: false,
  };
}

function shareKind(batch: Batch, kind: CardKind): Batch {
  const old = batch.shared.kind || usualKind();
  const rows = batch.rows.map((row) => (row.kind === old ? changeKind(row, kind) : row));
  const fits = hasSport(kind) && offeredSports("", kind).some(({ name }) => name === batch.shared.sport);
  return { ...batch, shared: { ...batch.shared, kind, sport: fits ? batch.shared.sport : "" }, rows };
}

/** Changes what the batch has in common, on the cards that had nothing there or the old answer. */
export function shareWithRows(batch: Batch, field: keyof SharedFields, value: string): Batch {
  if (field === "kind") return shareKind(batch, value as CardKind);
  const old = batch.shared[field];
  const rows = batch.rows.map((row) => {
    if (row[field] !== "" && row[field] !== old) return row;
    return field === "sport" ? changeSport(row, value) : { ...row, [field]: value };
  });
  return { ...batch, shared: { ...batch.shared, [field]: value }, rows };
}

export interface BatchCheck {
  sumCents: number;
  paidCents: number;
  /** The cards, shipping and sales tax. */
  totalCents: number;
  matches: boolean;
  sumNote: string;
  /** Cards with a required box still empty. */
  missing: number;
  /** Why it can't be saved yet, or null. */
  problem: string | null;
}

export function checkBatch(batch: Batch): BatchCheck {
  const sumCents = batch.rows.reduce((total, row) => total + (parseDollarsToCents(row.price) ?? 0), 0);
  const paidCents = parseDollarsToCents(batch.paid) ?? 0;
  const missing = batch.rows.filter((row) => entryProblems(row).length > 0).length;
  const matches = sumCents === paidCents;
  const shippingCents = parseDollarsToCents(batch.shipping);
  const salesTaxCents = parseDollarsToCents(batch.salesTax);
  const totalCents = paidCents + (shippingCents ?? 0) + (salesTaxCents ?? 0);
  return {
    sumCents,
    paidCents,
    totalCents,
    matches,
    missing,
    sumNote: sumNote(sumCents, paidCents),
    problem: problem(),
  };

  function problem(): string | null {
    if (!batch.rows.length) return "Add at least one card first.";
    if (batch.rows.some((row) => row.scan === "reading")) return "Still reading a card. Try again in a moment.";
    if (missing) return "Fill in what each card still needs first.";
    if (!batch.from.trim() || !batch.date) return "Add the vendor and the purchase date.";
    if (parseDollarsToCents(batch.paid) === null) return "Total paid is not a dollar amount.";
    if (shippingCents === null) return "Shipping paid is not a dollar amount.";
    if (salesTaxCents === null) return "Sales tax paid is not a dollar amount.";
    if (!matches) {
      return `Card prices (${formatCents(sumCents)}) must add up to the total paid (${formatCents(paidCents)}).`;
    }
    if (batch.method === "partner_personal" && !batch.personalChoice) {
      return pickPersonalChoice();
    }
    return null;
  }
}

function sumNote(sumCents: number, paidCents: number): string {
  if (sumCents === paidCents) return "Matches the receipt.";
  return sumCents < paidCents
    ? `${formatCents(paidCents - sumCents)} not given to a card yet.`
    : `${formatCents(sumCents - paidCents)} more than was paid.`;
}

export function batchRequest(batch: Batch, lot: string, postNow: boolean): PurchaseRequest {
  return buildPurchaseRequest(
    {
      clientId: batch.id,
      entryDate: batch.date,
      reference: `Purchase from ${batch.from.trim()}`,
      lot,
      cards: batch.rows.map(purchaseCard),
      receiptCardTotal: batch.paid,
      channel: batch.channel,
      shippingPaid: batch.shipping,
      salesTaxPaid: batch.salesTax,
      payment: batch.method,
      partner: batch.partner,
      personalChoice: batch.personalChoice,
      vendorAcceptsResaleCertificate: false,
    },
    postNow,
  );
}
