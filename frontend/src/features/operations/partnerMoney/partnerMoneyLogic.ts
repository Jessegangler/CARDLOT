/**
 * Partner money rules (flowchart page B6, section C: money or things a partner puts in or takes out).
 * Put in: debit what came in (bank, equipment, computer, services as sweat equity, or cards), credit the partner's
 * capital. Cards come in at what they are worth that day, which becomes their cost. What the partner paid for them is
 * kept in the entry's text, because the tax preparer needs it.
 * Take out (a draw): debit the partner's draws account, credit the bank. Only Jesse records a draw, posted at once,
 * with a note that all three partners agreed.
 * Pay back: a partner who paid personally is paid back from the bank: debit 2220 Due to Member, credit the bank.
 * Pure functions in whole cents.
 */

import {
  ACCOUNT_CARD_INVENTORY,
  PARTNER_LABELS,
  formatCents,
  parseDollarsToCents,
  type PartnerName,
  type PurchaseCardInput,
} from "../../inventory/purchase/purchaseLogic";

export type PartnerMoneyKind = "contribution" | "draw" | "pay_back";
export type ContributionType = "cash" | "equipment" | "computer" | "services" | "cards";

export const KIND_LABELS: Record<PartnerMoneyKind, string> = {
  contribution: "Put money or things in",
  draw: "Take money out (draw)",
  pay_back: "Pay a partner back",
};

/** Backend `DEBIT_ACCOUNT_BY_CONTRIBUTION` in services/partners.py; cards go through `contribute_cards` there. */
export const CONTRIBUTION_TYPES: { value: ContributionType; label: string; account: string }[] = [
  { value: "cash", label: "Cash into the business bank", account: "Business bank account" },
  { value: "equipment", label: "Equipment or supplies", account: "6140 Equipment and Tools" },
  { value: "computer", label: "A computer", account: "1510 Computer Equipment" },
  { value: "services", label: "Work done (sweat equity)", account: "6101 Sweat Equity" },
  { value: "cards", label: "Their own cards", account: ACCOUNT_CARD_INVENTORY },
];

/** Backend `CAPITAL_ACCOUNT_BY_PARTNER` and `DRAWS_ACCOUNT_BY_PARTNER`. */
const CAPITAL: Record<PartnerName, string> = { jesse: "3100", lucas: "3110", jaren: "3120" };
const DRAWS: Record<PartnerName, string> = { jesse: "3200", lucas: "3210", jaren: "3220" };
const BANK = "Business bank account";

/** Room for what the partner paid after it: the server keeps 255 characters. */
export const LONGEST_NOTE = 180;

/** What a list of cards is worth together, as the amount box would hold it. */
export function cardsValue(cards: PurchaseCardInput[]): string {
  return formatCents(cards.reduce((sum, card) => sum + (parseDollarsToCents(card.price) ?? 0), 0));
}

/** The text on a card contribution: how the value was set, and what the partner paid. */
export function cardsNote(note: string, partner: PartnerName, paid: string): string {
  const cents = paid.trim() === "" ? null : parseDollarsToCents(paid);
  const who = PARTNER_LABELS[partner];
  const cost = cents === null ? `What ${who} paid is not known.` : `${who} paid ${formatCents(cents)} for them.`;
  return `${note.trim().replace(/\.$/, "")}. ${cost}`;
}

export interface PartnerMoneyInput {
  kind: PartnerMoneyKind;
  partner: PartnerName;
  contributionType: ContributionType;
  amount: string;
  /** Contribution: how the value was set. Draw: the note that all three agreed. */
  note: string;
  /** From the signed-in user. Only an approver (Jesse) can record a draw. */
  isApprover: boolean;
}

export interface PartnerMoneyLine {
  account: string;
  debitCents: number;
  creditCents: number;
}

export interface PartnerMoneyPreview {
  lines: PartnerMoneyLine[];
  amountCents: number;
  problems: string[];
  canSave: boolean;
}

export function buildPartnerMoneyPreview(input: PartnerMoneyInput): PartnerMoneyPreview {
  const problems: string[] = [];
  const amount = parseDollarsToCents(input.amount);
  if (amount === null || amount <= 0) problems.push("Enter an amount above zero.");
  if (input.kind === "contribution" && input.note.trim() === "") {
    problems.push("Say how the value was set, for example the receipt or what it sells for.");
  }
  if (input.kind === "draw") {
    if (!input.isApprover) problems.push("Only Jesse can record a draw.");
    if (input.note.trim() === "") problems.push("Note that all three partners agreed.");
  }

  const amountCents = amount ?? 0;
  const name = PARTNER_LABELS[input.partner];
  let debit: string;
  let credit: string;
  if (input.kind === "contribution") {
    debit = CONTRIBUTION_TYPES.find((each) => each.value === input.contributionType)?.account ?? "";
    credit = `${CAPITAL[input.partner]} Capital Account - ${name}`;
  } else if (input.kind === "draw") {
    debit = `${DRAWS[input.partner]} Member Draws - ${name}`;
    credit = BANK;
  } else {
    debit = `2220 Due to Member - ${name}`;
    credit = BANK;
  }
  const lines =
    amountCents > 0
      ? [
          { account: debit, debitCents: amountCents, creditCents: 0 },
          { account: credit, debitCents: 0, creditCents: amountCents },
        ]
      : [];
  return { lines, amountCents, problems, canSave: problems.length === 0 };
}
