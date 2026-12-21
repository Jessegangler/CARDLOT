/**
 * Dashboard (B11), laid out like Xero's business overview in three columns: net profit or loss and the bank
 * accounts; file import, the watchlist and sales by channel; then Tasks (what is waiting on Jesse) above cash
 * in and out. Xero's invoice and bill cards are left out: CARDLOT does not send invoices or pay bills here.
 */

import { useState } from "react";
import { booksApi, type UploadResult } from "../api";
import { todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { MoneyAccountsTable } from "./BankAccountsScreen";
import { AccountWatchlist, CashInOutChart, NetProfitYearToDate, SalesByChannel } from "./dashboard/DashboardWidgets";
import { TasksCard } from "./dashboard/TasksCard";
import { describeUpload } from "./describeUpload";
import { useMoneyAccounts } from "./moneyAccounts";

export function DashboardScreen({ go }: ScreenProps) {
  const summary = useLoad(() => booksApi.summary());
  const drafts = useLoad(() => booksApi.entries("draft"));
  const banks = useMoneyAccounts();
  const figures = useLoad(() => booksApi.dashboard());
  const reloadAll = () => [summary, drafts, banks, figures].forEach((loaded) => loaded.reload());
  const f = figures.data;
  const figuresState = { loading: figures.loading, error: figures.error, empty: !f };

  return (
    <div className="bkDashGrid">
      <div className="bkDashColumn">
        <Card title="Net profit or loss · Year to date" flow="B9 C">
          <LoadState {...figuresState}>
            {f ? (
              <NetProfitYearToDate
                yearToDate={f.profit_year_to_date}
                month={f.profit_this_month}
                today={todayIso()}
                go={go}
              />
            ) : null}
          </LoadState>
        </Card>
        <Card title="Bank accounts" flow="B7">
          <MoneyAccountsTable banks={banks} go={go} />
        </Card>
      </div>
      <div className="bkDashColumn">
        <UploadCard onImported={reloadAll} />
        <Card title="Account watchlist" flow="B9 B">
          <LoadState {...figuresState}>{f ? <AccountWatchlist accounts={f.watchlist} /> : null}</LoadState>
        </Card>
        <Card title="Sales by channel, this year" flow="B9 C">
          <LoadState {...figuresState}>{f ? <SalesByChannel sales={f.sales_by_channel} /> : null}</LoadState>
        </Card>
      </div>
      <div className="bkDashColumn">
        <LoadState
          loading={figures.loading || summary.loading}
          error={figures.error || summary.error}
          empty={!f || !summary.data}
        >
          <TasksCard
            reconcileTasks={f?.reconcile_tasks ?? []}
            payoutsWaiting={summary.data?.payouts_waiting ?? 0}
            draftsToPost={drafts.data?.length ?? 0}
            go={go}
          />
        </LoadState>
        <Card title="Cash in and out · Last 6 months" flow="B7">
          <LoadState {...figuresState}>
            {f ? (
              <>
                <CashInOutChart months={f.cash_flow} />
                <button className="btn bkCardLink" onClick={() => go("bank-accounts")}>
                  Go to Bank accounts
                </button>
              </>
            ) : null}
          </LoadState>
        </Card>
      </div>
    </div>
  );
}

/** B11 A: one or many files. The server works out what each file is and refuses anything it cannot place. */
function UploadCard({ onImported }: { onImported: () => void }) {
  const [results, setResults] = useState<UploadResult[]>([]);
  const upload = useAction();

  function send(files: FileList | null) {
    if (!files?.length) return;
    const chosen = Array.from(files);
    upload.run(async () => setResults(await booksApi.upload(chosen)), onImported);
  }

  return (
    <Card title="Import a file" flow="B11 A">
      <label
        className="bkDrop"
        style={{ display: "block", boxSizing: "border-box", cursor: "pointer", margin: "8px 0" }}
      >
        {upload.busy ? "Importing…" : "Choose files to import"}
        <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
          eBay payout CSV · bank statement CSV · Xero Journal Report · inventory sheet (.xlsx)
        </span>
        <input
          type="file"
          multiple
          accept=".csv,.xlsx"
          style={{ display: "none" }}
          disabled={upload.busy}
          onChange={(e) => {
            send(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      <ErrorNote text={upload.error} />
      {results.map((result) => (
        <div key={result.file_name} style={{ fontSize: "13px", padding: "2px 0" }}>
          <b>{result.file_name}</b>: {describeUpload(result)}
        </div>
      ))}
    </Card>
  );
}
