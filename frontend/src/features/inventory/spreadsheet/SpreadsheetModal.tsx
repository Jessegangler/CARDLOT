// Bring in a spreadsheet of cards (#433), whatever its columns are called: drop the file, check how it is read, save.
// Nothing is saved before "Yep, that looks right". The file stays in memory, so every change reads it again.

import { useEffect, useRef, useState } from "react";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { useEscapeToClose } from "../../../lib/useEscape";
import { useAction } from "../../bookkeeping/useLoad";
import { CheckStep } from "./CheckStep";
import { DropStep } from "./DropStep";
import { ResultStep } from "./ResultStep";
import { readSpreadsheet, saveSpreadsheet, type Preview, type SheetImport } from "./spreadsheetApi";
import { NO_CHOICES, count, type Choices } from "./spreadsheetLogic";
import "../inventory.css";
import "./spreadsheet.css";

/** A file as it was read last. */
interface Read {
  file: File;
  choices: Choices;
  preview: Preview;
}

interface SpreadsheetModalProps extends ViewProps {
  /** A file that was picked already: the window starts by reading it. */
  firstFile?: File;
  /** "See your cards", where closing the window isn't enough to see them. */
  onSeeCards?: () => void;
}

export function SpreadsheetModal({ v, firstFile, onSeeCards = v.closeSpreadsheet }: SpreadsheetModalProps) {
  const [read, setRead] = useState<Read | null>(null);
  const [saved, setSaved] = useState<SheetImport | null>(null);
  /** The choices being read now; the answer isn't here yet. */
  const [asked, setAsked] = useState<Choices | null>(firstFile ? NO_CHOICES : null);
  const [readError, setReadError] = useState("");
  const latest = useRef(0);
  const saving = useAction();

  const close = () => {
    if (!saving.busy) v.closeSpreadsheet();
  };
  useEscapeToClose(close);

  const readFile = (file: File, choices: Choices) => {
    setAsked(choices);
    setReadError("");
    saving.clearError();
    return showPreview(file, choices);
  };

  const showPreview = async (file: File, choices: Choices) => {
    const request = ++latest.current;
    try {
      const preview = await readSpreadsheet(file, choices);
      if (request !== latest.current) return; // something else was chosen since
      setRead({ file, choices, preview });
    } catch (reason) {
      if (request !== latest.current) return;
      setReadError(reason instanceof Error ? reason.message : "That file could not be read.");
    }
    setAsked(null); // after an error, back to the choices that did work
  };

  useEffect(() => {
    if (firstFile) void showPreview(firstFile, NO_CHOICES);
  }, [firstFile]);

  const startAgain = () => {
    latest.current += 1;
    setRead(null);
    setSaved(null);
    setAsked(null);
    setReadError("");
    saving.clearError();
  };

  const save = ({ file, choices, preview }: Read) =>
    saving.run(async () => {
      const made = await saveSpreadsheet(file, choices, preview);
      setSaved(made);
      v.inventoryChanged(`${count(made.cards, "card")} brought in from ${made.file_name}.`);
    });

  const undone = (row: SheetImport) => {
    v.inventoryChanged(`${row.file_name} is undone: ${count(row.cards, "card")} taken out.`);
    if (saved) startAgain();
  };

  return (
    <Overlay label="Bring in a spreadsheet">
      <div className="card purchase-card sheet-window">
        <div className="purchase-head">
          <h2 className="h2">Bring in a spreadsheet</h2>
          <button className="btn2" aria-label="Close" disabled={saving.busy} onClick={close}>
            ✕
          </button>
        </div>
        {saved ? (
          <ResultStep
            made={saved}
            problems={read?.preview.problems ?? []}
            onUndone={undone}
            onRenamed={(name) => {
              setSaved({ ...saved, name });
              v.inventoryChanged(`The cards from ${saved.file_name} are found under ${name} now.`);
            }}
            onAnother={startAgain}
            onSeeCards={onSeeCards}
          />
        ) : read ? (
          <CheckStep
            preview={read.preview}
            choices={asked ?? read.choices}
            isReading={asked !== null}
            isSaving={saving.busy}
            error={readError || saving.error}
            onChange={(choices) => void readFile(read.file, choices)}
            onSave={() => void save(read)}
            onStartAgain={startAgain}
          />
        ) : (
          <DropStep
            isReading={asked !== null}
            error={readError}
            onFile={(file) => void readFile(file, NO_CHOICES)}
            onUndone={undone}
            onRenamed={(row, name) =>
              v.inventoryChanged(`The cards from ${row.file_name} are found under ${name} now.`)
            }
          />
        )}
      </div>
    </Overlay>
  );
}
