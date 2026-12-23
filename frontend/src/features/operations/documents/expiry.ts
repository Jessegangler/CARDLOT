// When a paper expires (#234): the words for it, and what is typed about it as the server's fields. The dates and the
// days left come from the server, which counts them on Michigan's clock.

import { money, parseMoney, shortDate } from "../../bookkeeping/format";
import type { CompanyDocument, Expiry } from "./documentsApi";

/** "Runs out soon" starts with the first reminder. */
export const SOON_DAYS = 60;
const URGENT_DAYS = 7;
const MONTHS_IN_A_YEAR = 12;

export function expiresLabel(daysLeft: number): string {
  if (daysLeft === 0) return "Expires today";
  const days = Math.abs(daysLeft) === 1 ? "1 day" : `${Math.abs(daysLeft)} days`;
  return daysLeft > 0 ? `Expires in ${days}` : `Expired ${days} ago`;
}

export function badgeClass(daysLeft: number): string {
  if (daysLeft <= URGENT_DAYS) return "papers-badge urgent";
  return daysLeft <= SOON_DAYS ? "papers-badge soon" : "papers-badge";
}

function renewsLabel(months: number | null): string {
  if (!months) return "doesn't renew";
  const [count, unit] = months % MONTHS_IN_A_YEAR ? [months, "month"] : [months / MONTHS_IN_A_YEAR, "year"];
  return count === 1 ? `renews every ${unit}` : `renews every ${count} ${unit}s`;
}

/** "Expires Dec 31, 2026 · renews every year · renewing costs $0.00 (not put in the books)". */
export function expirySummary(document: CompanyDocument): string {
  const { expires_on: day, renews_every_months: months, renewal_cost_cents: cost } = document;
  const costs = cost === null ? "" : ` · renewing costs ${money(cost)} (not put in the books)`;
  return `Expires ${shortDate(day)} · ${renewsLabel(months)}${costs}`;
}

/** What is typed in the form. */
export interface ExpiryDraft {
  day: string;
  renews: "" | "never" | "months" | "years";
  every: string;
  cost: string;
  renewAt: string;
}

export const BLANK_EXPIRY: ExpiryDraft = { day: "", renews: "", every: "1", cost: "", renewAt: "" };

export function draftOf(document: CompanyDocument): ExpiryDraft {
  if (!document.expires_on) return BLANK_EXPIRY;
  const months = document.renews_every_months;
  const inYears = !!months && months % MONTHS_IN_A_YEAR === 0;
  return {
    day: document.expires_on,
    renews: !months ? "never" : inYears ? "years" : "months",
    every: !months ? "1" : String(inYears ? months / MONTHS_IN_A_YEAR : months),
    cost: costText(document.renewal_cost_cents),
    renewAt: document.renew_at,
  };
}

export function costText(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

/** A cost as typed, in cents; null when it isn't one. */
export function costOf(text: string): number | null {
  const cents = parseMoney(text);
  return cents === null || cents < 0 ? null : cents;
}

/** The server's fields, or null while something is missing or isn't right yet. */
export function expiryOf(draft: ExpiryDraft): Expiry | null {
  const cost = draft.cost.trim() ? costOf(draft.cost) : null;
  const every = Number(draft.every);
  const renews = draft.renews === "months" || draft.renews === "years";
  if (!draft.day || !draft.renews || (draft.cost.trim() && cost === null)) return null;
  if (renews && !(Number.isInteger(every) && every > 0)) return null;
  return {
    expires_on: draft.day,
    renews_every_months: renews ? every * (draft.renews === "years" ? MONTHS_IN_A_YEAR : 1) : null,
    renewal_cost_cents: cost,
    renew_at: draft.renewAt.trim(),
  };
}

/** Only a real web address becomes a link. */
export function isWebAddress(address: string): boolean {
  return /^https?:\/\//i.test(address);
}
