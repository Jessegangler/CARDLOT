/**
 * Reconcile (B7), laid out like Xero's bank account screen: the account picker and its statement balance beside
 * the balance in CARDLOT, then three tabs. "Reconcile (N)" lists the statement lines still to reconcile, each
 * with its own Match / Create / Transfer / Discuss panel and OK button (screens/reconcile/StatementLineRow.tsx);
 * "Bank statements" and "Account transactions" show what came in from the bank and what the books hold.
 */

import { useState } from "react";
import { ConnectionNote } from "../../../lib/ConnectionNote";
import { uses } from "../../../lib/features";
import { booksApi, type Account } from "../api";
import { bankAccountLabel, money, shortDate } from "../format";
import { focusedId, type ScreenProps } from "../navigation";
import { ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { isMoneyAccount } from "./moneyAccounts";
import { AccountTransactionsTab, BankStatementsTab } from "./reconcile/OtherTabs";
import { PayoutBatch } from "./reconcile/PayoutBatch";
import { searchLines } from "./reconcile/reconcileView";
import { StatementLineRow } from "./reconcile/StatementLineRow";

type ScreenTab = "reconcile" | "statements" | "transactions";

export function ReconcileScreen({ isApprover, focus, go }: ScreenProps) {
  const accounts = useLoad(() => booksApi.accounts());
  const contacts = useLoad(() => booksApi.contacts());
  const banks = (accounts.data ?? []).filter(isMoneyAccount);
  const accountId = focusedId(focus) ?? banks[0]?.id;
  const bank = banks.find((account) => account.id === accountId);
  const books = useLoad(
    () => (accountId === undefined ? Promise.resolve(null) : booksApi.reconcile(accountId)),
    String(accountId),
  );
  const [tab, setTab] = useState<ScreenTab>("reconcile");
  const [search, setSearch] = useState("");
  const approveAll = useAction();
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const r = books.data;
  const lines = searchLines(r?.unmatched_lines ?? [], search);

  if (!accounts.loading && banks.length === 0) {
    return <p className="bkMuted">No money accounts yet. Add a bank account in the Chart of accounts first.</p>;
  }

  return (
    <div className="recScreen">
      <ConnectionNote
        to="bank"
        what="Once you are, new transactions come in by themselves. Until then, bring in a statement file."
      />
      <div className="recHeader">
        <label className="recAccountPicker">
          <span className="bkMuted">Bank account</span>
          <select
            aria-label="Bank account"
            value={accountId ?? ""}
            onChange={(e) => go("reconcile", Number(e.target.value))}
          >
            {banks.map((account) => (
              <option key={account.id} value={account.id}>
                {bankAccountLabel(account)}
              </option>
            ))}
          </select>
        </label>
        {r ? (
          <div className="recBalances">
            <Balance
              label={r.statement_date ? `Statement balance, ${shortDate(r.statement_date)}` : "Statement balance"}
              cents={r.statement_balance_cents}
            />
            <Balance label="Balance in CARDLOT" cents={r.book_balance_cents} />
            {r.difference_cents ? <Balance label="Difference" cents={r.difference_cents} warn /> : null}
          </div>
        ) : null}
        {isApprover && r?.unmatched_lines.some((line) => line.suggestion?.entry_ids.length) ? (
          <button
            className="bkSmallButton"
            disabled={approveAll.busy}
            onClick={() =>
              approveAll.run(
                async () => setConfirmed((await booksApi.approveMatched(r.account_id)).confirmed),
                books.reload,
              )
            }
          >
            OK every suggested match
          </button>
        ) : null}
      </div>
      {confirmed !== null ? <p className="bkMuted">{confirmed} lines matched.</p> : null}
      <ErrorNote text={approveAll.error || accounts.error || contacts.error} />

      <section className="card recCard">
        <div className="recTabs" role="tablist" aria-label="Reconcile views">
          <ScreenTabButton tab="reconcile" current={tab} onPick={setTab}>
            Reconcile ({r?.unmatched_lines.length ?? 0})
          </ScreenTabButton>
          <ScreenTabButton tab="statements" current={tab} onPick={setTab}>
            Bank statements
          </ScreenTabButton>
          <ScreenTabButton tab="transactions" current={tab} onPick={setTab}>
            Account transactions
          </ScreenTabButton>
        </div>

        {tab === "reconcile" ? (
          <>
            {/* It reads eBay's files only. A deposit still waiting takes its file on its own line. */}
            {isApprover && uses("ebay") ? (
              <PayoutBatch onBooked={books.reload} onOpenPayout={(payoutId) => go("payouts", payoutId)} />
            ) : null}
            <input
              className="in recSearch"
              type="search"
              aria-label="Search statement lines"
              placeholder="Search for payee, amount, description or note"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <LoadState
              loading={books.loading || accounts.loading}
              error={books.error}
              empty={!r || r.unmatched_lines.length === 0}
              emptyText="All reconciled. Nothing to do here."
            >
              <div className="recColumns bkMuted">
                <span>Review your bank statement lines…</span>
                <span />
                <span>…then match them with what is in CARDLOT</span>
              </div>
              {lines.length === 0 ? <p className="bkMuted">No lines match “{search}”.</p> : null}
              {lines.map((line) => (
                <StatementLineRow
                  key={line.id}
                  line={line}
                  accounts={accounts.data ?? []}
                  otherBanks={banks.filter((other: Account) => other.id !== accountId)}
                  contacts={contacts.data ?? []}
                  isApprover={isApprover}
                  onReconciled={() => {
                    books.reload();
                    contacts.reload();
                  }}
                  onOpenPayout={(payoutId) => go("payouts", payoutId)}
                />
              ))}
            </LoadState>
          </>
        ) : null}
        {tab === "statements" && bank ? <BankStatementsTab accountId={bank.id} /> : null}
        {tab === "transactions" && bank ? <AccountTransactionsTab accountId={bank.id} /> : null}
      </section>
    </div>
  );
}

function Balance({ label, cents, warn = false }: { label: string; cents: number | null; warn?: boolean }) {
  return (
    <div className="bkFigure">
      <span className={warn ? "bkFigureValue bkBad" : "bkFigureValue"}>
        {cents === null ? "None yet" : money(cents)}
      </span>
      <span className="bkMuted">{label}</span>
    </div>
  );
}

function ScreenTabButton({
  tab,
  current,
  onPick,
  children,
}: {
  tab: ScreenTab;
  current: ScreenTab;
  onPick: (tab: ScreenTab) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      role="tab"
      aria-selected={tab === current}
      className={tab === current ? "acctTab acctTabOn" : "acctTab"}
      onClick={() => onPick(tab)}
    >
      {children}
    </button>
  );
}
