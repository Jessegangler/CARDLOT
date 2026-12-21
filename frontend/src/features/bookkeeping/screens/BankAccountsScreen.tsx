/** Bank accounts (B7): each money account, its statement balance next to its CARDLOT balance, and what to reconcile. */

import { accountLabel, money, shortDate } from "../format";
import type { GoTo, ScreenProps } from "../navigation";
import { Card, LoadState } from "../ui";
import type { Loaded } from "../useLoad";
import { BankFeedCard } from "./BankFeedCard";
import { useMoneyAccounts, type MoneyAccount } from "./moneyAccounts";

export function BankAccountsScreen({ go, isApprover }: ScreenProps) {
  const banks = useMoneyAccounts();
  return (
    <>
      <BankFeedCard isApprover={isApprover} onNewLines={banks.reload} />
      <Card title="Money accounts" flow="B7">
        <MoneyAccountsTable banks={banks} go={go} />
      </Card>
    </>
  );
}

export function MoneyAccountsTable({ banks, go }: { banks: Loaded<MoneyAccount[]>; go: GoTo }) {
  return (
    <LoadState loading={banks.loading} error={banks.error} empty={banks.data?.length === 0}>
      <table className="bkTable">
        <thead>
          <tr>
            <th>Account</th>
            <th className="num">Statement</th>
            <th className="num">In CARDLOT</th>
          </tr>
        </thead>
        <tbody>
          {(banks.data ?? []).map(({ account, books }) => (
            <tr key={account.id}>
              <td>
                {accountLabel(account)}
                <div style={{ fontSize: "12px" }}>
                  {books.unmatched_lines.length ? (
                    <button className="acctLink" onClick={() => go("reconcile", account.id)}>
                      Reconcile {books.unmatched_lines.length} items
                    </button>
                  ) : books.statement_balance_cents === null ? null : (
                    <span className="bkMuted">Reconciled</span>
                  )}
                </div>
              </td>
              <td className="num" title={books.statement_date ? `On ${shortDate(books.statement_date)}` : ""}>
                {books.statement_balance_cents === null ? "none yet" : money(books.statement_balance_cents)}
              </td>
              <td className="num">{money(books.book_balance_cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </LoadState>
  );
}
