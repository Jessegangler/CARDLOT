/** Dashboard (B11): drop files, see each money account and everything waiting on Jesse. */

import { useState } from "react";
import { booksApi, type UploadResult } from "../api";
import { accountLabel, money, shortDate } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

export function DashboardScreen({ go }: ScreenProps) {
  const summary = useLoad(() => booksApi.summary());
  const drafts = useLoad(() => booksApi.entries("draft"));
  const payouts = useLoad(() => booksApi.payouts("draft"));
  const banks = useLoad(async () => {
    const accounts = (await booksApi.accounts()).filter((account) => account.is_bank && account.active);
    return Promise.all(accounts.map(async (account) => ({ account, books: await booksApi.reconcile(account.id) })));
  });
  const reloadAll = () => [summary, drafts, payouts, banks].forEach((loaded) => loaded.reload());

  return (
    <div className="bkGrid">
      <UploadCard onImported={reloadAll} />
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
      <Card title="Money accounts" flow="B7">
        <LoadState loading={banks.loading} error={banks.error} empty={banks.data?.length === 0}>
          <table className="bkTable">
            <thead>
              <tr>
                <th>Account</th>
                <th className="num">Statement</th>
                <th className="num">In CARDLOT</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(banks.data ?? []).map(({ account, books }) => (
                <tr key={account.id}>
                  <td>{accountLabel(account)}</td>
                  <td className="num" title={books.statement_date ? `On ${shortDate(books.statement_date)}` : ""}>
                    {books.statement_balance_cents === null ? "no statement yet" : money(books.statement_balance_cents)}
                  </td>
                  <td className="num">{money(books.book_balance_cents)}</td>
                  <td>
                    {books.unmatched_lines.length ? (
                      <button className="acctLink" onClick={() => go("reconcile", account.id)}>
                        Reconcile {books.unmatched_lines.length}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
