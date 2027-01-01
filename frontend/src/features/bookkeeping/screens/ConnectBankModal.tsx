/**
 * Connect bank account, or sign in again: opens the bank's sign-in page in a new tab (useBankSignIn.ts).
 */

import { useState } from "react";
import type { Account } from "../api";
import { bankAccountLabel } from "../format";
import { ErrorNote, Field, Modal } from "../ui";
import { useBankSignIn } from "../useBankSignIn";

export function ConnectBankModal({
  accounts,
  again,
  onClose,
  onConnected,
}: {
  accounts: Account[];
  /** Signing in again on a connection that exists: the account is fixed and keeps its start date. */
  again: boolean;
  onClose: () => void;
  onConnected: () => void;
}) {
  const [accountId, setAccountId] = useState(accounts[0].id);
  const [startDate, setStartDate] = useState("");
  const { link, openBankPage, busy, error } = useBankSignIn(accountId, startDate, onConnected);

  return (
    <Modal
      title={again ? "Sign in to the bank again" : "Connect bank account"}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          {link ? null : (
            <button className="btn" disabled={busy} onClick={openBankPage}>
              Go to the bank's page
            </button>
          )}
        </>
      }
    >
      {link ? (
        <div role="status">
          <p>
            <b>Finish signing in on the page that just opened.</b> This window closes by itself when you are done.
          </p>
          <p className="bkMuted">
            No new page?{" "}
            <a href={link.url} target="_blank" rel="noreferrer">
              Open the bank's page
            </a>
          </p>
        </div>
      ) : (
        <>
          <Field label="Account in CARDLOT">
            <select
              className="in"
              value={accountId}
              disabled={again}
              onChange={(e) => setAccountId(Number(e.target.value))}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {bankAccountLabel(account)}
                </option>
              ))}
            </select>
          </Field>
          {again ? null : (
            <Field
              label="Bring in transactions from (optional)"
              hint="Left empty: from your last imported statement line, or the first of this month."
            >
              <input className="in" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
          )}
          <p className="bkMuted">Plaid opens in a new tab. Pick your bank there and share only this account.</p>
        </>
      )}
      <ErrorNote text={error} />
    </Modal>
  );
}
