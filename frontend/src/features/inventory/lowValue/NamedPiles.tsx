// Piles of low-value cards with a name, such as a dollar box (#481): picking the one to work on, and naming one. Each has
// its own count and cost. The rules live in the server's services/named_piles.py.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { can } from "../../../lib/whoIsIn";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { Field, FormCard } from "./FormCard";
import { savePile, type NamedPile } from "./lowValueApi";
import { amountText } from "./lowValueLogic";

interface PilePickerProps {
  piles: NamedPile[];
  /** Null is the pile without a name. */
  open: number | null;
  onOpen: (pileId: number | null) => void;
  onNew: () => void;
}

/** Whose they are, or what ours cost, when this person may see that. */
function pileNote({ consignment, cost_cents }: NamedPile): string {
  if (consignment) return `, of ${consignment.name}`;
  return cost_cents === undefined ? "" : `, cost ${formatCents(cost_cents)}`;
}

export function PilePicker({ piles, open, onOpen, onNew }: PilePickerProps) {
  return (
    <div className="low-value-piles" role="group" aria-label="Piles">
      {piles.length ? (
        <button className="low-value-pile" aria-pressed={open === null} onClick={() => onOpen(null)}>
          <b>Without a name</b>
          <span>Shows and Whatnot sell from these</span>
        </button>
      ) : null}
      {piles.map((pile) => (
        <button
          key={pile.id}
          className="low-value-pile"
          aria-pressed={open === pile.id}
          onClick={() => onOpen(pile.id)}
        >
          <b>{pile.name}</b>
          <span>
            {pile.cards.toLocaleString("en-US")} cards{pileNote(pile)}
            {pile.asking_price_cents === null ? "" : `, asking ${formatCents(pile.asking_price_cents)} each`}
          </span>
        </button>
      ))}
      <button className="btn2" hidden={!can("buy")} onClick={onNew}>
        + New pile with a name
      </button>
    </div>
  );
}

interface NamePileFormProps {
  /** The pile to change. Null for a new one. */
  pile: NamedPile | null;
  onSaved: (pile: NamedPile, message: string) => void;
  onClose: () => void;
}

export function NamePileForm({ pile, onSaved, onClose }: NamePileFormProps) {
  const [name, setName] = useState(pile?.name ?? "");
  const [asking, setAsking] = useState(pile?.asking_price_cents ? amountText(pile.asking_price_cents) : "");
  const { busy, error, run } = useAction();
  const cents = asking.trim() === "" ? null : parseDollarsToCents(asking);
  const canSave = name.trim() !== "" && (asking.trim() === "" || Boolean(cents));
  const save = () =>
    run(async () => {
      const saved = await savePile(name.trim(), cents, pile?.id);
      onSaved(saved, pile ? `${saved.name} is saved.` : `${saved.name} is ready. Add its cards next.`);
    });
  return (
    <FormCard
      title={pile ? `Change ${pile.name}` : "New pile with a name"}
      saveLabel={pile ? "Save the changes" : "Make the pile"}
      {...{ canSave, busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <Field label="Name *" value={name} onChange={setName} placeholder="Dollar box" />
        <Field label="Asking price per card" value={asking} onChange={setAsking} placeholder="$0.00" />
      </div>
      <div className="low-value-intro">
        Its count and cost are kept apart from your other low-value cards. The asking price fills in a sale, and you can
        still change it there.
      </div>
    </FormCard>
  );
}
