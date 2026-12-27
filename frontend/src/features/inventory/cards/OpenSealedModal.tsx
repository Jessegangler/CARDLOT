// Opening one sealed box or pack (#436): the cards that came out, on the same boxes as new inventory, share its cost to
// the cent. Nothing is booked.

import { useState } from "react";
import { Overlay } from "../../../lib/Overlay";
import { useEscapeToClose } from "../../../lib/useEscape";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { CardEntryList } from "../addCards/CardEntryList";
import { newEntry, purchaseCard, type CardEntry } from "../addCards/cardEntryLogic";
import { savePictures } from "../addCards/cardScanApi";
import { Field } from "../lowValue/FormCard";
import { requestCard } from "../purchase/purchaseApi";
import { formatCents } from "../purchase/purchaseLogic";
import type { CardRecord } from "./cardEditLogic";
import { openSealed } from "./openingApi";
import {
  costOfOne,
  kindInside,
  openingEntryProblems,
  openingProblem,
  shareEvenly,
  type SealedBox,
} from "./openingLogic";

interface Props {
  box: SealedBox;
  /** `problem`: a picture that didn't save, or "". */
  onOpened: (box: CardRecord, problem: string) => void;
  onClose: () => void;
}

export function OpenSealedModal({ box, onOpened, onClose }: Props) {
  useEscapeToClose(onClose);
  const shared = { kind: kindInside(box.sport), sport: box.sport, assignedTo: "", location: "" };
  const [entries, setEntries] = useState<CardEntry[]>(() => [newEntry(shared)]);
  const [openedOn, setOpenedOn] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const cost = costOfOne(box);
  const problem = openingProblem(cost, entries);
  const reading = entries.some((entry) => entry.scan === "reading");

  const save = () =>
    run(async () => {
      const cards = entries.map((entry) => requestCard(purchaseCard(entry)));
      const opened = await openSealed(box.id, openedOn, cards);
      const warnings = await savePictures(entries, opened.cards);
      onOpened(opened.box, warnings.join(" "));
    });

  return (
    <Overlay label={`Open ${box.serial}`}>
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Open {box.group_count > 1 ? `one of ${box.group_count}` : "it"}</h2>
          <button className="btn2" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="low-value-intro">
          {box.description} cost {formatCents(cost)}. That goes to the cards that came out, so nothing is booked. Put
          the commons in one row, with how many there are.
        </div>
        <div className="purchase-grid">
          <Field label="Opened on *" type="date" value={openedOn} onChange={setOpenedOn} />
        </div>
        <CardEntryList
          entries={entries}
          change={setEntries}
          shared={shared}
          many
          askCount
          priceLabel="Its part of the cost"
          problemsOf={openingEntryProblems}
        />
        <button className="btn2" disabled={!entries.length} onClick={() => setEntries(shareEvenly(cost, entries))}>
          Share the cost evenly
        </button>
        {problem ? <div className="purchase-error">{problem}</div> : null}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={busy || reading || !openedOn || problem !== ""} onClick={save}>
            {busy ? "Saving…" : "Save the cards"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
