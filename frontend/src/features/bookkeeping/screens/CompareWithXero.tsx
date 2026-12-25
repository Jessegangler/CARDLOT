/**
 * Compare with Xero (issue #140): Xero's Journal Report next to the books, account by account, the ones that differ
 * first. It only compares: the server saves nothing from the file.
 */

import { Fragment, useState } from "react";
import { businessYear, yearStart } from "../../../lib/businessYear";
import { booksApi, type AccountComparison, type ComparedEntry, type XeroComparison } from "../api";
import { accountingAmount, accountLabel, lastMonthEndIso, shortDate } from "../format";
import { Card, ErrorNote } from "../ui";
import { useAction } from "../useLoad";

const COLUMNS = 7;

export function CompareWithXero({ isApprover }: { isApprover: boolean }) {
  const [dateTo, setDateTo] = useState(lastMonthEndIso);
  const [dateFrom, setDateFrom] = useState(() => yearStart(businessYear(lastMonthEndIso())));
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<XeroComparison | null>(null);
  const comparing = useAction();

  function compare() {
    if (!file) return;
    setResult(null);
    comparing.run(async () => setResult(await booksApi.compareWithXero(file, dateFrom, dateTo)));
  }

  return (
    <Card title="Compare with Xero" flow="B10 D">
      {isApprover ? (
        <>
          <p className="bkMuted">
            In Xero: Reporting › Journal Report, from the first day of your books to the day to compare, exported to
            Excel. This only compares. Nothing is imported or changed.
          </p>
          <div className="recCreate">
            <label className="recField">
              <span>First day of your books</span>
              <input className="in" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="recField">
              <span>Compare on</span>
              <input className="in" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </label>
            <label className="recField recFieldWide">
              <span>Xero Journal Report</span>
              <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <button
            className="btn xeroCompareButton"
            disabled={comparing.busy || !file || !dateFrom || !dateTo}
            onClick={compare}
          >
            {comparing.busy ? "Comparing…" : "Compare"}
          </button>
          <ErrorNote text={comparing.error} />
          {result ? <Result result={result} /> : null}
        </>
      ) : (
        <p className="bkMuted">The approver compares the books with Xero.</p>
      )}
    </Card>
  );
}

function Result({ result }: { result: XeroComparison }) {
  const different = result.accounts.filter((account) => !account.matches).length;
  const month = monthName(result.date_to);
  return (
    <div className="xeroCompare">
      <p role="status" className={different === 0 ? "bkOk" : "bkBad"}>
        {different === 0
          ? `✓ All ${result.accounts.length} accounts match to the cent on ${shortDate(result.date_to)}.`
          : `${different} of ${result.accounts.length} accounts do not match on ${shortDate(result.date_to)}.`}
      </p>
      <p className="bkMuted">
        The file has journals from {shortDate(result.first_journal_date)} to {shortDate(result.last_journal_date)}.
        Amounts are debits minus credits, so income and money owed are in brackets.
      </p>
      <div className="xeroCompareScroll wide-table">
        <table className="bkTable">
          <thead>
            <tr>
              <th rowSpan={2}>Account</th>
              <th colSpan={3} className="num">
                Balance on {shortDate(result.date_to)}
              </th>
              <th colSpan={3} className="num">
                {month} alone
              </th>
            </tr>
            <tr>
              {["Balance", month].map((part) => (
                <Fragment key={part}>
                  <th className="num">Xero</th>
                  <th className="num">CARDLOT</th>
                  <th className="num">Difference</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.accounts.map((account) => (
              <AccountRows key={`${account.code}|${account.name}`} account={account} month={month} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AccountRows({ account, month }: { account: AccountComparison; month: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr>
        <td>
          {accountLabel(account)}
          <OnlyIn account={account} />
          {account.matches ? null : (
            <button className="acctLink" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Show"} {month}
            </button>
          )}
        </td>
        <td className="num">{accountingAmount(account.xero.balance_cents)}</td>
        <td className="num">{accountingAmount(account.cardlot.balance_cents)}</td>
        <Difference cents={account.difference_cents} />
        <td className="num">{accountingAmount(account.xero.month_cents)}</td>
        <td className="num">{accountingAmount(account.cardlot.month_cents)}</td>
        <Difference cents={account.month_difference_cents} />
      </tr>
      {open ? (
        <tr>
          <td colSpan={COLUMNS}>
            {account.month_difference_cents === 0 ? (
              <p className="bkMuted">{month} agrees, so this difference is from before then.</p>
            ) : null}
            <div className="xeroCompareSides">
              <Entries title={`Xero, ${month}`} entries={account.xero_entries} otherSide="CARDLOT" />
              <Entries title={`CARDLOT, ${month}`} entries={account.cardlot_entries} otherSide="Xero" />
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function OnlyIn({ account }: { account: AccountComparison }) {
  if (account.in_xero && account.in_cardlot) return null;
  return <span className="bkMuted"> · only in {account.in_xero ? "Xero" : "CARDLOT"} </span>;
}

function Difference({ cents }: { cents: number }) {
  return <td className={cents === 0 ? "num bkOk" : "num bkBad"}>{cents === 0 ? "✓" : accountingAmount(cents)}</td>;
}

/** One side's entries. An amount the other side does not have is where to look first. */
function Entries({ title, entries, otherSide }: { title: string; entries: ComparedEntry[]; otherSide: string }) {
  return (
    <div>
      <b>{title}</b>
      {entries.length === 0 ? <p className="bkMuted">No entries.</p> : null}
      <ul>
        {entries.map((entry, index) => (
          <li key={index}>
            <span>
              {shortDate(entry.entry_date)} · {entry.reference}
              {entry.has_match ? null : <span className="bkBad"> · not in {otherSide}</span>}
            </span>
            <span className="num">{accountingAmount(entry.amount_cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "2026-12-31" -> "December". */
function monthName(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "long" });
}
