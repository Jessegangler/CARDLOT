// Cash from the partners, each their own amount, in one save. An empty box means that partner put nothing in.

import { useState } from "react";
import { currentOwners, ownerName, ownerWord } from "../../../lib/owners";
import { useAction } from "../../bookkeeping/useLoad";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import { postTogether } from "./partnerMoneyApi";
import { LONGEST_NOTE, readAmounts, type ContributionType } from "./partnerMoneyLogic";

interface TogetherFormProps {
  contributionType: ContributionType;
  date: string;
  /** Only Jesse's are posted at once. */
  postNow: boolean;
  onSaved: (partners: string, total: string) => void;
  onClose: () => void;
}

export function TogetherForm({ contributionType, date, postNow, onSaved, onClose }: TogetherFormProps) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const { busy, error, run } = useAction();
  const { amounts, totalCents, ok } = readAmounts(typed);
  const who = Object.keys(amounts).map(ownerName);

  const save = () =>
    run(
      () => postTogether(date, contributionType, amounts, note.trim() || "Cash", postNow),
      () => onSaved(who.join(", "), formatCents(totalCents)),
    );

  return (
    <>
      <div className="purchase-grid">
        {currentOwners().map(({ key: partner, name }) => (
          <label key={partner}>
            <span className="lbl">{name} put in</span>
            <input
              className="in"
              value={typed[partner] ?? ""}
              onChange={(e) => setTyped({ ...typed, [partner]: e.target.value })}
              placeholder="$0.00"
              inputMode="decimal"
            />
          </label>
        ))}
        <label>
          <span className="lbl">What it was for</span>
          <input
            className="in"
            value={note}
            maxLength={LONGEST_NOTE}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional"
          />
        </label>
      </div>
      <div className="lbl">
        Together {formatCents(totalCents)}. Each amount goes to that {ownerWord()}'s capital, and can be changed below
        later.
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={!ok || !date || busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </>
  );
}
