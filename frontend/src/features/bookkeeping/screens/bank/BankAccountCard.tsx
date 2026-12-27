/** One money account on Bank accounts. */

import { booksApi } from "../../api";
import { bankAccountLabel, money, shortDate } from "../../format";
import type { GoTo } from "../../navigation";
import { LoadState } from "../../ui";
import { useLoad } from "../../useLoad";
import type { MoneyAccount } from "../moneyAccounts";
import { BalanceChart } from "./BalanceChart";
import { chartDates } from "./balanceChartMath";

const BALANCES = { books: "Balance in CARDLOT", bank: "Statement balance" };

export function BankAccountCard({ bank: { account, books }, go }: { bank: MoneyAccount; go: GoTo }) {
  const dates = chartDates(new Date());
  const balances = useLoad(
    () => booksApi.dailyBalances(account.id, dates.from, dates.to),
    // A new balance means something was booked, so the line needs to load again.
    `${account.id}|${dates.to}|${books.book_balance_cents}`,
  );
  // The books show what is owed on a card as minus. On the card itself it says what is owed.
  const sign = account.is_credit_card ? -1 : 1;
  const words = account.is_credit_card ? { books: "Owed, in CARDLOT", bank: "Owed, on the statement" } : BALANCES;
  const toReconcile = books.unmatched_lines.length;

  return (
    <section className="card bnkCard" aria-label={account.name}>
      <div className="bnkHead">
        <h2>{bankAccountLabel(account)}</h2>
        {toReconcile ? (
          <button className="btn" onClick={() => go("reconcile", account.id)}>
            Reconcile {toReconcile} {toReconcile === 1 ? "item" : "items"}
          </button>
        ) : (
          <span className="bkMuted">{books.statement_date ? "Reconciled" : "No statement yet"}</span>
        )}
      </div>
      <div className="bkFigures">
        <Figure label={words.books} value={money(sign * books.book_balance_cents)} />
        <Figure
          label={books.statement_date ? `${words.bank}, ${shortDate(books.statement_date)}` : words.bank}
          value={books.statement_balance_cents === null ? "None yet" : money(sign * books.statement_balance_cents)}
        />
        {books.difference_cents ? <Figure label="Difference" value={money(sign * books.difference_cents)} /> : null}
      </div>
      <LoadState
        loading={balances.loading}
        error={balances.error}
        empty={!balances.data?.some((item) => item.balance_cents !== 0)}
        emptyText="No money in this account in the last 90 days."
      >
        <BalanceChart balances={balances.data ?? []} />
      </LoadState>
      <button className="acctLink" onClick={() => go("reconcile", account.id)}>
        Statements and transactions
      </button>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="bkFigure">
      <span className="bkFigureValue">{value}</span>
      <span className="bkMuted">{label}</span>
    </div>
  );
}
