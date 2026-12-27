/** Account Transactions (B9 C): everything booked to one account or to all, and a click opens the whole entry. */

import { Fragment, useState } from "react";
import { booksApi, type AccountActivity } from "../../api";
import { accountingAmount, accountLabel, shortDate } from "../../format";
import { Card, ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { EntryCard } from "../EntryCard";
import { quickRange, YEAR_TO_DATE, type DateRange } from "./reportDates";
import { DatePicker, ExportButtons } from "./ReportToolbar";

const COLUMN_COUNT = 7;

/** `accountId` and `dates` are what the report opens on, when a number on another report was clicked. */
export function AccountTransactionsReport({
  accountId: openingAccountId,
  dates,
  isApprover,
}: {
  accountId?: number;
  dates?: DateRange;
  isApprover: boolean;
}) {
  const accounts = useLoad(() => booksApi.accounts());
  const [accountId, setAccountId] = useState(openingAccountId);
  const [range, setRange] = useState<DateRange>(() => dates ?? quickRange(YEAR_TO_DATE, new Date()));
  const download = useAction();
  const hasDates = Boolean(range.from && range.to);
  const report = useLoad(
    () => (hasDates ? booksApi.accountActivity(accountId, range.from, range.to) : Promise.resolve([])),
    `${accountId}|${range.from}|${range.to}`,
  );

  return (
    <Card title="Account Transactions" flow="B9 C">
      <div className="bkRow rptToolbar">
        <label className="rptControl">
          Account
          <select
            className="in"
            value={accountId ?? ""}
            onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : undefined)}
          >
            <option value="">All accounts</option>
            {(accounts.data ?? []).map((account) => (
              <option key={account.id} value={account.id}>
                {accountLabel(account)}
              </option>
            ))}
          </select>
        </label>
        <DatePicker range={range} onChange={setRange} />
        <span style={{ flex: "1" }}></span>
        <ExportButtons
          busy={download.busy || !hasDates}
          onExport={(format) =>
            download.run(() => booksApi.downloadAccountActivity(accountId, range.from, range.to, format))
          }
        />
      </div>
      <ErrorNote text={download.error || accounts.error} />
      <LoadState
        loading={report.loading}
        error={report.error}
        empty={report.data === null ? undefined : report.data.length === 0}
        emptyText={hasDates ? "Nothing booked in these dates." : "Pick the dates."}
      >
        <div className="rptScroll">
          <table className="bkTable rptTable bkStack">
            <thead>
              <tr>
                <th>Date</th>
                <th>Contact</th>
                <th>Description</th>
                <th className="num">Debit</th>
                <th className="num">Credit</th>
                <th className="num">Running balance</th>
                <th>Related account</th>
              </tr>
            </thead>
            <tbody>
              {(report.data ?? []).map((activity) => (
                <ActivityRows
                  key={activity.account_id}
                  activity={activity}
                  isApprover={isApprover}
                  onChanged={report.reload}
                />
              ))}
            </tbody>
          </table>
        </div>
      </LoadState>
    </Card>
  );
}

function ActivityRows({
  activity,
  isApprover,
  onChanged,
}: {
  activity: AccountActivity;
  isApprover: boolean;
  onChanged: () => void;
}) {
  // By place in the list: an entry can have several lines on one account.
  const [openRow, setOpenRow] = useState<number | null>(null);
  return (
    <>
      <tr className="rpt-heading">
        <td colSpan={COLUMN_COUNT}>{activity.label}</td>
      </tr>
      <BalanceRow label="Opening balance" cents={activity.opening_balance_cents} />
      {activity.rows.map((row, index) => (
        <Fragment key={index}>
          <tr className="jrnRow" onClick={() => setOpenRow(index === openRow ? null : index)}>
            <td style={{ whiteSpace: "nowrap" }}>
              <button
                className="acctLink"
                aria-expanded={index === openRow}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenRow(index === openRow ? null : index);
                }}
              >
                {shortDate(row.entry_date)}
              </button>
            </td>
            <td>{row.contact}</td>
            <td className="bkStackName">
              {row.reference}
              {row.description && !row.reference.includes(row.description) ? (
                <div className="bkMuted">{row.description}</div>
              ) : null}
            </td>
            <td className="num" data-label="Debit">
              {row.debit_cents ? accountingAmount(row.debit_cents) : ""}
            </td>
            <td className="num" data-label="Credit">
              {row.credit_cents ? accountingAmount(row.credit_cents) : ""}
            </td>
            <td className="num" data-label="Balance">
              {accountingAmount(row.running_balance_cents)}
            </td>
            <td className="bkMuted" title={row.related_accounts.join(", ")}>
              {relatedAccounts(row.related_accounts)}
            </td>
          </tr>
          {index === openRow ? (
            <tr>
              <td colSpan={COLUMN_COUNT} className="jrnOpen">
                <div className="jrnDetail">
                  <EntryCard entryId={row.entry_id} isApprover={isApprover} onChanged={onChanged} />
                </div>
              </td>
            </tr>
          ) : null}
        </Fragment>
      ))}
      <tr className="rpt-total">
        <td colSpan={3}>Total {activity.label}</td>
        <td className="num" data-label="Debit">
          {accountingAmount(activity.debit_cents)}
        </td>
        <td className="num" data-label="Credit">
          {accountingAmount(activity.credit_cents)}
        </td>
        <td colSpan={2}></td>
      </tr>
      <BalanceRow label="Closing balance" cents={activity.closing_balance_cents} />
    </>
  );
}

function BalanceRow({ label, cents }: { label: string; cents: number }) {
  return (
    <tr className="rpt-total">
      <td colSpan={5}>{label}</td>
      <td className="num">{accountingAmount(cents)}</td>
      <td></td>
    </tr>
  );
}

/** An eBay payout touches half a dozen accounts: the first one names it, and a click on the row shows them all. */
function relatedAccounts(accounts: string[]): string {
  const [first = "", ...others] = accounts;
  return others.length ? `${first} and ${others.length} more` : first;
}
