/**
 * The live bank feed (B7 A): which accounts get their lines straight from the bank, and the Connect bank account
 * button. A connected account's new lines show up in Reconcile, on the Tasks card and under the bell.
 */

import { useState } from "react";
import { NotConnected } from "../../../lib/NotConnected";
import { serverTime } from "../../../lib/serverTime";
import { booksApi, type Account, type BankConnection } from "../api";
import { bankAccountLabel } from "../format";
import { Card, ErrorNote, LoadState, Modal } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { ConnectBankModal } from "./ConnectBankModal";

export function BankFeedCard({ isApprover, onNewLines }: { isApprover: boolean; onNewLines: () => void }) {
  const feeds = useLoad(() => booksApi.bankConnections());
  const accounts = useLoad(() => booksApi.accounts());
  const [signingIn, setSigningIn] = useState<Account[] | null>(null);
  const banks = (accounts.data ?? []).filter((account) => account.is_bank && account.active);
  const connections = feeds.data?.connections ?? [];
  const notConnected = banks.filter((bank) => !connections.some((connection) => connection.account_id === bank.id));
  const reload = () => {
    feeds.reload();
    onNewLines();
  };

  return (
    <Card title="Live bank feed">
      <LoadState loading={feeds.loading || accounts.loading} error={feeds.error || accounts.error} empty={!feeds.data}>
        {feeds.data?.environment === "sandbox" ? (
          <p className="acctWarn">Test mode: only Plaid's pretend banks can be connected, with pretend transactions.</p>
        ) : null}
        {connections.length === 0 ? (
          <p className="bkMuted">
            Connect the bank and new transactions come in by themselves. You sign in on the bank's page, so CARDLOT
            never sees your password.
          </p>
        ) : null}
        {connections.map((connection) => {
          const account = accounts.data?.find((candidate) => candidate.id === connection.account_id);
          return account ? (
            <ConnectionRow
              key={connection.id}
              connection={connection}
              account={account}
              isApprover={isApprover}
              onSignIn={() => setSigningIn([account])}
              onChanged={reload}
            />
          ) : null;
        })}
        {feeds.data?.environment === "" ? (
          <NotConnected kind="connect" what="New transactions will come in by themselves." needs={["bank"]} />
        ) : isApprover && notConnected.length > 0 ? (
          <button className="btn" onClick={() => setSigningIn(notConnected)}>
            Connect bank account
          </button>
        ) : null}
      </LoadState>
      {signingIn ? (
        <ConnectBankModal
          accounts={signingIn}
          again={connections.some((connection) => connection.account_id === signingIn[0].id)}
          onClose={() => setSigningIn(null)}
          onConnected={() => {
            setSigningIn(null);
            reload();
          }}
        />
      ) : null}
    </Card>
  );
}

function ConnectionRow({
  connection,
  account,
  isApprover,
  onSignIn,
  onChanged,
}: {
  connection: BankConnection;
  account: Account;
  isApprover: boolean;
  onSignIn: () => void;
  onChanged: () => void;
}) {
  const action = useAction();
  const [confirming, setConfirming] = useState(false);
  const bank = connection.bank_account_mask
    ? `${connection.institution_name} xxxx${connection.bank_account_mask}`
    : connection.institution_name;
  return (
    <div className="bkFeedRow">
      <div>
        <b>{bankAccountLabel(account)}</b>
        <div className="bkMuted">
          From {bank} · {lastChecked(connection)}
        </div>
      </div>
      {isApprover ? (
        <div className="bkFeedActions">
          {connection.needs_sign_in ? (
            <button className="bkSmallButton" onClick={onSignIn}>
              Sign in again
            </button>
          ) : (
            <button
              className="bkSmallButton"
              disabled={action.busy}
              onClick={() => action.run(() => booksApi.checkBank(connection.id), onChanged)}
            >
              {action.busy ? "Checking…" : "Check now"}
            </button>
          )}
          <button className="bkSmallButton" disabled={action.busy} onClick={() => setConfirming(true)}>
            Disconnect
          </button>
        </div>
      ) : null}
      {connection.needs_account_choice ? (
        <ChooseBankAccount connection={connection} isApprover={isApprover} onChosen={onChanged} />
      ) : null}
      <ErrorNote text={action.error || connection.error} />
      {confirming ? (
        <Modal
          title={`Disconnect ${connection.institution_name}?`}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button className="btn2" onClick={() => setConfirming(false)}>
                Keep it
              </button>
              <button
                className="btn"
                onClick={() => {
                  setConfirming(false);
                  action.run(() => booksApi.disconnectBank(connection.id), onChanged);
                }}
              >
                Disconnect
              </button>
            </>
          }
        >
          <p>New transactions stop coming in. The ones already in CARDLOT stay.</p>
          <p className="bkMuted">
            Plaid's free plan allows 10 connections in all, and connecting again uses another one. If the bank only
            wants a new sign-in, use “Sign in again” instead.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}

/** Also in the guide on the Connections page. */
export function ChooseBankAccount({
  connection,
  isApprover,
  onChosen,
}: {
  connection: BankConnection;
  isApprover: boolean;
  onChosen: () => void;
}) {
  const shared = useLoad(() => booksApi.sharedBankAccounts(connection.id));
  const choose = useAction();
  return (
    <div className="bkFeedChoice">
      <span>Which account at the bank is this?</span>
      <LoadState loading={shared.loading} error={shared.error} empty={shared.data?.length === 0}>
        {(shared.data ?? []).map((bank) => (
          <button
            key={bank.plaid_account_id}
            className="bkSmallButton"
            disabled={!isApprover || choose.busy}
            onClick={() => choose.run(() => booksApi.chooseBankAccount(connection.id, bank.plaid_account_id), onChosen)}
          >
            {bank.name} {bank.mask ? `xxxx${bank.mask}` : ""}
          </button>
        ))}
      </LoadState>
      <ErrorNote text={choose.error} />
    </div>
  );
}

function lastChecked(connection: BankConnection): string {
  if (!connection.last_synced_at) return "not checked yet";
  const time = serverTime(connection.last_synced_at);
  return `last checked ${time.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
}
