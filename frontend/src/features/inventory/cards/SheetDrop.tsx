// The empty inventory: drop the inventory spreadsheet here, or choose the file. It is the same import as "Inventory
// sheet" in Bookkeeping › Imports and exports, so any other kind of file is refused.

import { useRef, useState, type DragEvent } from "react";
import { booksApi } from "../../bookkeeping/api";
import { describeUpload } from "../../bookkeeping/screens/describeUpload";
import { useAction } from "../../bookkeeping/useLoad";
import "../inventory.css";

export function SheetDrop({ onImported }: { onImported: (message: string) => void }) {
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const upload = useAction();

  const send = (file: File | undefined) => {
    if (!file || upload.busy) return;
    void upload.run(async () => {
      const [result] = await booksApi.upload([file], { kind: "inventory_sheet" });
      onImported(`Inventory imported: ${describeUpload(result)}`);
    });
  };
  const hover = (event: DragEvent) => {
    event.preventDefault(); // without this the browser opens the file instead
    setOver(true);
  };

  return (
    <div
      className={over ? "sheet-drop over" : "sheet-drop"}
      onDragEnter={hover}
      onDragOver={hover}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        send(event.dataTransfer.files[0]);
      }}
    >
      <h2 className="h2">Inventory empty</h2>
      <p>
        {upload.busy
          ? "Bringing your cards in…"
          : "Drag your inventory spreadsheet here. In Google Sheets: File, Download, Microsoft Excel (.xlsx) or CSV."}
      </p>
      <button className="btn" disabled={upload.busy} onClick={() => picker.current?.click()}>
        Choose the file
      </button>
      <input
        ref={picker}
        type="file"
        accept=".xlsx,.csv"
        hidden
        aria-label="Inventory spreadsheet"
        onChange={(event) => {
          send(event.target.files?.[0]);
          event.target.value = ""; // so the same file can be chosen again after an error
        }}
      />
      {upload.error ? (
        <div role="alert" className="purchase-error">
          {upload.error}
        </div>
      ) : null}
    </div>
  );
}
