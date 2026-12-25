/**
 * Bank accounts (B7), laid out like Xero's: a card per money account with what is left to reconcile, its balance in
 * CARDLOT beside the bank's own, and how the balance moved. Below them, the live bank feed.
 */

import { useState } from "react";
import { refreshPaymentAccounts } from "../../settings/businessApi";
import { booksApi } from "../api";
import type { ScreenProps } from "../navigation";
import { ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { BankAccountCard } from "./bank/BankAccountCard";
import { BankFeedCard } from "./BankFeedCard";
import { AccountFormModal } from "./chart/AccountFormModal";
import { describeUpload } from "./describeUpload";
import { useMoneyAccounts } from "./moneyAccounts";
import { StatementAccountField } from "./StatementAccountField";

export function BankAccountsScreen({ go, isApprover }: ScreenProps) {
  const banks = useMoneyAccounts();
  const options = useLoad(() => booksApi.accountOptions());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [imported, setImported] = useState("");
  const upload = useAction();

  function importStatement(file: File | undefined) {
    if (!file) return;
    setImported("");
    void upload.run(async () => {
      const [result] = await booksApi.upload([file], { kind: "bank_statement", accountName });
      setImported(describeUpload(result));
    }, banks.reload);
  }

  return (
    <>
      <div className="bkRow bkActionBar">
        {isApprover ? (
          <button className="btn" disabled={!options.data} onClick={() => setAdding(true)}>
            + Add bank account or credit card
          </button>
        ) : null}
        <button className="btn2" aria-expanded={importing} onClick={() => setImporting(!importing)}>
          Import a bank statement
        </button>
        <button className="btn2" onClick={() => go("bank-rules")}>
          Manage bank rules
        </button>
      </div>
      {importing ? (
        <div className="bkRow bkActionBar">
          <StatementAccountField
            accounts={(banks.data ?? []).map((bank) => bank.account)}
            value={accountName}
            onChange={setAccountName}
          />
          {accountName ? (
            <label className="btn2 bkFileButton">
              {upload.busy ? "Importing…" : "Choose the statement CSV"}
              <input
                type="file"
                hidden
                accept=".csv"
                disabled={upload.busy}
                onChange={(e) => {
                  importStatement(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      {imported ? <p className="bkMuted">{imported}</p> : null}
      <ErrorNote text={upload.error || options.error} />
      <LoadState
        loading={banks.loading}
        error={banks.error}
        empty={banks.data === null ? undefined : banks.data.length === 0}
        emptyText="No money accounts yet."
      >
        <div className="bnkGrid">
          {(banks.data ?? []).map((bank) => (
            <BankAccountCard key={bank.account.id} bank={bank} go={go} />
          ))}
        </div>
      </LoadState>
      <BankFeedCard isApprover={isApprover} onNewLines={banks.reload} />
      {adding && options.data ? (
        <AccountFormModal
          mode={{ kind: "add-bank" }}
          options={options.data}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            refreshPaymentAccounts();
            banks.reload();
          }}
        />
      ) : null}
    </>
  );
}
