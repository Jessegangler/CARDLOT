/** One money account on Bank accounts. */

import { booksApi } from "../../api";
import { bankAccountLabel, money, shortDate } from "../../format";
import type { GoTo } from "../../navigation";
import { LoadState } from "../../ui";
import { useLoad } from "../../useLoad";
import type { MoneyAccount } from "../moneyAccounts";
import { BalanceChart } from "./BalanceChart";
import { chartDates } from "./balanceChartMath";

export function BankAccountCard({ bank: { account, books }, go }: { bank: MoneyAccount; go: GoTo }) {
  const dates = chartDates(new Date());
  const balances = useLoad(
    () => booksApi.dailyBalances(account.id, dates.from, dates.to),
    // A new balance means something was booked, so the line needs to load again.
    `${account.id}|${dates.to}|${books.book_balance_cents}`,
  );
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
        <Figure label="Balance in CARDLOT" value={money(books.book_balance_cents)} />
        <Figure
          label={books.statement_date ? `Statement balance, ${shortDate(books.statement_date)}` : "Statement balance"}
          value={books.statement_balance_cents === null ? "None yet" : money(books.statement_balance_cents)}
        />
        {books.difference_cents ? <Figure label="Difference" value={money(books.difference_cents)} /> : null}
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
