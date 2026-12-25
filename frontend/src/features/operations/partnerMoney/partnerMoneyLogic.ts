/**
 * Partner money rules (flowchart page B6, section C: money or things a partner puts in or takes out).
 * Put in: debit what came in (bank, equipment, computer, services as sweat equity, or cards), credit the partner's
 * capital. Cards come in at what the partner paid for them, not what they are worth now (Jesse's rule).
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
export type ContributionType = "cash" | "cash_on_hand" | "equipment" | "computer" | "services" | "cards";

export const KIND_LABELS: Record<PartnerMoneyKind, string> = {
  contribution: "Put money or things in",
  draw: "Take money out (draw)",
  pay_back: "Pay a partner back",
};

/** Backend `DEBIT_ACCOUNT_BY_CONTRIBUTION` in services/partners.py; cards go through `contribute_cards` there. */
export const CONTRIBUTION_TYPES: { value: ContributionType; label: string; account: string }[] = [
  { value: "cash", label: "Cash into the business bank", account: "Business bank account" },
  { value: "cash_on_hand", label: "Cash in hand, for a show", account: "1280 Cash-on-Hand" },
  { value: "equipment", label: "Equipment or supplies", account: "6140 Equipment and Tools" },
  { value: "computer", label: "A computer", account: "1510 Computer Equipment" },
  { value: "services", label: "Work done (sweat equity)", account: "6101 Sweat Equity" },
  { value: "cards", label: "Their own cards", account: ACCOUNT_CARD_INVENTORY },
];

export const PARTNER_ORDER: PartnerName[] = ["jesse", "lucas", "jaren"];

export function isCash(type: ContributionType): boolean {
  return type === "cash" || type === "cash_on_hand";
}

/** What was typed for each partner. An empty box or $0 means they put nothing in; `ok` is false when a box can't be
 * read, or when nobody put anything in. */
export function readAmounts(typed: Record<PartnerName, string>): {
  amounts: Partial<Record<PartnerName, number>>;
  totalCents: number;
  ok: boolean;
} {
  const amounts: Partial<Record<PartnerName, number>> = {};
  let readable = true;
  for (const partner of PARTNER_ORDER) {
    if (typed[partner].trim() === "") continue;
    const cents = parseDollarsToCents(typed[partner]);
    if (cents === null) readable = false;
    else if (cents > 0) amounts[partner] = cents;
  }
  const totalCents = Object.values(amounts).reduce((sum, cents) => sum + cents, 0);
  return { amounts, totalCents, ok: readable && totalCents > 0 };
}

/** Backend `CAPITAL_ACCOUNT_BY_PARTNER` and `DRAWS_ACCOUNT_BY_PARTNER`. */
const CAPITAL: Record<PartnerName, string> = { jesse: "3100", lucas: "3110", jaren: "3120" };
const DRAWS: Record<PartnerName, string> = { jesse: "3200", lucas: "3210", jaren: "3220" };
const BANK = "Business bank account";

/** Leaves room for the words `cardsNote` puts before it: the server keeps 255 characters. */
export const LONGEST_NOTE = 180;

/** What the partner paid for a list of cards together, as the amount box would hold it. */
export function cardsValue(cards: PurchaseCardInput[]): string {
  return formatCents(cards.reduce((sum, card) => sum + (parseDollarsToCents(card.price) ?? 0), 0));
}

/** The text on a card contribution: the value is what the partner paid, and how they know that. */
export function cardsNote(note: string, partner: PartnerName): string {
  return `What ${PARTNER_LABELS[partner]} paid: ${note.trim()}`;
}

export interface PartnerMoneyInput {
  kind: PartnerMoneyKind;
  partner: PartnerName;
  contributionType: ContributionType;
  amount: string;
  /** Their own cards: the books get one inventory line for each. */
  cards?: PurchaseCardInput[];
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
    problems.push(
      input.contributionType === "cards"
        ? "Say how they know the price, for example the receipt."
        : "Say how the value was set, for example the receipt or what it sells for.",
    );
  }
  if (input.kind === "draw") {
    if (!input.isApprover) problems.push("Only the approver can record a draw.");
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
  const cardPrices = (input.cards ?? [])
    .map((card) => parseDollarsToCents(card.price) ?? 0)
    .filter((cents) => cents > 0);
  const debits = cardPrices.length > 0 ? cardPrices : [amountCents];
  const lines =
    amountCents > 0
      ? [
          ...debits.map((cents) => ({ account: debit, debitCents: cents, creditCents: 0 })),
          { account: credit, debitCents: 0, creditCents: amountCents },
        ]
      : [];
  return { lines, amountCents, problems, canSave: problems.length === 0 };
}
