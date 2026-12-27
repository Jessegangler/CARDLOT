// On a sealed box's details: when one was opened, with an undo for as long as nothing was done with its cards (#436).

import { datesLabel } from "../../performance/dateRange";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../purchase/purchaseLogic";
import type { CardRecord } from "./cardEditLogic";
import { loadOpenings, undoOpening } from "./openingApi";

export function Openings({ card, onChanged }: { card: CardRecord; onChanged: (card: CardRecord) => void }) {
  const openings = useLoad(() => loadOpenings(card.id), `${card.id}-${card.status}-${card.group_count}`);
  const { busy, error, run } = useAction();
  if (!openings.data?.length) return null;
  return (
    <div className="card-field">
      <span className="lbl">Opened</span>
      {openings.data.map((each) => (
        <span key={each.id} className="card-field-value">
          {datesLabel({ from: each.opened_on, to: each.opened_on })}: {each.cards} cards came out
          {each.cost_cents === undefined ? "" : `, ${formatCents(each.cost_cents)}`}.{" "}
          {!can("edit_cards") ? null : each.why_not ? (
            <small>{each.why_not}</small>
          ) : (
            <button
              className="btn2"
              disabled={busy}
              onClick={() => void run(async () => onChanged(await undoOpening(each.id)))}
            >
              Undo
            </button>
          )}
        </span>
      ))}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
