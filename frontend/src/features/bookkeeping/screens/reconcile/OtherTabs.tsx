/**
 * Reconcile's other two tabs, as in Xero: Bank statements (every imported line for the account, reconciled or
 * not) and Account transactions (what the books hold for the account over the last three months).
 */

import { booksApi } from "../../api";
import { money, shortDate, todayIso } from "../../format";
import { LoadState } from "../../ui";
import { useLoad } from "../../useLoad";

const TRANSACTION_MONTHS = 3;

export function BankStatementsTab({ accountId }: { accountId: number }) {
  const lines = useLoad(() => booksApi.feedLines(accountId), String(accountId));
  return (
    <LoadState
      loading={lines.loading}
      error={lines.error}
      empty={lines.data?.length === 0}
      emptyText="No statement lines yet. Bring in a statement under Accounting › Bank accounts."
    >
      <table className="bkTable bkStack">
        <thead>
          <tr>
            <th>Date</th>
            <th>Description</th>
            <th className="num">Spent</th>
            <th className="num">Received</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {(lines.data ?? []).map((line) => (
            <tr key={line.id}>
              <td>{shortDate(line.line_date)}</td>
              <td className="bkStackName">{line.description}</td>
              <td className="num" data-label="Spent">
                {line.amount_cents < 0 ? money(-line.amount_cents) : ""}
              </td>
              <td className="num" data-label="Received">
                {line.amount_cents > 0 ? money(line.amount_cents) : ""}
              </td>
              <td>{line.status === "reconciled" ? "Reconciled" : "To reconcile"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </LoadState>
  );
}

function monthsBefore(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const start = new Date(year, month - 1 - months, day);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
}

export function AccountTransactionsTab({ accountId }: { accountId: number }) {
  const today = todayIso();
  const from = monthsBefore(today, TRANSACTION_MONTHS);
  const transactions = useLoad(() => booksApi.accountActivity(accountId, from, today), `${accountId}|${today}`);
  const t = transactions.data?.[0];
  return (
    <LoadState
      loading={transactions.loading}
      error={transactions.error}
      empty={t?.rows.length === 0}
      emptyText="Nothing booked to this account in the last three months."
    >
      {t ? (
        <>
          <p className="bkMuted">
            {shortDate(from)} to {shortDate(today)}. Opening balance {money(t.opening_balance_cents)}.
          </p>
          <table className="bkTable bkStack">
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th className="num">Spent</th>
                <th className="num">Received</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {t.rows.map((row, index) => (
                <tr key={`${row.entry_id}-${index}`}>
                  <td>{shortDate(row.entry_date)}</td>
                  <td className="bkStackName">{row.reference || row.description}</td>
                  <td className="num" data-label="Spent">
                    {row.credit_cents ? money(row.credit_cents) : ""}
                  </td>
                  <td className="num" data-label="Received">
                    {row.debit_cents ? money(row.debit_cents) : ""}
                  </td>
                  <td className="num" data-label="Balance">
                    {money(row.running_balance_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </LoadState>
  );
}
