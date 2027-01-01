// The step of the bank's guide (#440): which account in CARDLOT, the bank's own sign-in page, and which account there.

import { useState } from "react";
import { BANK_ACCOUNTS, CHART_OF_ACCOUNTS, goTo } from "../../lib/goTo";
import { booksApi, type Account, type BankConnection } from "../bookkeeping/api";
import { bankAccountLabel } from "../bookkeeping/format";
import { ChooseBankAccount } from "../bookkeeping/screens/BankFeedCard";
import { ErrorNote } from "../bookkeeping/ui";
import { useBankSignIn } from "../bookkeeping/useBankSignIn";
import { useLoad } from "../bookkeeping/useLoad";
import type { OwnStepProps } from "./ConnectionGuide";

export function BankSignInStep({ right }: OwnStepProps) {
  const accounts = useLoad(() => booksApi.accounts());
  const feeds = useLoad(() => booksApi.bankConnections());
  const error = accounts.error || feeds.error;
  if (error) return <ErrorNote text={error} />;
  if (!accounts.data || !feeds.data) return <p>Loading…</p>;
  const { connections } = feeds.data;
  const endedOnes = connections.filter((each) => each.needs_sign_in).map((each) => each.account_id);
  const connected = connections.map((each) => each.account_id);
  const banks = accounts.data.filter((account) => account.is_bank && account.active);
  // One whose sign-in ended comes first: that is what someone is here for.
  const open = [
    ...banks.filter((bank) => endedOnes.includes(bank.id)),
    ...banks.filter((bank) => !connected.includes(bank.id)),
  ];
  const undecided = connections.find((each) => each.needs_account_choice);
  if (undecided) return <ChooseBankAccount connection={undecided} isApprover onChosen={right} />;
  if (open.length === 0) {
    return banks.length ? (
      <div className="guide-box">
        <b>Every bank account you have in CARDLOT is connected already.</b>
        <p>Under Bank accounts you can check one now, or disconnect it.</p>
        <button className="btn2" onClick={() => goTo(BANK_ACCOUNTS)}>
          Open Bank accounts
        </button>
      </div>
    ) : (
      <div className="guide-box">
        <b>CARDLOT has no bank account to put the transactions in yet.</b>
        <p>Add one in your chart of accounts first. Then come back here.</p>
        <button className="btn2" onClick={() => goTo(CHART_OF_ACCOUNTS)}>
          Open the chart of accounts
        </button>
      </div>
    );
  }
  return <SignIn accounts={open} endedOnes={endedOnes} right={right} />;
}

interface SignInProps extends OwnStepProps {
  accounts: Account[];
  /** The accounts whose sign-in at the bank ended. */
  endedOnes: number[];
}

function SignIn({ accounts, endedOnes, right }: SignInProps) {
  const [accountId, setAccountId] = useState(accounts[0].id);
  const [startDate, setStartDate] = useState("");
  const [undecided, setUndecided] = useState<BankConnection | null>(null);
  const { link, openBankPage, busy, error } = useBankSignIn(accountId, startDate, (bank) =>
    bank.needs_account_choice ? setUndecided(bank) : right(),
  );
  if (undecided) return <ChooseBankAccount connection={undecided} isApprover onChosen={right} />;
  if (link) {
    return (
      <div className="guide-box" role="status">
        <b>Finish signing in on the page that just opened.</b>
        <p>This page goes on by itself when you are done there.</p>
        <p>
          No new page?{" "}
          <a href={link.url} target="_blank" rel="noreferrer">
            Open the bank&apos;s page
          </a>
        </p>
      </div>
    );
  }
  return (
    <div className="guide-box">
      <label>
        <span className="lbl">Account in CARDLOT</span>
        <select className="in" value={accountId} onChange={(event) => setAccountId(Number(event.target.value))}>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {bankAccountLabel(account)}
            </option>
          ))}
        </select>
      </label>
      {endedOnes.includes(accountId) ? null : (
        <label>
          <span className="lbl">Bring in transactions from (optional)</span>
          <input className="in" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          <span className="set-about">
            Left empty: from your last imported statement line, or the first of this month.
          </span>
        </label>
      )}
      <ErrorNote text={error} />
      <button className="btn" disabled={busy} onClick={openBankPage}>
        Go to the bank&apos;s page ↗
      </button>
    </div>
  );
}
