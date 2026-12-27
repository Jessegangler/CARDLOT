// "I counted the pile" (#292): what was counted against what CARDLOT expected, and what the difference is.

import { useState } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { formatCents } from "../purchase/purchaseLogic";
import { Field, FormCard } from "./FormCard";
import { loadExpected, saveCount, type PileId } from "./lowValueApi";
import { checkCount, withCost } from "./lowValueLogic";

interface Props {
  pileId?: PileId;
  /** Whose cards they are. "" is ours. */
  owner?: string;
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

const number = (cards: number) => cards.toLocaleString("en-US");

export function CountForm({ pileId, owner = "", canPost, onSaved, onClose }: Props) {
  const [typed, setTyped] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [answer, setAnswer] = useState<"gone" | "guess" | null>(null);
  const expected = useLoad(async () => (date ? loadExpected(date, pileId) : null), date);
  const { busy, error, run } = useAction();
  const { counted, missing, costCents } = checkCount(
    (expected.data && withCost(expected.data)) ?? { cards: 0, cost_cents: 0 },
    typed,
  );
  const known = expected.data !== null && counted !== null;
  const allGone = counted === 0 && costCents > 0;
  // With nothing left, or more than expected, there is only one thing it can be.
  const areGone = allGone || (missing > 0 && answer === "gone");
  const answered = Boolean(owner) || missing < 0 || allGone || answer !== null;
  const save = () =>
    run(async () => {
      await saveCount(date, counted!, areGone, canPost, pileId);
      onSaved(
        areGone
          ? `Counted ${number(counted!)}. ${number(missing)} cards written off: ${formatCents(costCents)}.`
          : `The pile has ${number(counted!)} cards now.${owner ? "" : " Its cost stays the same."}`,
      );
    });
  return (
    <FormCard
      title="I counted the pile"
      saveLabel="Save the count"
      canSave={known && !expected.loading && missing !== 0 && answered}
      busy={busy}
      error={error || expected.error}
      onSave={save}
      onClose={onClose}
    >
      <div className="purchase-grid">
        <Field label="Cards you counted *" value={typed} onChange={setTyped} placeholder="How many" />
        <Field label="Counted on *" type="date" value={date} onChange={setDate} />
      </div>
      {known ? (
        <div role="status">
          CARDLOT expected {number(expected.data!.cards)}.{" "}
          <b>
            {missing === 0
              ? "That matches, so there is nothing to change."
              : `${number(Math.abs(missing))} ${missing > 0 ? "are missing" : "more than expected"}.`}
          </b>
        </div>
      ) : null}
      {known && missing > 0 && owner ? (
        <div className="low-value-intro">
          Save this only when the old number was a guess. Were some lost? Then say so under Inventory › Consignment,
          with what we owe {owner} for them.
        </div>
      ) : null}
      {known && missing > 0 && !owner ? (
        <fieldset className="low-value-answers">
          <legend className="lbl">What happened to them?</legend>
          <label>
            <input type="radio" name="answer" checked={areGone} onChange={() => setAnswer("gone")} /> They&apos;re gone:
            lost, damaged or thrown away. Their cost, {formatCents(costCents)}, goes to Cost of Goods Sold.
          </label>
          {allGone ? null : (
            <label>
              <input type="radio" name="answer" checked={answer === "guess"} onChange={() => setAnswer("guess")} /> The
              old number was only a guess. Only the count changes, and nothing is booked.
            </label>
          )}
        </fieldset>
      ) : null}
      {known && missing < 0 && !owner ? (
        <div className="low-value-intro">Only the count changes. The total cost stays, and nothing is booked.</div>
      ) : null}
    </FormCard>
  );
}
