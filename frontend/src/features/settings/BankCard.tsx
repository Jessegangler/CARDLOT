// The bank on the Connections page (#463): two ways to bring its transactions in, signing in or a file. Both are shown in
// full until one is used. After that there is one line for each bank, and the ways are behind "Change or add a bank".

import { useState, type ReactNode } from "react";
import { BANK_ACCOUNTS, goTo } from "../../lib/goTo";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { booksApi } from "../bookkeeping/api";
import { bankAccountLabel, shortDate } from "../bookkeeping/format";
import { isMoneyAccount } from "../bookkeeping/screens/moneyAccounts";
import { LoadState } from "../bookkeeping/ui";
import { useLoad } from "../bookkeeping/useLoad";
import { FILE_NAMES } from "../../lib/connections";
import { loadFiles, type ConnectionState } from "./connectionsApi";
import { DropBox } from "./DropBox";

interface Props {
  row: ConnectionState;
  /** "Connect your bank", or what fixes it. Null when nobody here can. */
  signIn: ReactNode;
  /** Opens the guide for one more bank. */
  addBank: () => void;
  reload: () => void;
}

export function BankCard({ row, signIn, addBank, reload }: Props) {
  const [showsWays, setShowsWays] = useState(false);
  const [showsFile, setShowsFile] = useState(false);
  const isNew = row.state === "not_connected";
  const mayBringFiles = can("keep_books");
  const fileButton = (label: string) =>
    mayBringFiles && !showsFile ? (
      <button className="btn2" onClick={() => setShowsFile(true)}>
        {label}
      </button>
    ) : null;

  const ways = (
    <div className="bank-ways">
      <div>
        <b>Sign in to your bank</b>
        <p className="set-about">
          New transactions come in by themselves. It takes about 3 minutes, and CARDLOT can&apos;t move money.
        </p>
        {isNew ? (
          (signIn ?? <p className="set-about">This can&apos;t be connected yet. A file always works.</p>)
        ) : row.can_sign_in && can("connect") ? (
          <button className="btn" onClick={addBank}>
            Sign in to a bank
          </button>
        ) : (
          signIn
        )}
      </div>
      <div>
        <b>Upload a bank file</b>
        <p className="set-about">
          You download a file at your bank now and then, and drop it in here. Also for older statements.
        </p>
        {fileButton("Upload a bank file")}
      </div>
    </div>
  );
  const nowInUse = (
    <>
      {row.state === "by_file" ? <LastFile key={String(row.checked_at)} /> : <Banks />}
      {row.state === "broken" ? (
        <>
          <p>{row.problem}</p>
          {signIn}
          {fileButton("Upload a file for the days in between")}
        </>
      ) : null}
      {row.state === "by_file" ? fileButton("Upload the next one") : null}
    </>
  );
  // The place for the file stays the same one when the first file changes the state, so what it says stays too.
  return (
    <section className={`card connection-card bank-card connection-card-${row.state}`} aria-label="Your bank">
      <h3>{isNew ? "Your bank: two ways" : "Your bank"}</h3>
      <div className="bank-now">{isNew || showsWays ? ways : nowInUse}</div>
      {showsFile ? <BankFile reload={reload} /> : null}
      {isNew ? null : showsWays ? (
        <div className="guide-buttons">
          <button className="btn2" onClick={() => goTo(BANK_ACCOUNTS)}>
            See or disconnect your banks
          </button>
          <button className="btn2" onClick={() => setShowsWays(false)}>
            Close
          </button>
        </div>
      ) : can("connect") || mayBringFiles ? (
        <button className="linkish" onClick={() => setShowsWays(true)}>
          Change or add a bank
        </button>
      ) : null}
    </section>
  );
}

/** One line for each bank. */
function Banks() {
  const { data } = useLoad(() => booksApi.bankConnections());
  return (
    <ul className="connections-lines">
      {(data?.connections ?? []).map((bank) => (
        <li key={bank.id}>
          <span className="connection-words">
            <b>
              {bank.error ? "!" : "✓"} {bank.institution_name}{" "}
              {bank.bank_account_mask ? `xxxx${bank.bank_account_mask}` : ""}
            </b>{" "}
            {bank.last_synced_at ? `Last checked ${whenInWords(bank.last_synced_at)}.` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

const whenInWords = (moment: string) =>
  serverTime(moment).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

function LastFile() {
  const last = useLoad(loadFiles).data?.find((each) => each.key === "bank");
  if (!last?.newest || !last.brought_in) return null;
  const day = serverTime(last.brought_in).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return (
    <p>
      <b>Last file: {day}</b>, up to {shortDate(last.newest)}.
    </p>
  );
}

/** From the steps of #520, for any bank. */
const AT_THE_BANK = [
  "Sign in on your bank's own website, on a computer. The phone app often has no download.",
  "Open one account, and find its transactions. Look for “Download” or “Export”, sometimes under “More”.",
  "Pick the dates. Start a few days before the end of your last file: what is in already is skipped.",
  "Choose “CSV”, which some banks call “Comma delimited” or “Spreadsheet”. Not a PDF.",
];
const APPS = [FILE_NAMES.paypal.name, FILE_NAMES.venmo.name];

function BankFile({ reload }: { reload: () => void }) {
  const accounts = useLoad(() => booksApi.accounts());
  const [pickedId, setPickedId] = useState<number | null>(null);
  const banks = (accounts.data ?? []).filter((each) => isMoneyAccount(each) && !APPS.includes(each.name));
  const account = banks.find((each) => each.id === pickedId) ?? (banks.length === 1 ? banks[0] : undefined);
  return (
    <div className="guide-box">
      <b>1. Get the file</b>
      <ul className="guide-list">
        {AT_THE_BANK.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      <b>2. Drop it here</b>
      <LoadState loading={accounts.loading} error={accounts.error} empty={!accounts.data}>
        {banks.length === 0 ? (
          <>
            <p>Your books have no bank account or credit card yet. Add one first.</p>
            <button className="btn" onClick={() => goTo(BANK_ACCOUNTS)}>
              Open Bank accounts
            </button>
          </>
        ) : null}
        {banks.length > 1 ? (
          <label>
            <span className="lbl">Which account is it from?</span>
            <select
              className="in"
              value={account?.id ?? ""}
              onChange={(event) => setPickedId(Number(event.target.value))}
            >
              <option value="">Choose an account</option>
              {banks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bankAccountLabel(bank)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {account ? <DropBox key={account.id} account={account} reload={reload} /> : null}
      </LoadState>
    </div>
  );
}
