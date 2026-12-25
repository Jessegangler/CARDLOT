// Where a spreadsheet of cards is dropped or chosen. It only hands the file on.

import { useRef, useState, type DragEvent } from "react";
import "../inventory.css";

interface SpreadsheetDropProps {
  isReading: boolean;
  error: string;
  onFile: (file: File) => void;
}

export function SpreadsheetDrop({ isReading, error, onFile }: SpreadsheetDropProps) {
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const send = (file: File | undefined) => {
    if (file && !isReading) onFile(file);
  };
  const hover = (event: DragEvent) => {
    event.preventDefault(); // without this the browser opens the file instead
    setOver(true);
  };

  return (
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
  );
}
