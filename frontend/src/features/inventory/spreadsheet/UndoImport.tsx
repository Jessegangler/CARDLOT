// "Undo this import", with one more click before the cards go.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { undoImport, type SheetImport } from "./spreadsheetApi";
import { count } from "./spreadsheetLogic";

export function UndoImport({ row, onUndone }: { row: SheetImport; onUndone: () => void }) {
  const [asking, setAsking] = useState(false);
  const undo = useAction();
  if (!asking)
    return (
      <button className="btn2" onClick={() => setAsking(true)}>
        Undo this import
      </button>
    );
  return (
    <span className="sheet-undo">
      <button className="btn" disabled={undo.busy} onClick={() => void undo.run(() => undoImport(row.id), onUndone)}>
        {undo.busy ? "Taking them out…" : `Yes, take out ${count(row.cards, "card")}`}
      </button>
      <button className="btn2" disabled={undo.busy} onClick={() => setAsking(false)}>
        Keep them
      </button>
      {undo.error ? (
        <span role="alert" className="purchase-error">
          {undo.error}
        </span>
      ) : null}
    </span>
  );
}
