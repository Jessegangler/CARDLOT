// Booked fees and expenses for the chosen dates, one row per account, opening to its months.

import { useState } from "react";
import { MissingNote, type OpenBooks } from "./MissingNote";
import { NO_EXPENSES } from "./missingData";
import type { DataCheck, ExpenseRow } from "./performanceApi";
import { expenseAccounts, money } from "./salesLogic";

const BOOKED_NOTE = "Booked in Bookkeeping for the whole business. The cost of cards is not in here.";

interface ExpensesCardProps {
  rows: ExpenseRow[];
  dates: string;
  check: DataCheck;
  openBooks: OpenBooks;
  /** Says where the figures come from, when they are not all booked. */
  note?: string;
}

export function ExpensesCard({ rows, dates, check, openBooks, note = BOOKED_NOTE }: ExpensesCardProps) {
  const [openId, setOpenId] = useState<number | null>(null);
  const accounts = expenseAccounts(rows);
  const whole = accounts.reduce((total, account) => total + account.cents, 0);
  const biggest = Math.max(1, ...accounts.map((account) => account.cents));
  const neverBooked = accounts.length === 0 && check.booked_expenses === 0;
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">Fees and expenses, {dates}</div>
        {neverBooked ? null : <span className="perf-big">{money(whole)}</span>}
      </div>
      <div className="perf-note">{note}</div>
      {check.booked_expenses === 0 ? <MissingNote missing={NO_EXPENSES} openBooks={openBooks} /> : null}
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
                {account.months.length === 0 ? <span className="chip">Nothing yet</span> : null}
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
