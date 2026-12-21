/** Reports (B9 C): P&L, balance sheet and trial balance for any dates; click an account to see its entries. */

import { useState } from "react";
import { booksApi, type ReportKey, type ReportRange, type ReportRow } from "../api";
import { money, shortDate, todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { EntryCard } from "./JournalsScreen";

const REPORTS: { key: ReportKey; label: string }[] = [
  { key: "profit-and-loss", label: "Profit and loss" },
  { key: "balance-sheet", label: "Balance sheet" },
  { key: "trial-balance", label: "Trial balance" },
];

/** The report a menu item asked for (Reporting › Balance Sheet), else the P&L. */
function openingReport(focus: ScreenProps["focus"]): ReportKey {
  return REPORTS.find((report) => report.key === focus)?.key ?? "profit-and-loss";
}

export function ReportsScreen({ isApprover, focus }: ScreenProps) {
  const today = todayIso();
  const [key, setKey] = useState<ReportKey>(openingReport(focus));
  const [dateFrom, setDateFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [dateTo, setDateTo] = useState(today);
  const [drill, setDrill] = useState<ReportRow | null>(null);
  const range: ReportRange = key === "profit-and-loss" ? { date_from: dateFrom, date_to: dateTo } : { as_of: dateTo };
  const report = useLoad(() => booksApi.report(key, range), `${key}|${dateFrom}|${dateTo}`);
  const download = useAction();
  const r = report.data;

  return (
    <div className="bkGrid" style={{ gridTemplateColumns: "minmax(420px, 1fr) minmax(420px, 1fr)" }}>
      <Card title={r?.title ?? "Report"} flow="B9 C">
        <div className="bkRow" style={{ margin: "8px 0" }}>
          {REPORTS.map((item) => (
            <button
              key={item.key}
              className={item.key === key ? "acctTab acctTabOn" : "acctTab"}
              onClick={() => {
                setKey(item.key);
                setDrill(null);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="bkRow" style={{ marginBottom: "8px" }}>
          {key === "profit-and-loss" ? (
            <input
              className="in"
              type="date"
              aria-label="From"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              style={{ width: "auto" }}
            />
          ) : null}
          <input
            className="in"
            type="date"
            aria-label={key === "profit-and-loss" ? "To" : "As of"}
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ width: "auto" }}
          />
          <button
            className="btn2"
            disabled={download.busy}
            onClick={() => download.run(() => booksApi.downloadReport(key, range))}
          >
            Download CSV
          </button>
        </div>
        <ErrorNote text={download.error} />
        <LoadState loading={report.loading} error={report.error} empty={!r}>
          {r ? (
            <table className="bkTable">
              <tbody>
                {r.sections.map((section) => (
                  <SectionRows key={section.title} section={section} onPick={setDrill} picked={drill?.account_id} />
                ))}
                {Object.entries(r.totals).map(([name, cents]) => (
                  <tr key={name}>
                    <td>
                      <b>
                        {name
                          .replace(/_cents$/, "")
                          .replace(/_/g, " ")
                          .replace(/^./, (c) => c.toUpperCase())}
                      </b>
                    </td>
                    <td className="num">
                      <b>{money(cents)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </LoadState>
      </Card>
      {drill ? (
        <AccountTransactionsCard
          row={drill}
          dateFrom={key === "profit-and-loss" ? dateFrom : "2000-01-01"}
          dateTo={dateTo}
          isApprover={isApprover}
        />
      ) : null}
    </div>
  );
}

function SectionRows({
  section,
  onPick,
  picked,
}: {
  section: { title: string; total_cents: number; rows: ReportRow[] };
  onPick: (row: ReportRow) => void;
  picked: number | undefined;
}) {
  return (
    <>
      <tr>
        <td colSpan={2} style={{ background: "var(--soft)", fontWeight: 600 }}>
          {section.title}
        </td>
      </tr>
      {section.rows.map((row) => (
        <tr key={row.account_id} style={{ background: row.account_id === picked ? "var(--sel)" : undefined }}>
          <td style={{ paddingLeft: "22px" }}>
            <button className="acctLink" onClick={() => onPick(row)}>
              {row.code} {row.name}
            </button>
          </td>
          <td className="num">{money(row.amount_cents)}</td>
        </tr>
      ))}
      <tr>
        <td>Total {section.title}</td>
        <td className="num">{money(section.total_cents)}</td>
      </tr>
    </>
  );
}

/** The drill-down: every booked line on the account in the range, with a running balance. */
function AccountTransactionsCard({
  row,
  dateFrom,
  dateTo,
  isApprover,
}: {
  row: ReportRow;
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
      <Card title={`${row.code ?? ""} ${row.name}`} flow="Account transactions">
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
