/**
 * Dashboard (B11), like Xero's business overview: what is waiting on Jesse, file import, the bank accounts,
 * profit and loss, cash in and out, sales by channel, the account watchlist and the payouts to review.
 */

import { useState } from "react";
import { booksApi, type UploadResult } from "../api";
import { money, shortDate } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { MoneyAccountsTable } from "./BankAccountsScreen";
import { AccountWatchlist, CashInOutChart, ProfitAndLossTable, SalesByChannel } from "./dashboard/DashboardWidgets";
import { useMoneyAccounts } from "./moneyAccounts";

export function DashboardScreen({ go }: ScreenProps) {
  const summary = useLoad(() => booksApi.summary());
  const drafts = useLoad(() => booksApi.entries("draft"));
  const payouts = useLoad(() => booksApi.payouts("draft"));
  const banks = useMoneyAccounts();
  const figures = useLoad(() => booksApi.dashboard());
  const reloadAll = () => [summary, drafts, payouts, banks, figures].forEach((loaded) => loaded.reload());
  const f = figures.data;

  return (
    <div className="bkDashGrid">
      <Card title="Waiting on you" flow="B11">
        <LoadState loading={summary.loading} error={summary.error} empty={!summary.data}>
          <ul style={{ margin: "8px 0", paddingLeft: "18px" }}>
            <li>
              <button className="acctLink" onClick={() => go("payouts")}>
                {summary.data?.payouts_waiting ?? 0} payouts to review
              </button>
            </li>
            <li>
              <button className="acctLink" onClick={() => go("reconcile")}>
                {summary.data?.feed_lines_unmatched ?? 0} statement lines to reconcile
              </button>
            </li>
            <li>
              <button className="acctLink" onClick={() => go("journals")}>
                {drafts.data?.length ?? 0} draft entries to post
              </button>
            </li>
          </ul>
        </LoadState>
      </Card>
      <UploadCard onImported={reloadAll} />
      <Card title="Bank accounts" flow="B7">
        <MoneyAccountsTable banks={banks} go={go} />
      </Card>
      <Card title="Profit and loss" flow="B9 C">
        <LoadState loading={figures.loading} error={figures.error} empty={!f}>
          {f ? <ProfitAndLossTable month={f.profit_this_month} yearToDate={f.profit_year_to_date} go={go} /> : null}
        </LoadState>
      </Card>
      <Card title="Cash in and out" flow="B7">
        <LoadState loading={figures.loading} error={figures.error} empty={!f}>
          {f ? <CashInOutChart months={f.cash_flow} /> : null}
        </LoadState>
      </Card>
      <Card title="Sales by channel, this year" flow="B9 C">
        <LoadState loading={figures.loading} error={figures.error} empty={!f}>
          {f ? <SalesByChannel sales={f.sales_by_channel} /> : null}
        </LoadState>
      </Card>
      <Card title="Account watchlist" flow="B9 B">
        <LoadState loading={figures.loading} error={figures.error} empty={!f}>
          {f ? <AccountWatchlist accounts={f.watchlist} /> : null}
        </LoadState>
      </Card>
      <Card title="Payouts to review" flow="B2">
        <LoadState
          loading={payouts.loading}
          error={payouts.error}
          empty={payouts.data?.length === 0}
          emptyText="No payouts waiting."
        >
          {(payouts.data ?? []).map((payout) => (
            <div key={payout.id} className="bkRow" style={{ justifyContent: "space-between", padding: "4px 0" }}>
              <button className="acctLink" onClick={() => go("payouts", payout.id)}>
                {payout.channel} payout {payout.payout_ref}
              </button>
              <span className="bkMuted">{shortDate(payout.deposit_date)}</span>
              <b className="num">{money(payout.net_cents)}</b>
            </div>
          ))}
        </LoadState>
      </Card>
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

function describeUpload(result: UploadResult): string {
  if (result.summary) return result.summary;
  if (result.payouts.length) {
    const waiting = result.payouts.filter((payout) => payout.status === "draft").length;
    return `${result.payouts.length} payout(s) imported${waiting ? `, ${waiting} waiting for review` : ", posted"}.`;
  }
  return `${result.feed_lines_added} statement lines added, ${result.feed_lines_skipped} already imported.`;
}
