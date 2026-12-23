// Settings › Backups, apart from "Save a backup now": putting a backup back (#263). Check it, see what would be lost,
// type RESTORE. Today is saved first, and the swap happens when CARDLOT starts again; Undo puts today back.

import { useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import {
  askToRestore,
  cancelRestore,
  checkDropped,
  checkListed,
  liftEbayHold,
  loadRestoreStatus,
  undoRestore,
  type Checked,
} from "./restoreApi";

const COUNTED: [string, string][] = [
  ["cards", "cards"],
  ["journal_entries", "entries"],
  ["card_shows", "card shows"],
  ["card_photos", "photos"],
  ["receipts", "receipts"],
];

function problemOf(problem: unknown): string {
  return problem instanceof ApiError ? problem.message : "Something went wrong. Nothing was changed.";
}

export function RestoreArea({ zips }: { zips: string[] }) {
  const status = useLoad(loadRestoreStatus);
  const [chosen, setChosen] = useState<{ name: string; checked: Checked } | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      status.reload();
    } catch (failed) {
      setProblem(problemOf(failed));
    }
    setBusy(false);
  };
  const look = (name: string) => run(async () => setChosen({ name, checked: await checkListed(name) }));
  const dropped = (file: File | undefined) =>
    file ? run(async () => setChosen({ name: "", checked: await checkDropped(file) })) : undefined;
  const restore = () =>
    run(async () => {
      if (!chosen) return;
      await askToRestore(chosen.name, typed);
      setChosen(null);
      setTyped("");
    });

  const now = status.data;
  return (
    <section className="card set-card set-restore" aria-label="Restore">
      <h2 className="h2">Restore a backup</h2>
      <p className="set-about">
        Puts everything in CARDLOT back to how it was when a backup was made. Anything entered after that is replaced.
        CARDLOT saves a backup of today first, so you can undo it.
      </p>

      {now?.pending ? (
        <div className="set-warning" role="status">
          {now.pending} goes back when CARDLOT starts again. Close both CARDLOT windows and start it again to finish.{" "}
          <button className="btn2" disabled={busy} onClick={() => run(cancelRestore)}>
            Don&apos;t restore
          </button>
        </div>
      ) : null}
      {now?.last && !now.pending ? (
        <div className={now.last.ok ? "set-saved" : "set-warning"} role="status">
          {now.last.ok
            ? `CARDLOT is back to ${now.last.backup}. Everyone signs in again, with the password from that time. On a new PC, set the same bank and eBay keys as before: then both work without connecting them again.`
            : `The restore didn't happen, and the books are as they were: ${now.last.reason}`}
          {now.last.ok && now.last.saved_first ? (
            <span>
              {" "}
              To undo it, type RESTORE below and press Undo.{" "}
              <button
                className="btn2"
                disabled={busy || typed.trim() !== "RESTORE"}
                onClick={() => run(() => undoRestore(typed))}
              >
                Undo
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {now?.ebay_on_hold ? (
        <div className="set-warning" role="status">
          Catching up with eBay: nothing goes to eBay until the cards sold, listed or added since the backup are
          checked.{" "}
          <button className="btn2" disabled={busy} onClick={() => run(liftEbayHold)}>
            Checked: lift the hold
          </button>
        </div>
      ) : null}

      <label className="set-restore-drop">
        <span className="lbl">Drop a CARDLOT backup ZIP here, or pick it</span>
        <input type="file" accept=".zip,.db" aria-label="Backup file" onChange={(e) => dropped(e.target.files?.[0])} />
      </label>
      {zips.length ? (
        <div className="set-row-buttons">
          {zips.map((name) => (
            <button key={name} className="btn2" disabled={busy} onClick={() => look(name)}>
              Restore {name}
            </button>
          ))}
        </div>
      ) : null}

      {chosen ? (
        <div className="set-restore-check" aria-label="What would change">
          <table className="purchase-lines">
            <thead>
              <tr>
                <th />
                <th>The backup</th>
                <th>Now</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Made</td>
                <td>{chosen.checked.backup.made_at ?? "—"}</td>
                <td />
              </tr>
              {COUNTED.map(([key, words]) => (
                <tr key={key}>
                  <td>{words}</td>
                  <td>{chosen.checked.backup.counts[key] ?? 0}</td>
                  <td>{chosen.checked.now.counts[key] ?? 0}</td>
                </tr>
              ))}
              <tr>
                <td>Last entry</td>
                <td>{chosen.checked.backup.last_entry_date ?? "—"}</td>
                <td>{chosen.checked.now.last_entry_date ?? "—"}</td>
              </tr>
            </tbody>
          </table>
          {[...chosen.checked.lost, ...chosen.checked.notes].map((line) => (
            <div key={line} className="set-warning">
              {line}
            </div>
          ))}
          <label>
            <span className="lbl">Type RESTORE to go on</span>{" "}
            <input className="in" aria-label="Type RESTORE" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>{" "}
          <button className="btn" disabled={busy || typed.trim() !== "RESTORE"} onClick={() => void restore()}>
            {busy ? "Saving today first…" : "Restore"}
          </button>{" "}
          <button className="btn2" onClick={() => setChosen(null)}>
            Cancel
          </button>
        </div>
      ) : null}
      {problem ? (
        <div role="alert" className="set-warning">
          {problem}
        </div>
      ) : null}
    </section>
  );
}
