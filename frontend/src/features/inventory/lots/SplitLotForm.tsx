// Splits a lot (#293): tick the cards for the new lot, and say how much of its low-value cards goes along. Both lots are
// shown before it is saved. Nothing is booked.

import { costOfCard } from "../cards/cardsApi";
import { useState } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { boughtFor } from "../../performance/lotLogic";
import type { Lot } from "../../performance/performanceApi";
import { cardLink, useCardSaved } from "../cards/cardLink";
import { STATUS_LABELS } from "../cards/cardTableLogic";
import { Field, FormCard } from "../lowValue/FormCard";
import { formatCents } from "../purchase/purchaseLogic";
import { loadLotCards } from "./lotCardsApi";
import { splitLot } from "./lotChangesApi";
import { checkSplit, lotNamed } from "./lotChangeLogic";

interface Props {
  lot: Lot;
  lots: Lot[];
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function SplitLotForm({ lot, lots, onSaved, onClose }: Props) {
  const loaded = useLoad(() => loadLotCards(lot.lot), lot.lot);
  useCardSaved(loaded.reload);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [share, setShare] = useState("");
  const [count, setCount] = useState("");
  const { busy, error, run } = useAction();
  const cards = (loaded.data ?? []).map((each) => each.card);
  const { shareCents, shareCards, newCostCents, problem } = checkSplit(
    lot,
    cards.filter((card) => picked.has(card.id)),
    share,
    count,
  );
  const costNow = boughtFor(lot) + lot.grading_cents;
  const taken = name.trim() !== "" && lotNamed(lots, name) !== null;
  const toggle = (id: number) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const save = () =>
    run(async () => {
      const made = await splitLot({
        lot: lot.lot,
        new_lot: name,
        card_ids: [...picked],
        low_value_cost_cents: shareCents,
        low_value_cards: shareCards,
      });
      onSaved(`${made.to_lot} is a lot of its own now.`);
    });
  return (
    <FormCard
      title={`Split ${lot.lot}`}
      saveLabel="Split the lot"
      canSave={name.trim() !== "" && !taken && !problem}
      busy={busy}
      error={error || loaded.error}
      onSave={save}
      onClose={onClose}
    >
      <div className="purchase-grid">
        <Field label="Name of the new lot *" value={name} onChange={setName} />
        {lot.low_value_cost_cents ? (
          <>
            <Field
              label={`Low-value cards, up to ${formatCents(lot.low_value_cost_cents)}`}
              value={share}
              onChange={setShare}
              placeholder="$0.00"
            />
            <Field
              label={
                lot.low_value_cards === null
                  ? "How many of them"
                  : `How many, of ${lot.low_value_cards.toLocaleString("en-US")}`
              }
              value={count}
              onChange={setCount}
              placeholder={lot.low_value_cards === null ? "Optional" : "0"}
            />
          </>
        ) : null}
      </div>
      {loaded.loading && !loaded.data ? <div className="lbl">Loading…</div> : null}
      <fieldset className="lot-split-cards">
        <legend className="lbl">Cards for the new lot</legend>
        {cards.map((card) => (
          <label key={card.id}>
            <input type="checkbox" checked={picked.has(card.id)} onChange={() => toggle(card.id)} />
            <span {...cardLink({ id: card.id, title: card.description, sport: card.sport })}>
              <span className="card-table-serial">{card.serial}</span> {card.description}
            </span>
            <span className="chip">{STATUS_LABELS[card.status]}</span>
            <span>{formatCents(costOfCard(card))}</span>
          </label>
        ))}
      </fieldset>
      <table className="purchase-lines">
        <tbody>
          <tr>
            <td>{lot.lot}, now</td>
            <td className="amount">{formatCents(costNow)}</td>
          </tr>
          <tr>
            <td>{lot.lot}, after</td>
            <td className="amount">{formatCents(costNow - newCostCents)}</td>
          </tr>
          <tr>
            <td>{name.trim() || "The new lot"}</td>
            <td className="amount">{formatCents(newCostCents)}</td>
          </tr>
        </tbody>
      </table>
      {taken ? <div className="purchase-error">There is a lot with that name already. Choose another.</div> : null}
      {problem ? <div className="low-value-intro">{problem}</div> : null}
      <div className="low-value-intro">
        Cards take what they sold for along. Nothing is booked, and you can undo it.
      </div>
    </FormCard>
  );
}
