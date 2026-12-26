/**
 * Plain logic behind the Reconcile screen (no React): searching statement lines and deciding what a line's OK
 * button does, from the tab that is open on its right-hand side, like Xero's Match / Create / Transfer / Discuss.
 */

import type { FeedLine, MatchCandidate } from "../../api";
import { money } from "../../format";

export type LineTab = "match" | "create" | "transfer" | "discuss";

export const LINE_TABS: { key: LineTab; label: string }[] = [
  { key: "match", label: "Match" },
  { key: "create", label: "Create" },
  { key: "transfer", label: "Transfer" },
  { key: "discuss", label: "Discuss" },
];

/** A payment at a card show without its final OK: booking it here too would count it twice, so it can only wait. */
export function waitsForShow(line: FeedLine): boolean {
  return Boolean(line.suggestion?.show_id);
}

export function tabsFor(line: FeedLine): { key: LineTab; label: string }[] {
  return waitsForShow(line) ? LINE_TABS.filter(({ key }) => key === "match" || key === "discuss") : LINE_TABS;
}

/** Match when the app already found the booked entry, Create otherwise (like Xero's default). */
export function openingTab(line: FeedLine): LineTab {
  if (line.suggestion?.kind === "transfer") return "transfer";
  return line.suggestion?.entry_ids.length || waitsForShow(line) ? "match" : "create";
}

/** Lines whose date, description, note or amount contains the search text. "25" finds -$25.00. */
export function searchLines(lines: FeedLine[], text: string): FeedLine[] {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return lines;
  return lines.filter((line) =>
    [line.line_date, line.description, line.note, money(line.amount_cents), money(Math.abs(line.amount_cents))]
      .join(" ")
      .toLowerCase()
      .includes(wanted),
  );
}

/** Spent and Received columns, as Xero shows a statement line: one of the two is blank. */
export function spentAndReceived(amountCents: number): { spent: number | null; received: number | null } {
  return amountCents < 0 ? { spent: -amountCents, received: null } : { spent: null, received: amountCents };
}

/** How far the picked entries are from the line: 0 means they add up and OK can confirm them. */
export function matchShortfall(line: FeedLine, candidates: MatchCandidate[], picked: number[]): number {
  const total = candidates
    .filter((candidate) => picked.includes(candidate.entry_id))
    .reduce((sum, candidate) => sum + candidate.amount_cents, 0);
  return line.amount_cents - total;
}

/** Money in whose bank text names eBay: Sabo can take the payout file for it. A Whatnot payout needs several files (PayoutBatch). */
export function looksLikePayout(line: FeedLine): boolean {
  return line.amount_cents > 0 && /\bebay\b/i.test(line.description);
}
