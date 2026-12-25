/**
 * Connect bank account, or sign in again: opens the bank's sign-in page (Plaid) in a new tab, then asks the server
 * every few seconds whether Jesse is done there.
 */

import { useEffect, useState } from "react";
import { booksApi, type Account, type BankLink } from "../api";
import { bankAccountLabel } from "../format";
import { ErrorNote, Field, Modal } from "../ui";
import { useAction } from "../useLoad";

const ASK_EVERY_MS = 3000;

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
  const [link, setLink] = useState<BankLink | null>(null);
  const [endedWith, setEndedWith] = useState("");
  const open = useAction();

  useEffect(() => {
    if (!link) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function ask(token: string) {
      try {
        const { connection } = await booksApi.finishBankLink(accountId, token, startDate);
        if (!current) return;
        if (connection) onConnected();
        else timer = setTimeout(() => ask(token), ASK_EVERY_MS);
      } catch (reason) {
        if (!current) return;
        setLink(null);
        setEndedWith(reason instanceof Error ? reason.message : "That did not work.");
      }
    }
    timer = setTimeout(() => ask(link.link_token), ASK_EVERY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // Asking starts over only for a new bank page, not when the parent re-renders with new callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  function openBankPage() {
    setEndedWith("");
    // Opened during the click, before the server answers, so the browser does not block it as a pop-up.
    let page = window.open("", "_blank");
    // The empty page would cover "Type your password again". Pressing "Go on" there lets a new one open.
    const putAway = () => {
      page?.close();
      page = null;
    };
    let asked = false;
    open.run(async () => {
      try {
        const created = await booksApi.startBankLink(accountId, startDate, () => {
          putAway();
          asked = true;
        });
        if (asked) page = window.open("", "_blank");
        if (page) {
          page.opener = null;
          page.location.href = created.url;
        }
        setLink(created);
      } catch (reason) {
        putAway();
        throw reason;
      }
    });
  }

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
            <button className="btn" disabled={open.busy} onClick={openBankPage}>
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
      <ErrorNote text={open.error || endedWith} />
    </Modal>
  );
}
