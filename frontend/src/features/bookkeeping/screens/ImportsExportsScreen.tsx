/**
 * Imports and exports: the one place for bringing past data in and taking the books out (B10 D, B8 C).
 *
 * - Start your books: what the business had on its first day here, from any program or from nothing (#589).
 * - Import a file: a form that asks what the file is (and the dates a Journal Report covers, or the account a
 *   statement is for), so the server puts it where it belongs and refuses a file of another kind. Payout CSVs are dropped in Reconcile,
 *   on the deposit they paid.
 * - Bringing the books over: the go-live steps in order, each showing what is already in the app.
 * - Compare with Xero: the balances in both, before the books move over.
 * - Exports: the chart, this year's reports as CSV, and the year-end package for the accountant.
 */

import { businessYear, yearStart } from "../../../lib/businessYear";
import { useState, type ReactNode } from "react";
import { booksApi, type StatementKey, type UploadKind, type UploadResult } from "../api";
import { todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { CompareWithXero } from "./CompareWithXero";
import { ImportChartModal } from "./chart/ImportChartModal";
import { describeUpload } from "./describeUpload";
import { isMoneyAccount } from "./moneyAccounts";
import { QuickBooksHistory } from "./starting/QuickBooksHistory";
import { StartingBalancesCard } from "./starting/StartingBalancesCard";
import { StatementAccountField } from "./StatementAccountField";
import { STATEMENT_FILES, useStatementImport } from "./statement/useStatementImport";

type ImportChoice = UploadKind | "chart" | "quickbooks_journal";

const IMPORT_CHOICES: { kind: ImportChoice; label: string; accept: string; how: string }[] = [
  {
    kind: "chart",
    label: "Chart of accounts from Xero",
    accept: ".csv",
    how: "In Xero: Accounting › Chart of accounts › Export. Opens the chart import, which shows what will change first.",
  },
  {
    kind: "xero_journal_report",
    label: "Past transactions: Xero Journal Report",
    accept: ".xlsx",
    how: "In Xero: Reporting › Journal Report for the dates below, exported to Excel. Comes in locked, as history.",
  },
  {
    kind: "quickbooks_journal",
    label: "Past transactions: QuickBooks Journal report",
    accept: ".xlsx,.csv",
    how:
      "In QuickBooks: Reports, then Journal, for all dates, exported to Excel, with the columns Date, Account, Debit " +
      "and Credit. Comes in locked, as history.",
  },
  {
    kind: "inventory_sheet",
    label: "Inventory sheet",
    accept: ".xlsx,.csv",
    how: "The Google Sheet, downloaded as Excel or CSV. If the cards are already in, it only fills in what is blank.",
  },
  {
    kind: "bank_statement",
    label: "Statement of a bank, credit card or payment app",
    accept: STATEMENT_FILES,
    how:
      "The CSV or Excel file of any account, a Venmo business profile's statement, or PayPal's Activity Download with " +
      "all transactions. The lines then wait in Reconcile.",
  },
];

const REPORT_EXPORTS: { key: StatementKey; label: string }[] = [
  { key: "profit-and-loss", label: "Profit and loss" },
  { key: "balance-sheet", label: "Balance sheet" },
  { key: "trial-balance", label: "Trial balance" },
];

export function ImportsExportsScreen({ isApprover, go }: ScreenProps) {
  const status = useLoad(() => booksApi.setupStatus());
  const s = status.data;
  return (
    <div className="bkGrid">
      <div className="startWide">
        <StartingBalancesCard isApprover={isApprover} onChanged={status.reload} />
      </div>
      <ImportForm isApprover={isApprover} onImported={status.reload} />
      <Card title="Bringing the books over" flow="B10 D">
        <LoadState loading={status.loading} error={status.error} empty={!s}>
          {s ? (
            <ol className="bkSteps">
              <Step found={s.accounts} noun="accounts" title="Chart of accounts">
                <button className="acctLink" onClick={() => go("coa")}>
                  Open the chart
                </button>
              </Step>
              {s.quickbooks_history_entries ? (
                <Step found={s.quickbooks_history_entries} noun="entries from QuickBooks" title="Past transactions" />
              ) : (
                <Step found={s.xero_history_entries} noun="journals from Xero" title="Past transactions" />
              )}
              <Step found={s.cards} noun="cards" title="Inventory sheet" />
              <Step found={s.statement_lines} noun="statement lines" title="Bank statements">
                <button className="acctLink" onClick={() => go("reconcile")}>
                  Open Reconcile
                </button>
              </Step>
            </ol>
          ) : null}
        </LoadState>
      </Card>
      <Exports />
      <CompareWithXero isApprover={isApprover} />
    </div>
  );
}

function ImportForm({ isApprover, onImported }: { isApprover: boolean; onImported: () => void }) {
  const [kind, setKind] = useState<ImportChoice>("xero_journal_report");
  const [dateFrom, setDateFrom] = useState(() => yearStart(businessYear(todayIso())));
  const [dateTo, setDateTo] = useState(todayIso());
  const [accountName, setAccountName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [chartOpen, setChartOpen] = useState(false);
  const upload = useAction();
  const accounts = useLoad(() => booksApi.accounts());
  const statement = useStatementImport(onImported);
  const moneyAccounts = (accounts.data ?? []).filter(isMoneyAccount);
  const choice = IMPORT_CHOICES.find((item) => item.kind === kind) ?? IMPORT_CHOICES[0];
  const isJournalReport = kind === "xero_journal_report";
  const isStatement = kind === "bank_statement";
  const isQuickBooks = kind === "quickbooks_journal";
  const isReady = kind === "chart" || (files.length > 0 && (!isStatement || accountName !== ""));

  function send() {
    if (kind === "chart") return setChartOpen(true);
    if (kind === "quickbooks_journal") return;
    const account = moneyAccounts.find((each) => each.name === accountName);
    setResults([]);
    if (isStatement) {
      if (account) statement.start(files, account);
      return;
    }
    const details = isJournalReport ? { dateFrom, dateTo } : {};
    upload.run(async () => {
      setResults(await booksApi.upload(files, { kind, ...details }));
      setFiles([]);
    }, onImported);
  }

  if (!isApprover) {
    return (
      <Card title="Import a file" flow="B10 D">
        <p className="bkMuted">The approver imports past data.</p>
      </Card>
    );
  }
  return (
    <Card title="Import a file" flow="B10 D">
      <div className="recCreate">
        <label className="recField recFieldWide">
          <span>What are you importing?</span>
          <select className="in" value={kind} onChange={(e) => setKind(e.target.value as ImportChoice)}>
            {IMPORT_CHOICES.map((item) => (
              <option key={item.kind} value={item.kind}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <p className="bkMuted recFieldWide">{choice.how}</p>
        {isJournalReport ? (
          <>
            <label className="recField">
              <span>From</span>
              <input className="in" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="recField">
              <span>To</span>
              <input className="in" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </label>
          </>
        ) : null}
        {isStatement ? (
          <StatementAccountField accounts={moneyAccounts} value={accountName} onChange={setAccountName} />
        ) : null}
        {kind !== "chart" && !isQuickBooks ? (
          <label className="recField recFieldWide">
            <span>File</span>
            <input
              type="file"
              accept={choice.accept}
              multiple={isStatement}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </label>
        ) : null}
      </div>
      {isQuickBooks ? (
        <QuickBooksHistory onImported={onImported} />
      ) : (
        <div className="bkRow" style={{ marginTop: "10px" }}>
          <button className="btn" disabled={upload.busy || statement.busy || !isReady} onClick={send}>
            {upload.busy || statement.busy ? "Importing…" : kind === "chart" ? "Open the chart import" : "Import"}
          </button>
        </div>
      )}
      <ErrorNote text={upload.error || (isStatement ? statement.error || accounts.error : "")} />
      {results.map((result) => (
        <div key={result.file_name} className="bkOk">
          <b>{result.file_name}</b>: {describeUpload(result)}
        </div>
      ))}
      {isStatement
        ? statement.done.map((file) => (
            <div key={file.fileName} className="bkOk">
              <b>{file.fileName}</b>: {file.text}
            </div>
          ))
        : null}
      {statement.dialog}
      {chartOpen ? (
        <ImportChartModal
          onClose={() => setChartOpen(false)}
          onImported={() => {
            setChartOpen(false);
            onImported();
          }}
        />
      ) : null}
    </Card>
  );
}

function Step({ title, found, noun, children }: { title: string; found: number; noun: string; children?: ReactNode }) {
  return (
    <li>
      <b>{title}</b>:{" "}
      <span className={found > 0 ? "bkOk" : "bkMuted"}>
        {found > 0 ? `✓ ${found.toLocaleString("en-US")} ${noun} in the app` : `not done yet, no ${noun}`}
      </span>{" "}
      {children}
    </li>
  );
}

function Exports() {
  const today = todayIso();
  const [year, setYear] = useState(() => businessYear(today));
  const download = useAction();
  const thisYear = { date_from: yearStart(businessYear(today)), date_to: today };
  return (
    <Card title="Exports" flow="B8 C">
      <div className="bkSteps">
        <div className="bkRow">
          <b>Chart of accounts</b>
          <button className="btn2" onClick={() => download.run(() => booksApi.exportChart())}>
            CSV
          </button>
          <button className="btn2" onClick={() => download.run(() => booksApi.printChart())}>
            PDF
          </button>
        </div>
        <div className="bkRow">
          <b>This year&apos;s reports (CSV)</b>
          {REPORT_EXPORTS.map((report) => (
            <button
              key={report.key}
              className="btn2"
              onClick={() =>
                download.run(() =>
                  booksApi.downloadStatement(
                    report.key,
                    report.key === "profit-and-loss" ? thisYear : { as_of: today },
                    "csv",
                  ),
                )
              }
            >
              {report.label}
            </button>
          ))}
        </div>
        <div className="bkRow">
          <b>Year-end package for the accountant</b>
          <input
            className="in"
            type="number"
            aria-label="Year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            style={{ width: "90px" }}
          />
          <button
            className="btn"
            disabled={download.busy}
            onClick={() => download.run(() => booksApi.downloadYearEnd(year))}
          >
            Download the {year} package
          </button>
        </div>
      </div>
      <ErrorNote text={download.error} />
    </Card>
  );
}
