import { useState } from "react";
import { booksApi, type StatementRow } from "../../api";
import { money, shortDate } from "../../format";
import { Card, LoadState } from "../../ui";
import { useLoad } from "../../useLoad";
import { EntryCard } from "../EntryCard";

/** The drill-down: every booked line on the account in the range, with a running balance. */
export function AccountTransactionsCard({
  row,
  dateFrom,
  dateTo,
  isApprover,
}: {
  row: StatementRow & { account_id: number };
  dateFrom: string;
  dateTo: string;
  isApprover: boolean;
}) {
  const transactions = useLoad(
    () => booksApi.accountTransactions(row.account_id, dateFrom, dateTo),
    `${row.account_id}|${dateFrom}|${dateTo}`,
  );
  const [entryId, setEntryId] = useState<number | null>(null);
  const t = transactions.data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <Card title={`${row.code ?? ""} ${row.label}`} flow="Account transactions">
        <LoadState loading={transactions.loading} error={transactions.error} empty={!t}>
          {t ? (
            <table className="bkTable">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={4} className="bkMuted">
                    Opening balance
                  </td>
                  <td className="num">{money(t.opening_balance_cents)}</td>
                </tr>
                {t.rows.map((line, index) => (
                  <tr key={index} onClick={() => setEntryId(line.entry_id)} style={{ cursor: "pointer" }}>
                    <td>{shortDate(line.entry_date)}</td>
                    <td>
                      {line.reference}
                      {line.description ? <div className="bkMuted">{line.description}</div> : null}
                    </td>
                    <td className="num">{line.debit_cents ? money(line.debit_cents) : ""}</td>
                    <td className="num">{line.credit_cents ? money(line.credit_cents) : ""}</td>
                    <td className="num">{money(line.running_balance_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </LoadState>
      </Card>
      {entryId === null ? null : (
        <EntryCard key={entryId} entryId={entryId} isApprover={isApprover} onChanged={transactions.reload} />
      )}
    </div>
  );
}
