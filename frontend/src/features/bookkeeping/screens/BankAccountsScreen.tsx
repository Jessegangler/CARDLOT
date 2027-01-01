/**
 * Bank accounts (B7), laid out like Xero's: a card per money account with what is left to reconcile, its balance in
 * CARDLOT beside the bank's own, and how the balance moved. Below them, the live bank feed.
 */

import { useState } from "react";
import { FileNote } from "../../../lib/ConnectionNote";
import { FILE_NAMES } from "../../../lib/connections";
import { refreshPaymentAccounts } from "../../settings/businessApi";
import { booksApi } from "../api";
import type { ScreenProps } from "../navigation";
import { ErrorNote, LoadState } from "../ui";
import { useLoad } from "../useLoad";
import { BankAccountCard } from "./bank/BankAccountCard";
import { BankFeedCard } from "./BankFeedCard";
import { AccountFormModal } from "./chart/AccountFormModal";
import { useMoneyAccounts } from "./moneyAccounts";
import { StatementAccountField } from "./StatementAccountField";
import { STATEMENT_FILES, useStatementImport } from "./statement/useStatementImport";

const FROM_FILES = ["paypal", "venmo"] as const;

export function BankAccountsScreen({ go, isApprover }: ScreenProps) {
  const banks = useMoneyAccounts();
  const options = useLoad(() => booksApi.accountOptions());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [accountName, setAccountName] = useState("");
  const statement = useStatementImport(banks.reload);
  const chosen = banks.data?.find((bank) => bank.account.name === accountName)?.account;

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
          {chosen ? (
            <label className="btn2 bkFileButton">
              {statement.busy ? "Reading…" : "Choose the statement file"}
              <input
                type="file"
                hidden
                accept={STATEMENT_FILES}
                disabled={statement.busy}
                onChange={(e) => {
                  statement.start(Array.from(e.target.files ?? []), chosen);
                  e.target.value = "";
                }}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      {statement.done.map((file) => (
        <p key={file.fileName} className="bkMuted">
          {file.text}
        </p>
      ))}
      {statement.dialog}
      <ErrorNote text={statement.error || options.error} />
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
      {/* Only for an account the books have, so nobody hears about a service they don't use. */}
      {FROM_FILES.filter((service) => banks.data?.some((bank) => bank.account.name === FILE_NAMES[service].name)).map(
        (service) => (
          <FileNote key={service} from={service} />
        ),
      )}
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
