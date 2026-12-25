/** Working out the starting balances (#589): which side an amount is on, and whether both sides agree. */

import type { Account, AccountChoice, AccountKind, BalanceRow, StartLine } from "../../api";
import { parseMoney } from "../../format";

/** Accounts whose balance is normally a credit: what the business owes, the owners' money, and income. */
const CREDIT_KINDS: AccountKind[] = ["liability", "capital", "income"];
const PROFIT_KINDS: AccountKind[] = ["income", "cost", "expense"];
const BANK_TYPE = "Bank";
const DEBT_TYPE = "Current Liability";

/** Where a row goes, as the menu keeps it: "account:12", "new:Bank", or "" while nobody said. */
export type Target = string;

export interface Row extends BalanceRow {
  target: Target;
  /** The person turned the amount to the other side. */
  swapped: boolean;
}

export interface Chart {
  accounts: Account[];
  kindByType: Record<string, AccountKind>;
}

/** An amount somebody typed next to a name, such as a bank account or a loan. */
export interface TypedAmount {
  name: string;
  amount: string;
}

export function accountTarget(id: number): Target {
  return `account:${id}`;
}

export function newTarget(type: string): Target {
  return `new:${type}`;
}

export function rowFromFile(row: BalanceRow): Row {
  const target = row.account_id ? accountTarget(row.account_id) : row.new_type ? newTarget(row.new_type) : "";
  return { ...row, target, swapped: false };
}

function newTypeOf(target: Target): string {
  return target.startsWith("new:") ? target.slice("new:".length) : "";
}

function accountIdOf(target: Target): number | null {
  return target.startsWith("account:") ? Number(target.slice("account:".length)) : null;
}

export function kindOf(target: Target, chart: Chart): AccountKind | undefined {
  const id = accountIdOf(target);
  return id === null ? chart.kindByType[newTypeOf(target)] : chart.accounts.find((account) => account.id === id)?.kind;
}

/** Debits minus credits. A file with one column of plain numbers doesn't say the side, so the kind of account does. */
export function signedCents(row: Row, chart: Chart): number {
  if (row.side_known) return row.amount_cents;
  const kind = kindOf(row.target, chart);
  const turned = (kind !== undefined && CREDIT_KINDS.includes(kind)) !== row.swapped;
  return turned ? -row.amount_cents : row.amount_cents;
}

function lineOf(signed: number, target: Target, name: string, number = ""): StartLine {
  return {
    debit_cents: Math.max(signed, 0),
    credit_cents: Math.max(-signed, 0),
    ...choiceOf(target, name, number),
  };
}

export function choiceOf(target: Target, name: string, number: string): AccountChoice {
  const id = accountIdOf(target);
  return {
    account_id: id,
    new_name: id === null ? name : "",
    new_type: newTypeOf(target),
    new_code: id === null ? number : "",
  };
}

export function linesFromFile(rows: Row[], chart: Chart): StartLine[] {
  return rows.map((row) => lineOf(signedCents(row, chart), row.target, row.name, row.number));
}

export function totals(lines: StartLine[]): { debits: number; credits: number; difference: number } {
  const debits = lines.reduce((sum, line) => sum + line.debit_cents, 0);
  const credits = lines.reduce((sum, line) => sum + line.credit_cents, 0);
  return { debits, credits, difference: debits - credits };
}

/** Income and costs from before the start. They stay part of the year's profit. */
export function hasProfitSoFar(rows: Row[], chart: Chart): boolean {
  return rows.some((row) => PROFIT_KINDS.includes(kindOf(row.target, chart) as AccountKind));
}

/** Typed money in the bank or a cash box, and typed debts. A name the chart has is that account; another is made. */
export function linesFromTyped(typed: TypedAmount[], isDebt: boolean, chart: Chart): StartLine[] {
  return filledIn(typed).map(({ name, amount }) => {
    const cents = parseMoney(amount) ?? 0;
    const known = chart.accounts.find((account) => account.active && account.name.toLowerCase() === name.toLowerCase());
    const target = known ? accountTarget(known.id) : newTarget(isDebt ? DEBT_TYPE : BANK_TYPE);
    return lineOf(isDebt ? -cents : cents, target, name);
  });
}

export function lineFor(accountId: number | null, cents: number): StartLine[] {
  return accountId === null || cents === 0 ? [] : [lineOf(cents, accountTarget(accountId), "")];
}

function filledIn(typed: TypedAmount[]): TypedAmount[] {
  return typed.map((each) => ({ name: each.name.trim(), amount: each.amount.trim() })).filter((each) => each.amount);
}

/** Why the typed amounts can't be used yet, or "". */
export function problemWith(typed: TypedAmount[], single: string[]): string {
  const filled = filledIn(typed);
  const amounts = [...filled.map((each) => each.amount), ...single.map((text) => text.trim()).filter(Boolean)];
  const wrong = amounts.find((text) => parseMoney(text) === null);
  if (wrong) return `"${wrong}" is not an amount.`;
  if (filled.some((each) => !each.name)) return "Give every amount a name, such as the bank or who you owe.";
  const names = filled.map((each) => each.name.toLowerCase());
  const twice = filled.find((each, index) => names.indexOf(each.name.toLowerCase()) !== index);
  return twice ? `"${twice.name}" is there twice. Give each its own name.` : "";
}

/** The day before or after an ISO date: the balances are those of the day before the books start. */
export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
