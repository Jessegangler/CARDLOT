// The first step of "Bring in a spreadsheet": drop the file, or undo one that was brought in before.

import { serverTime } from "../../../lib/serverTime";
import { useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../purchase/purchaseLogic";
import { ImportName } from "./ImportName";
import { loadImports, type SheetImport } from "./spreadsheetApi";
import { count } from "./spreadsheetLogic";
import { SpreadsheetDrop } from "./SpreadsheetDrop";
import { UndoImport } from "./UndoImport";

interface DropStepProps {
  isReading: boolean;
  error: string;
  onFile: (file: File) => void;
  onUndone: (row: SheetImport) => void;
  onRenamed: (row: SheetImport, name: string) => void;
}

export function DropStep({ isReading, error, onFile, onUndone, onRenamed }: DropStepProps) {
  const imports = useLoad(loadImports);

  return (
    <>
      <SpreadsheetDrop isReading={isReading} error={error} onFile={onFile} />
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
