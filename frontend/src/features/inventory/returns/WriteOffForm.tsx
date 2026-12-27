// A card of ours that is lost or damaged and was never sold (flowchart B5 B): its cost moves to Cost of Goods Sold.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { cardLink } from "../cards/cardLink";
import { costOfCard, type CardRow } from "../cards/cardsApi";
import { STATUS_LABELS, isGone } from "../cards/cardTableLogic";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { Field, FormCard } from "../lowValue/FormCard";
import { formatCents } from "../purchase/purchaseLogic";
import { PreviewTable } from "./PreviewTable";
import { writeOffCostCents, writeOffLines } from "./refundLogic";
import { findStockCard, postWriteOff } from "./returnsApi";

interface WriteOffFormProps {
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function WriteOffForm({ canPost, onSaved, onClose }: WriteOffFormProps) {
  const [serial, setSerial] = useState("");
  const [card, setCard] = useState<CardRow | null>(null);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const gone = card !== null && isGone(card);
  const cost = card ? writeOffCostCents({ ...card, cost_cents: costOfCard(card) }) : 0;

  const changeSerial = (text: string) => {
    setSerial(text);
    setCard(null);
  };
  const save = () =>
    run(async () => {
      if (!card) return;
      await postWriteOff(card.id, reason.trim(), date, canPost);
      onSaved(`${card.serial} written off: ${formatCents(cost)}.${canPost ? "" : " The approver posts it."}`);
    });

  return (
    <FormCard
      title="Write off a lost or damaged card"
      saveLabel="Write it off"
      canSave={card !== null && !gone && reason.trim() !== "" && date !== ""}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="returns-search">
        <Field label="Serial *" value={serial} onChange={changeSerial} placeholder="CL-000412" />
        <button
          className="btn2"
          disabled={serial.trim() === "" || busy}
          onClick={() => run(async () => setCard(await findStockCard(serial)))}
        >
          Find card
        </button>
      </div>
      {card ? (
        <>
          <div>
            <span {...cardLink({ id: card.id, title: card.description, sport: card.sport })}>
              <span className="card-table-serial">{card.serial}</span> {card.description}
            </span>{" "}
            <span className="chip">{STATUS_LABELS[card.status]}</span>
          </div>
          {gone ? (
            <div role="alert" className="purchase-error">
              This card is already {STATUS_LABELS[card.status]}, so there is nothing to write off.
            </div>
          ) : (
            <>
              {card.group_count > 1 ? (
                <div className="low-value-intro">
                  This is a group of {card.group_count}. One card is written off and the rest stay.
                </div>
              ) : null}
              <div className="purchase-grid">
                <Field label="Reason *" value={reason} onChange={setReason} placeholder="Water damage" />
                <Field label="Date *" type="date" value={date} onChange={setDate} />
              </div>
              <LiveOnEbayWarning cardIds={[card.id]} />
              <PreviewTable lines={writeOffLines(cost)} />
            </>
          )}
        </>
      ) : null}
    </FormCard>
  );
}
