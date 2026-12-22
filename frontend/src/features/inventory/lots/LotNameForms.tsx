// Renames a lot, or joins two that were one purchase (#293). The low-value cards of a lot go along. Nothing is booked.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { boughtFor } from "../../performance/lotLogic";
import type { Lot } from "../../performance/performanceApi";
import { Field, FormCard } from "../lowValue/FormCard";
import { formatCents } from "../purchase/purchaseLogic";
import { joinLots, renameLot } from "./lotChangesApi";
import { lotNamed, nameKey } from "./lotChangeLogic";

interface Props {
  onSaved: (message: string) => void;
  onClose: () => void;
}

/** A name that another lot has already means joining the two, so that is asked first. */
export function RenameLotForm({ lot, lots, onSaved, onClose }: Props & { lot: Lot; lots: Lot[] }) {
  const [name, setName] = useState(lot.lot);
  const { busy, error, run } = useAction();
  const same = nameKey(name) === nameKey(lot.lot);
  const other = same ? null : lotNamed(lots, name);
  const save = () =>
    run(async () => {
      if (other) await joinLots(lot.lot, other.lot);
      else await renameLot(lot.lot, name);
      onSaved(other ? `${lot.lot} is part of ${other.lot} now.` : `The lot is called ${name.trim()} now.`);
    });
  return (
    <FormCard
      title={`Rename ${lot.lot}`}
      saveLabel={other ? "Join the two lots" : "Rename it"}
      canSave={name.trim() !== "" && name.trim() !== lot.lot}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <Field label="New name *" value={name} onChange={setName} />
      {other ? <JoinNote from={lot} into={other} /> : null}
    </FormCard>
  );
}

export function JoinLotsForm({ lots, onSaved, onClose }: Props & { lots: [Lot, Lot] }) {
  const [kept, setKept] = useState(lots[0].lot);
  const { busy, error, run } = useAction();
  const into = lots.find((lot) => lot.lot === kept) ?? lots[0];
  const from = lots.find((lot) => lot !== into)!;
  const save = () =>
    run(async () => {
      await joinLots(from.lot, into.lot);
      onSaved(`${from.lot} is part of ${into.lot} now.`);
    });
  return (
    <FormCard
      title="Join these lots into one"
      saveLabel="Join the two lots"
      canSave
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <label>
        <span className="lbl">Name to keep</span>
        <select className="in" value={kept} onChange={(e) => setKept(e.target.value)}>
          {lots.map((lot) => (
            <option key={lot.lot}>{lot.lot}</option>
          ))}
        </select>
      </label>
      <JoinNote from={from} into={into} />
    </FormCard>
  );
}

function JoinNote({ from, into }: { from: Lot; into: Lot }) {
  const total = formatCents(boughtFor(from) + boughtFor(into));
  return (
    <div className="low-value-intro" role="status">
      {from.lot} ({formatCents(boughtFor(from))}) goes into {into.lot} ({formatCents(boughtFor(into))}): together bought
      for {total}. Only for one purchase that got two names. Lots bought on different days stay apart. You can undo it.
    </div>
  );
}
