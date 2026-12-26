/**
 * Start your books (#589): whatever a business used before, it begins here with what it had on one day. From
 * QuickBooks, Xero or a spreadsheet that is a file; without books it is a few questions.
 */

import { useState } from "react";
import { uses } from "../../../../lib/features";
import { booksApi, type StartInput, type StartingBalances } from "../../api";
import { money, shortDate, todayIso } from "../../format";
import { Card, ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { BalancesFromFile } from "./BalancesFromFile";
import { BalancesTyped } from "./BalancesTyped";
import { addDays, type Chart } from "./startLogic";

type CameFrom = "quickbooks" | "xero" | "spreadsheet" | "nothing";

const CAME_FROM: { key: CameFrom; label: string; how: string }[] = [
  {
    key: "quickbooks",
    label: "QuickBooks",
    how:
      "In QuickBooks: Reports, then Trial Balance (in Desktop it is under Accountant & Taxes). Set it to the last day " +
      "you used QuickBooks and export it to Excel. Do you want every past entry too? Then use the QuickBooks Journal " +
      "report under Import a file instead of this.",
  },
  {
    key: "xero",
    label: "Xero",
    how:
      "In Xero: Reporting, then Trial Balance, for the last day you used Xero, exported to Excel. Do you want every " +
      "past entry too? Then use the Xero Journal Report under Import a file instead of this.",
  },
  {
    key: "spreadsheet",
    label: "A spreadsheet, Wave or another program",
    how:
      "A file with the name of each account and how much was in it on one day. Many programs call it a trial balance. " +
      "A list of what came in and went out is not enough: choose “I have no books yet” for that.",
  },
  { key: "nothing", label: "I have no books yet", how: "Fill in what the business had on the day before you start." },
];

export function StartingBalancesCard({ isApprover, onChanged }: { isApprover: boolean; onChanged: () => void }) {
  const status = useLoad(() => booksApi.startingBalances());
  const accounts = useLoad(() => booksApi.accounts());
  const options = useLoad(() => booksApi.accountOptions());
  const loaded = status.data && accounts.data && options.data;

  function changed() {
    status.reload();
    accounts.reload();
    onChanged();
  }

  return (
    <Card title="Start your books">
      <LoadState
        loading={status.loading || accounts.loading || options.loading}
        error={status.error || accounts.error || options.error}
        empty={!loaded}
      >
        {status.data && accounts.data && options.data ? (
          <Content
            status={status.data}
            chart={{ accounts: accounts.data, kindByType: options.data.kind_by_type }}
            isApprover={isApprover}
            onChanged={changed}
          />
        ) : null}
      </LoadState>
    </Card>
  );
}

interface ContentProps {
  status: StartingBalances;
  chart: Chart;
  isApprover: boolean;
  onChanged: () => void;
}

function Content({ status, chart, isApprover, onChanged }: ContentProps) {
  if (status.balance_date) return <Started status={status} isApprover={isApprover} onChanged={onChanged} />;
  if (status.why_not) return <p className="bkMuted">{status.why_not}</p>;
  if (!isApprover) return <p className="bkMuted">The approver starts the books.</p>;
  if (!chart.accounts.length) return <NoChart onChanged={onChanged} />;
  return <Choose status={status} chart={chart} onChanged={onChanged} />;
}

function NoChart({ onChanged }: { onChanged: () => void }) {
  const fill = useAction();
  return (
    <>
      <p className="bkMuted">
        CARDLOT needs its list of accounts first. You can change it later, and the accounts you bring along are added.
      </p>
      <button
        className="btn"
        disabled={fill.busy}
        onClick={() => fill.run(() => booksApi.addRecommendedAccounts(false), onChanged)}
      >
        Add CARDLOT&apos;s accounts
      </button>
      <ErrorNote text={fill.error} />
    </>
  );
}

function Choose({ status, chart, onChanged }: Omit<ContentProps, "isApprover">) {
  const [cameFrom, setCameFrom] = useState<CameFrom>("quickbooks");
  const [firstDay, setFirstDay] = useState(() => `${todayIso().slice(0, 7)}-01`);
  const saving = useAction();
  const how = CAME_FROM.find((each) => each.key === cameFrom)?.how;
  const balanceDate = firstDay ? addDays(firstDay, -1) : "";

  function save(input: Omit<StartInput, "balance_date">) {
    saving.run(() => booksApi.startBooks({ ...input, balance_date: balanceDate }), onChanged);
  }

  const form = { chart, balanceDate, busy: saving.busy, onSave: save };
  return (
    <>
      <div className="recCreate">
        <label className="recField">
          <span>Where are your books now?</span>
          <select
            className="in"
            value={cameFrom}
            onChange={(e) => {
              setCameFrom(e.target.value as CameFrom);
              saving.clearError();
            }}
          >
            {CAME_FROM.map((each) => (
              <option key={each.key} value={each.key}>
                {each.label}
              </option>
            ))}
          </select>
        </label>
        <label className="recField">
          <span>First day in CARDLOT</span>
          <input
            className="in"
            type="date"
            max={todayIso()}
            value={firstDay}
            onChange={(e) => setFirstDay(e.target.value)}
          />
        </label>
        <p className="bkMuted recFieldWide">
          {how} {balanceDate ? <b>CARDLOT needs what you had at the end of {shortDate(balanceDate)}.</b> : null}
        </p>
      </div>
      {cameFrom === "nothing" ? (
        <BalancesTyped {...form} status={status} />
      ) : (
        <BalancesFromFile {...form} onDate={(asOf) => setFirstDay(addDays(asOf, 1))} />
      )}
      <ErrorNote text={saving.error} />
    </>
  );
}

function Started({ status, isApprover, onChanged }: Omit<ContentProps, "chart">) {
  const [asking, setAsking] = useState(false);
  const undoing = useAction();
  const difference = status.inventory_difference_cents;
  return (
    <>
      <p className="bkOk" role="status">
        ✓ Your books start on {shortDate(addDays(status.balance_date ?? "", 1))}.
      </p>
      <details>
        <summary>What you started with: {status.lines.length} accounts</summary>
        <div className="startScroll wide-table">
          <table className="bkTable">
            <thead>
              <tr>
                <th>Account</th>
                <th className="num">Debit</th>
                <th className="num">Credit</th>
              </tr>
            </thead>
            <tbody>
              {status.lines.map((line, index) => (
                <tr key={index}>
                  <td>{line.account}</td>
                  <td className="num">{line.debit_cents ? money(line.debit_cents) : ""}</td>
                  <td className="num">{line.credit_cents ? money(line.credit_cents) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {difference ? (
        <p className="acctWarn">
          The books have {money(Math.abs(difference))} {difference > 0 ? "more" : "less"} in card inventory than your
          cards cost. Bring in the cards that are missing, or check their cost.
        </p>
      ) : null}
      <p className="bkMuted">
        Did you add a new bank account? Pick it in Settings › My business, so sales land there. Money from an earlier
        sale that arrives now, such as {uses("ebay") ? "an eBay payout" : "a late payout"}, goes to Accounts Receivable
        in Reconcile. Don&apos;t add its payout file, or the sale counts twice.
      </p>
      {status.why_not ? <p className="bkMuted">{status.why_not}</p> : null}
      {isApprover && !status.why_not ? (
        asking ? (
          <div className="bkRow">
            <span>Take these balances out of the books?</span>
            <button
              className="btn"
              disabled={undoing.busy}
              onClick={() => undoing.run(() => booksApi.undoStartingBalances(), onChanged)}
            >
              Yes, undo them
            </button>
            <button className="btn2" onClick={() => setAsking(false)}>
              Keep them
            </button>
          </div>
        ) : (
          <button className="btn2" onClick={() => setAsking(true)}>
            Undo and start again
          </button>
        )
      ) : null}
      <ErrorNote text={undoing.error} />
    </>
  );
}
