// The first step of "Bring in a spreadsheet": drop the file, or undo one that was brought in before.

import { useRef, useState, type DragEvent } from "react";
import { serverTime } from "../../../lib/serverTime";
import { useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../purchase/purchaseLogic";
import { ImportName } from "./ImportName";
import { loadImports, type SheetImport } from "./spreadsheetApi";
import { count } from "./spreadsheetLogic";
import { UndoImport } from "./UndoImport";

interface DropStepProps {
  isReading: boolean;
  error: string;
  onFile: (file: File) => void;
  onUndone: (row: SheetImport) => void;
  onRenamed: (row: SheetImport, name: string) => void;
}

export function DropStep({ isReading, error, onFile, onUndone, onRenamed }: DropStepProps) {
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const imports = useLoad(loadImports);

  const send = (file: File | undefined) => {
    if (file && !isReading) onFile(file);
  };
  const hover = (event: DragEvent) => {
    event.preventDefault(); // without this the browser opens the file instead
    setOver(true);
  };

  return (
    <>
      <div
        className={over ? "sheet-drop over" : "sheet-drop"}
        aria-busy={isReading}
        onDragEnter={hover}
        onDragOver={hover}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          send(event.dataTransfer.files[0]);
        }}
      >
        <h3 className="h2">{isReading ? "Reading your cards…" : "Drop your spreadsheet here"}</h3>
        <p>
          Excel (.xlsx) or CSV, the way it is. Any columns, in any order. You see your cards before anything is saved.
        </p>
        <button className="btn" disabled={isReading} onClick={() => picker.current?.click()}>
          Choose the file
        </button>
        <input
          ref={picker}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          hidden
          aria-label="Your spreadsheet"
          onChange={(event) => {
            send(event.target.files?.[0]);
            event.target.value = ""; // so the same file can be chosen again after an error
          }}
        />
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </div>
      {imports.error ? <div className="purchase-error">{imports.error}</div> : null}
      {imports.data?.length ? (
        <section>
          <h3 className="lbl">Brought in before</h3>
          <ul className="sheet-list">
            {imports.data.map((row) => (
              <li key={row.id}>
                <span>
                  <strong>{row.file_name}</strong>
                  <span className="sheet-note">
                    {[
                      serverTime(row.created_at).toLocaleDateString("en-US", { dateStyle: "medium" }),
                      count(row.cards, "card"),
                      formatCents(row.cost_cents),
                      row.created_by,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {row.undone_at ? null : (
                    <ImportName
                      row={row}
                      onRenamed={(name) => {
                        imports.reload();
                        onRenamed(row, name);
                      }}
                    />
                  )}
                  {row.undone_at || row.can_undo ? null : <span className="sheet-note">{row.why_not}</span>}
                </span>
                {row.undone_at ? <span className="chip card-status-hold">Undone</span> : null}
                {row.can_undo ? (
                  <UndoImport
                    row={row}
                    onUndone={() => {
                      imports.reload();
                      onUndone(row);
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
