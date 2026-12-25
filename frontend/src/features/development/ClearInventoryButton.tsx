// DEVELOPMENT TOOLS (#258): empties the inventory so the sheet can be imported again. The server saves a backup first
// (backend/cardlot/development/routes.py).

import { useState } from "react";
import { Overlay } from "../../lib/Overlay";
import { postJson } from "../../lib/apiClient";
import { useEscapeToClose } from "../../lib/useEscape";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadContents } from "../inventory/cards/cardsApi";
import "../inventory/inventory.css";
import "./development.css";

interface Cleared {
  removed: number;
  kept: number;
  backup: string;
}

const cardsText = (count: number) => `${count} card${count === 1 ? "" : "s"}`;

export function ClearInventoryButton({ onCleared }: { onCleared: (message: string) => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button className="btn2 clear-inventory" onClick={() => setAsking(true)}>
        Test: empty inventory
      </button>
      {asking ? <AreYouSure close={() => setAsking(false)} onCleared={onCleared} /> : null}
    </>
  );
}

function AreYouSure({ close, onCleared }: { close: () => void; onCleared: (message: string) => void }) {
  useEscapeToClose(close);
  const contents = useLoad(loadContents);
  const clearing = useAction();
  const sold = contents.data?.sold_in_app ?? 0;
  const removed = (contents.data?.cards ?? 0) - sold;
  const clear = () =>
    void clearing.run(async () => {
      const done = await postJson<Cleared>("/api/inventory/clear", {});
      onCleared(`Inventory emptied: ${cardsText(done.removed)} removed. Backup saved as ${done.backup}.`);
    }, close);
  return (
    <Overlay label="Empty the inventory">
      <div className="card purchase-card clear-inventory-card">
        <h2 className="h2">Are you sure?</h2>
        {contents.data ? (
          <>
            <p>
              This takes <b>{cardsText(removed)}</b> out of the inventory. A backup of everything is saved first.
            </p>
            <ul>
              <li>Your books stay as they are, including purchases you booked.</li>
              {sold ? <li>{cardsText(sold)} sold in the app will stay, because the books need them.</li> : null}
              <li>
                Anything added by hand goes too: sports, photos, locations, and where a sheet sale happened. The
                spreadsheet does not bring those back.
              </li>
            </ul>
          </>
        ) : null}
        {contents.error || clearing.error ? (
          <div role="alert" className="purchase-error">
            {contents.error || clearing.error}
          </div>
        ) : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={close}>
            Cancel
          </button>
          <button className="btn" disabled={clearing.busy || removed === 0} onClick={clear}>
            {clearing.busy ? "Emptying…" : "Yes, empty it"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
