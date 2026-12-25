// DEVELOPMENT TOOLS (#475): the one question before data is cleared, or before a file is added to data that is there.
// The server saves a backup first, and clears nothing if that fails (backend/cardlot/development/clear_everything.py).

import { useEscapeToClose } from "../../lib/useEscape";
import { useAction } from "../bookkeeping/useLoad";
import { count } from "../inventory/spreadsheet/spreadsheetLogic";
import "../inventory/inventory.css";
import { clearData, type Cleared, type InHere, type WhatToClear } from "./betaTestingApi";

interface ClearDialogProps {
  what: WhatToClear;
  inHere: InHere;
  /** The file that is loaded next. Then adding it to what is there is a choice too. */
  nextFile?: File;
  onAdd: () => void;
  onCleared: (cleared: Cleared) => void;
  onClose: () => void;
}

export function ClearDialog({ what, inHere, nextFile, onAdd, onCleared, onClose }: ClearDialogProps) {
  const clearing = useAction();
  const close = () => {
    if (!clearing.busy) onClose();
  };
  useEscapeToClose(close);
  const title = nextFile
    ? "There is data in here already"
    : what === "cards"
      ? "Clear the cards?"
      : "Clear everything?";
  const clear = () => void clearing.run(async () => onCleared(await clearData(what)));

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card beta-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="h2">{title}</h2>
        {nextFile ? (
          <p>
            Add <b>{nextFile.name}</b> to it, or clear everything first?
          </p>
        ) : null}
        {what === "cards" ? <CardsGo /> : <EverythingGoes inHere={inHere} />}
        <p>A backup of everything is saved first. If that fails, nothing is cleared.</p>
        {clearing.error ? (
          <div role="alert" className="purchase-error">
            {clearing.error}
          </div>
        ) : null}
        <div className="purchase-actions beta-buttons">
          <button className="btn2" disabled={clearing.busy} onClick={close}>
            Cancel
          </button>
          {nextFile ? (
            <button className="btn2" disabled={clearing.busy} onClick={onAdd}>
              Add to it
            </button>
          ) : null}
          <button className="btn" disabled={clearing.busy} onClick={clear}>
            {clearing.busy ? "Clearing…" : nextFile ? "Clear everything first" : "Yes, clear it"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CardsGo() {
  return (
    <ul>
      <li>Every card goes, with its photos and anything added to it by hand.</li>
      <li>Cards already sold in CARDLOT stay, because the books need them.</li>
      <li>The books stay as they are, including purchases you booked.</li>
    </ul>
  );
}

function EverythingGoes({ inHere }: { inHere: InHere }) {
  return (
    <>
      <p>Clearing everything takes out:</p>
      <ul>
        <li>
          {count(inHere.cards, "card")}, {count(inHere.sales, "sale")} and{" "}
          {count(inHere.journal_entries, "journal entry", "journal entries")}
        </li>
        <li>the rest of the books, the chart of accounts, photos, receipts and documents</li>
        <li>the calendar, to-dos, notes, history and settings, and what this browser hasn't saved yet</li>
      </ul>
      <p>Only the logins stay.</p>
    </>
  );
}
