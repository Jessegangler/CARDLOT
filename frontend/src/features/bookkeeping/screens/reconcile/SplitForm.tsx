/**
 * Reconcile's "Split into parts": one statement line booked across several accounts (e.g. eBay charging a
 * refund to the bank). The parts must add up to the line; a negative part goes the other way.
 */

import { useState } from "react";
import { booksApi, type Account, type FeedLine } from "../../api";
import { money, parseMoney } from "../../format";
import { AccountSelect, ErrorNote } from "../../ui";
import { useAction } from "../../useLoad";

interface SplitPart {
  accountId: number | "";
  amount: string;
  description: string;
}

export function SplitForm({ line, accounts, onDone }: { line: FeedLine; accounts: Account[]; onDone: () => void }) {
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
