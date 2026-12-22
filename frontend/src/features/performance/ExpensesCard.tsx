// Booked fees and expenses for the chosen dates, one row per account, opening to its months.

import { useState } from "react";
import { MissingNote, type OpenBooks } from "./MissingNote";
import { NO_EXPENSES } from "./missingData";
import type { DataCheck, ExpenseRow } from "./performanceApi";
import { expenseAccounts, money } from "./salesLogic";

interface ExpensesCardProps {
  rows: ExpenseRow[];
  dates: string;
  check: DataCheck;
  openBooks: OpenBooks;
  /** Some rows are selling fees from the inventory sheet, which are not booked. */
  hasSheetFees?: boolean;
}

export function ExpensesCard({ rows, dates, check, openBooks, hasSheetFees = false }: ExpensesCardProps) {
  const [openId, setOpenId] = useState<number | null>(null);
  const accounts = expenseAccounts(rows);
  const whole = accounts.reduce((total, account) => total + account.cents, 0);
  const biggest = Math.max(1, ...accounts.map((account) => account.cents));
  const neverBooked = accounts.length === 0 && check.booked_expenses === 0;
  const onlySheetFees = hasSheetFees && check.booked_expenses === 0;
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">Fees and expenses, {dates}</div>
        {neverBooked ? null : <span className="perf-big">{money(whole)}</span>}
      </div>
      <div className="perf-note">
        Booked in Bookkeeping for the whole business. The cost of cards is not in here.
        {hasSheetFees
          ? " Fees marked “spreadsheet” come from your inventory sheet, for months with no selling fees booked."
          : null}
      </div>
      {neverBooked || onlySheetFees ? <MissingNote missing={NO_EXPENSES} openBooks={openBooks} /> : null}
      {accounts.length === 0 && !neverBooked ? <div className="perf-empty">Nothing booked for these dates.</div> : null}
      {accounts.map((account) => {
        const open = account.id === openId;
        return (
          <div key={account.id} className="perf-expense">
            <button aria-expanded={open} onClick={() => setOpenId(open ? null : account.id)}>
              <span>{account.name}</span>
              <span className="perf-track">
                <span style={{ width: `${Math.max(0, Math.round((100 * account.cents) / biggest))}%` }} />
              </span>
              <b>{money(account.cents, true)}</b>
              <span aria-hidden="true">{open ? "▾" : "▸"}</span>
            </button>
            {open ? (
              <div className="perf-expense-months fadeIn">
                {account.months.map((month) => (
                  <span key={month.label} className="chip">
                    {month.label} {money(month.cents, true)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
