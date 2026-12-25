// DEVELOPMENT TOOLS (#475): Settings › Beta testing, only in the practice copy: clear the data, and load a made-up file
// or your own through the normal import (backend/cardlot/development/README.md).

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { SpreadsheetDrop } from "../inventory/spreadsheet/SpreadsheetDrop";
import { SpreadsheetModal } from "../inventory/spreadsheet/SpreadsheetModal";
import { count } from "../inventory/spreadsheet/spreadsheetLogic";
import "./betaTesting.css";
import {
  downloadDummyFile,
  fetchDummyFile,
  loadInHere,
  type Cleared,
  type DummyFile,
  type InHere,
  type WhatToClear,
} from "./betaTestingApi";
import { ClearDialog } from "./ClearDialog";
import { forgetBrowserCopies, startOver } from "./startOver";

interface Asking {
  what: WhatToClear;
  nextFile?: File;
}

export function BetaTestingTab({ v }: ViewProps) {
  const inHere = useLoad(loadInHere);
  const getting = useAction();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [importing, setImporting] = useState<File | null>(null);
  /** Everything was cleared, and the app is loaded again once the import window closes. */
  const [isStartingOver, setIsStartingOver] = useState(false);
  const [filesLeft, setFilesLeft] = useState(0);
  const now = inHere.data;

  const load = (file: File) => {
    if (!now) return;
    const isEmpty = !now.cards && !now.sales && !now.journal_entries;
    if (isEmpty) setImporting(file);
    else setAsking({ what: "everything", nextFile: file });
  };

  const cleared = ({ what, nextFile }: Asking, done: Cleared) => {
    setAsking(null);
    setFilesLeft(done.files_left);
    if (what === "cards") {
      v.inventoryChanged("The cards are cleared.");
      inHere.reload();
      return;
    }
    forgetBrowserCopies();
    if (nextFile) {
      setIsStartingOver(true);
      setImporting(nextFile);
    } else startOver();
  };

  const closeImport = () => {
    setImporting(null);
    if (isStartingOver) startOver();
    else inHere.reload();
  };
  const seeCards = () => {
    v.openPage({ screen: "inventory", tab: "db" });
    if (isStartingOver) startOver();
  };

  return (
    <>
      {inHere.error ? (
        <div role="alert" className="purchase-error">
          {inHere.error}
        </div>
      ) : null}
      {now ? <WhatIsInHere now={now} openBackups={() => v.openSettings("backups")} /> : null}
      {filesLeft ? (
        <div role="alert" className="purchase-error">
          {count(filesLeft, "file")} could not be deleted, because another program has it open.
        </div>
      ) : null}
      <section className="card set-card">
        <h2 className="h2">Dummy files</h2>
        <p className="set-about">
          Made-up businesses. Each file goes through the normal import, and you check it first.
        </p>
        {getting.error ? (
          <div role="alert" className="purchase-error">
            {getting.error}
          </div>
        ) : null}
        <ul className="beta-files">
          {now?.dummy_files.map((file) => (
            <DummyFileCard
              key={file.name}
              file={file}
              isBusy={getting.busy}
              onLoad={() => void getting.run(async () => load(await fetchDummyFile(file.name)))}
              onDownload={() => void getting.run(() => downloadDummyFile(file.name))}
            />
          ))}
        </ul>
      </section>
      <section className="card set-card">
        <h2 className="h2">Use my own file</h2>
        <SpreadsheetDrop isReading={!now} error="" onFile={load} />
      </section>
      <section className="card set-card">
        <h2 className="h2">Clear the data</h2>
        <ClearChoice
          label="Cards only"
          about="Takes out every card. Cards already sold in CARDLOT stay, and so do the books."
          isOff={!now?.cards}
          onClick={() => setAsking({ what: "cards" })}
        />
        <ClearChoice
          label="Everything"
          about="Cards, sales, books and photos, back to a new, empty CARDLOT."
          isOff={!now}
          onClick={() => setAsking({ what: "everything" })}
        />
      </section>
      {asking && now ? (
        <ClearDialog
          {...asking}
          inHere={now}
          onAdd={() => {
            setAsking(null);
            setImporting(asking.nextFile ?? null);
          }}
          onCleared={(done) => cleared(asking, done)}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {importing ? (
        <SpreadsheetModal v={{ ...v, closeSpreadsheet: closeImport }} firstFile={importing} onSeeCards={seeCards} />
      ) : null}
    </>
  );
}

function WhatIsInHere({ now, openBackups }: { now: InHere; openBackups: () => void }) {
  return (
    <section className="card set-card">
      <h2 className="h2">What's in here now</h2>
      <p className="beta-totals">
        <b>{count(now.cards, "card")}</b> for {formatCents(now.cost_cents)} in total, and{" "}
        <b>{count(now.sales, "sale")}</b>
      </p>
      <p className="set-about">{now.last_file ? `Loaded last: ${now.last_file}` : "No file loaded yet."}</p>
      {now.newest_backup ? (
        <div>
          <p className="set-about">Newest backup of everything: {now.newest_backup}</p>
          <button className="btn2" onClick={openBackups}>
            Put a backup back
          </button>
        </div>
      ) : null}
    </section>
  );
}

interface DummyFileCardProps {
  file: DummyFile;
  isBusy: boolean;
  onLoad: () => void;
  onDownload: () => void;
}

function DummyFileCard({ file, isBusy, onLoad, onDownload }: DummyFileCardProps) {
  return (
    <li className="beta-file">
      <h3>{file.business}</h3>
      <p>{file.about}</p>
      <p className="set-about">
        {count(file.cards, "card")} for {formatCents(file.cost_cents)}
      </p>
      <div className="beta-buttons">
        <button className="btn" disabled={isBusy} aria-label={`Load ${file.business}`} onClick={onLoad}>
          Load this
        </button>
        <button className="btn2" disabled={isBusy} aria-label={`Download ${file.business}`} onClick={onDownload}>
          Download
        </button>
      </div>
    </li>
  );
}

interface ClearChoiceProps {
  label: string;
  about: string;
  isOff: boolean;
  onClick: () => void;
}

function ClearChoice({ label, about, isOff, onClick }: ClearChoiceProps) {
  return (
    <div className="beta-clear">
      <button className="btn2" disabled={isOff} onClick={onClick}>
        {label}
      </button>
      <p className="set-about">{about}</p>
    </div>
  );
}

/** The tab in Settings' tab strip, kept here so Settings needs only one line for it. */
export function BetaTestingTabButton({ on, open }: { on: boolean; open: () => void }) {
  return (
    <button role="tab" aria-selected={on} className={on ? "acctTab acctTabOn" : "acctTab"} onClick={open}>
      Beta testing
    </button>
  );
}
