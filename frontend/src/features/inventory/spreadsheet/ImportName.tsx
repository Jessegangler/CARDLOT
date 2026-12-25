// What an import is called in the inventory (#481): "Came in with" under Filters. Anyone who brings sheets in can change it.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { renameImport, type SheetImport } from "./spreadsheetApi";

const LONGEST_NAME = 120;

export function ImportName({ row, onRenamed }: { row: SheetImport; onRenamed: (name: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const saving = useAction();
  if (typed === null)
    return (
      <span className="sheet-name">
        <span>
          In your inventory: <b>{row.name}</b>
        </span>
        <button className="btn2" aria-label={`Rename ${row.name}`} onClick={() => setTyped(row.name)}>
          Rename
        </button>
      </span>
    );
  const save = () =>
    void saving.run(
      () => renameImport(row.id, typed),
      () => {
        setTyped(null);
        onRenamed(typed.trim());
      },
    );
  return (
    <form
      className="sheet-name"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label>
        <span className="lbl">Name in your inventory</span>
        <input
          className="in"
          autoFocus
          maxLength={LONGEST_NAME}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <button className="btn" disabled={saving.busy || !typed.trim()}>
        Save name
      </button>
      <button type="button" className="btn2" disabled={saving.busy} onClick={() => setTyped(null)}>
        Keep it
      </button>
      {saving.error ? (
        <span role="alert" className="purchase-error">
          {saving.error}
        </span>
      ) : null}
    </form>
  );
}
