/**
 * Reconcile (B7): every statement line is matched to what is already booked, coded to one account, or split
 * across several. Matching and coding are Jesse's; everyone can see the list.
 */

import { useState } from "react";
import { booksApi, type Account, type FeedLine } from "../api";
import { accountLabel, money, parseMoney, shortDate } from "../format";
import { focusedId, type ScreenProps } from "../navigation";
import { AccountSelect, Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

export function ReconcileScreen({ isApprover, focus, go }: ScreenProps) {
  const accounts = useLoad(() => booksApi.accounts());
  const banks = (accounts.data ?? []).filter((account) => account.is_bank && account.active);
  const accountId = focusedId(focus) ?? banks[0]?.id;
  const books = useLoad(
    () => (accountId === undefined ? Promise.resolve(null) : booksApi.reconcile(accountId)),
    String(accountId),
  );
  const approveAll = useAction();
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const r = books.data;

  return (
    <>
      <div className="bkRow">
        {banks.map((bank) => (
          <button
            key={bank.id}
            className={bank.id === accountId ? "acctTab acctTabOn" : "acctTab"}
            onClick={() => go("reconcile", bank.id)}
          >
            {accountLabel(bank)}
          </button>
        ))}
      </div>
      <LoadState loading={books.loading || accounts.loading} error={books.error || accounts.error} empty={!r}>
        {r ? (
          <>
            <Card title="Balances" flow="B7 E">
              <div className="bkRow" style={{ gap: "24px", margin: "8px 0" }}>
                <span>
                  Statement {r.statement_date ? `(${shortDate(r.statement_date)})` : ""}{" "}
                  <b>{r.statement_balance_cents === null ? "none yet" : money(r.statement_balance_cents)}</b>
                </span>
                <span>
                  In CARDLOT <b>{money(r.book_balance_cents)}</b>
                </span>
                {r.difference_cents !== null ? (
                  <span className={r.difference_cents === 0 ? "bkOk" : "bkBad"}>
                    Difference <b>{money(r.difference_cents)}</b>
                  </span>
                ) : null}
              </div>
              {isApprover && r.unmatched_lines.some((line) => line.suggestion?.entry_ids.length) ? (
                <button
                  className="btn"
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
              {confirmed !== null ? <span className="bkMuted"> {confirmed} lines matched.</span> : null}
              <ErrorNote text={approveAll.error} />
            </Card>
            <Card title={`${r.unmatched_lines.length} lines to reconcile`} flow="B7 B">
              {r.unmatched_lines.length === 0 ? <div className="bkMuted">All reconciled.</div> : null}
              {r.unmatched_lines.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  accounts={accounts.data ?? []}
                  isApprover={isApprover}
                  onDone={books.reload}
                />
              ))}
            </Card>
          </>
        ) : null}
      </LoadState>
    </>
  );
}

type Mode = "idle" | "code" | "split";

function LineRow({
  line,
  accounts,
  isApprover,
  onDone,
}: {
  line: FeedLine;
  accounts: Account[];
  isApprover: boolean;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const action = useAction();
  const suggestion = line.suggestion;

  function okSuggestion() {
    if (!suggestion) return;
    if (suggestion.entry_ids.length) {
      action.run(() => booksApi.matchFeedLine(line.id, suggestion.entry_ids), onDone);
    } else if (suggestion.account_id !== null) {
      action.run(() => booksApi.createFromFeedLine(line.id, suggestion.account_id!, line.description, ""), onDone);
    }
  }

  return (
    <div className="recRow" style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
      <div className="bkRow" style={{ justifyContent: "space-between" }}>
        <span>
          <b>{shortDate(line.line_date)}</b> {line.description}
        </span>
        <b className={line.amount_cents < 0 ? "bkBad num" : "bkOk num"}>{money(line.amount_cents)}</b>
      </div>
      <div className="bkRow" style={{ marginTop: "4px" }}>
        {suggestion ? <span className="bkMuted">Suggested: {suggestion.label}</span> : null}
        {isApprover ? (
          <>
            {suggestion ? (
              <button className="btn" disabled={action.busy} onClick={okSuggestion}>
                OK
              </button>
            ) : null}
            <button className="acctLink" onClick={() => setMode(mode === "code" ? "idle" : "code")}>
              Code to an account
            </button>
            <button className="acctLink" onClick={() => setMode(mode === "split" ? "idle" : "split")}>
              Split
            </button>
          </>
        ) : null}
      </div>
      {mode === "code" ? <CodeForm line={line} accounts={accounts} onDone={onDone} /> : null}
      {mode === "split" ? <SplitForm line={line} accounts={accounts} onDone={onDone} /> : null}
      <ErrorNote text={action.error} />
    </div>
  );
}

/** No match: book the whole line to one account, and optionally remember the rule for next time. */
function CodeForm({ line, accounts, onDone }: { line: FeedLine; accounts: Account[]; onDone: () => void }) {
  const [accountId, setAccountId] = useState<number | "">("");
  const [description, setDescription] = useState(line.description);
  const [rule, setRule] = useState("");
  const action = useAction();

  return (
    <div className="bkRow" style={{ marginTop: "6px" }}>
      <AccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
      <input
        className="in"
        aria-label="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        style={{ width: "220px" }}
      />
      <input
        className="in"
        aria-label="Save as a rule for lines containing"
        placeholder="Save rule for text (optional)"
        value={rule}
        onChange={(e) => setRule(e.target.value)}
        style={{ width: "200px" }}
      />
      <button
        className="btn"
        disabled={action.busy || accountId === ""}
        onClick={() =>
          accountId !== "" &&
          action.run(() => booksApi.createFromFeedLine(line.id, accountId, description, rule.trim()), onDone)
        }
      >
        Book and reconcile
      </button>
      <ErrorNote text={action.error} />
    </div>
  );
}

interface SplitPart {
  accountId: number | "";
  amount: string;
  description: string;
}

/** One line across several accounts (e.g. eBay charging a refund to the bank). Parts must add up to the line. */
function SplitForm({ line, accounts, onDone }: { line: FeedLine; accounts: Account[]; onDone: () => void }) {
  const total = Math.abs(line.amount_cents);
  const blank = (): SplitPart => ({ accountId: "", amount: "", description: line.description });
  const [parts, setParts] = useState<SplitPart[]>([blank(), blank()]);
  const action = useAction();
  const amounts = parts.map((part) => parseMoney(part.amount));
  const left = total - amounts.reduce<number>((sum, cents) => sum + (cents ?? 0), 0);
  const ready = left === 0 && parts.every((part, i) => part.accountId !== "" && amounts[i] !== null);
  const update = (index: number, patch: Partial<SplitPart>) =>
    setParts(parts.map((part, i) => (i === index ? { ...part, ...patch } : part)));

  return (
    <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "4px" }}>
      {parts.map((part, index) => (
        <div key={index} className="bkRow">
          <AccountSelect
            accounts={accounts}
            value={part.accountId}
            onChange={(accountId) => update(index, { accountId })}
            label={`Account for part ${index + 1}`}
          />
          <input
            className="in"
            aria-label={`Amount for part ${index + 1}`}
            placeholder="0.00"
            value={part.amount}
            onChange={(e) => update(index, { amount: e.target.value })}
            style={{ width: "100px" }}
          />
          <input
            className="in"
            aria-label={`Description for part ${index + 1}`}
            value={part.description}
            onChange={(e) => update(index, { description: e.target.value })}
            style={{ width: "220px" }}
          />
        </div>
      ))}
      <div className="bkRow">
        <button className="acctLink" onClick={() => setParts([...parts, blank()])}>
          Add a part
        </button>
        <span className={left === 0 ? "bkOk" : "bkMuted"}>
          {left === 0 ? "Adds up." : `${money(left)} left of ${money(total)}`} A negative part goes the other way.
        </span>
        <button
          className="btn"
          disabled={action.busy || !ready}
          onClick={() =>
            action.run(
              () =>
                booksApi.splitFeedLine(
                  line.id,
                  parts.map((part, i) => ({
                    account_id: Number(part.accountId),
                    amount_cents: amounts[i] ?? 0,
                    description: part.description,
                  })),
                ),
              onDone,
            )
          }
        >
          Book the split and reconcile
        </button>
      </div>
      <ErrorNote text={action.error} />
    </div>
  );
}
