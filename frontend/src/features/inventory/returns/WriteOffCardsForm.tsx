// Several cards of ours at once that are lost, damaged or given away (#292): picked in the card table, or one from its
// own page. The server books one entry for all of them, and names the ones it leaves out.

import { costOfCard } from "../cards/cardsApi";
import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { Field, FormCard } from "../lowValue/FormCard";
import { formatCents } from "../purchase/purchaseLogic";
import { PreviewTable } from "./PreviewTable";
import { canWriteOff, writeOffLines } from "./refundLogic";
import { postWriteOffSeveral, type WrittenOff } from "./returnsApi";

export interface LeavingCard {
  id: number;
  serial: string;
  status: string;
  cost_cents?: number;
  group_count: number;
}

interface Props {
  cards: LeavingCard[];
  /** Only the approver's entries post at once. */
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

const counted = (cards: number) => `${cards} card${cards === 1 ? "" : "s"}`;

function savedMessage(done: WrittenOff, givenAway: boolean, canPost: boolean): string {
  return [
    `${counted(done.cards.length)} ${givenAway ? "given away" : "written off"}: ${formatCents(done.cost_cents)}.`,
    done.left_out.length ? `Left out: ${done.left_out.join(", ")}.` : "",
    done.listed.length ? `Take these off eBay if they are still there: ${done.listed.join(", ")}.` : "",
    canPost ? "" : "The approver posts it.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function WriteOffCardsForm({ cards, canPost, onSaved, onClose }: Props) {
  const [givenAway, setGivenAway] = useState(false);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const going = cards.filter(canWriteOff);
  const leftOut = cards.filter((card) => !canWriteOff(card));
  const cost = going.reduce((sum, card) => sum + costOfCard(card), 0);
  const groups = going.some((card) => card.group_count > 1);
  const save = () =>
    run(async () => {
      const ids = going.map((card) => card.id);
      onSaved(
        savedMessage(await postWriteOffSeveral(ids, givenAway, reason.trim(), date, canPost), givenAway, canPost),
      );
    });

  return (
    <FormCard
      title={`${counted(going.length)} lost, damaged or given away`}
      saveLabel={givenAway ? "Give them away" : "Write them off"}
      canSave={going.length > 0 && reason.trim() !== "" && date !== ""}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <label>
          <span className="lbl">What happened? *</span>
          <select
            className="in"
            value={givenAway ? "given_away" : "lost"}
            onChange={(e) => setGivenAway(e.target.value === "given_away")}
          >
            <option value="lost">Lost or damaged</option>
            <option value="given_away">Given away</option>
          </select>
        </label>
        <Field
          label={givenAway ? "What for *" : "Reason *"}
          value={reason}
          onChange={setReason}
          placeholder={givenAway ? "Raffle at the shop" : "Water damage"}
        />
        <Field label="Date *" type="date" value={date} onChange={setDate} />
      </div>
      <LiveOnEbayWarning cardIds={going.map((card) => card.id)} />
      <PreviewTable lines={going.length ? writeOffLines(cost, givenAway) : []} />
      {groups ? <div className="low-value-intro">A group row goes as a whole, with all its cards.</div> : null}
      {leftOut.length ? (
        <div className="purchase-warning">
          Left out, because they are sold, gone, at the grader or have no cost:{" "}
          {leftOut.map((card) => card.serial).join(", ")}
        </div>
      ) : null}
    </FormCard>
  );
}
