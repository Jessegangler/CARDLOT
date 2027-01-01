// Settings › Backups, apart from "Save a backup now": putting a backup back (#263). Check it, see what would be lost,
// type RESTORE. Today is saved first, and the swap happens when CARDLOT starts again; Undo puts today back.

import { useEffect, useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import { when } from "./backupTimes";
import {
  askToRestore,
  cancelRestore,
  checkDropped,
  checkListed,
  liftEbayHold,
  loadRestoreStatus,
  restoredAndOpenAgain,
  settleCard,
  undoRestore,
  type Checked,
  type RestoredCard,
  type RestoreStatus,
} from "./restoreApi";

const COUNTED: [string, string][] = [
  ["cards", "cards"],
  ["journal_entries", "entries"],
  ["card_shows", "card shows"],
  ["card_photos", "photos"],
  ["receipts", "receipts"],
];

const isRestarting = (status: RestoreStatus | null | undefined) => !!status?.pending && !!status.restarts_itself;

function problemOf(problem: unknown): string {
  return problem instanceof ApiError ? problem.message : "Something went wrong. Nothing was changed.";
}

export function RestoreArea({ zips, daily = [] }: { zips: string[]; daily?: { name: string; made: string }[] }) {
  const status = useLoad(loadRestoreStatus);
  const [chosen, setChosen] = useState<{ name: string; checked: Checked } | null>(null);
  const [typed, setTyped] = useState("");
  // Undo has a box of its own: the one for a picked backup is only there while one is picked.
  const [undoTyped, setUndoTyped] = useState("");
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
  const restarting = isRestarting(now);
  useEffect(() => {
    if (restarting) void restoredAndOpenAgain().then(() => window.location.reload());
  }, [restarting]);

  return (
    <section className="card set-card set-restore" aria-label="Restore">
      <h2 className="h2">Restore a backup</h2>
      <p className="set-about">
        Puts everything in CARDLOT back to how it was when a backup was made. Anything entered after that is replaced.
        CARDLOT saves a backup of today first, so you can undo it.
      </p>

      {restarting ? (
        <div className="set-warning" role="status">
          Putting {now?.pending} back. CARDLOT closes and opens again by itself, which can take a few minutes. Leave
          this page open: it loads again when it is done.
        </div>
      ) : null}
      {now?.pending && !restarting ? (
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
            ? `CARDLOT is back to ${now.last.backup}. Everyone signs in again, with the password from that time. On a new PC, connect the bank and eBay again under Connections: a backup never holds a sign-in or a key.`
            : `The restore didn't happen, and the books are as they were: ${now.last.reason}`}
          {now.last.ok && now.last.saved_first ? (
            <span>
              {" "}
              To undo it, type RESTORE and press Undo.{" "}
              <input
                className="in"
                aria-label="Type RESTORE to undo"
                value={undoTyped}
                onChange={(e) => setUndoTyped(e.target.value)}
              />{" "}
              <button
                className="btn2"
                disabled={busy || undoTyped.trim() !== "RESTORE"}
                onClick={() =>
                  run(async () => {
                    await undoRestore(undoTyped);
                    setUndoTyped("");
                  })
                }
              >
                Undo
              </button>
            </span>
          ) : null}
        </div>
      ) : null}
      {now?.ebay_on_hold ? (
        <CatchingUp
          compared={now.compared !== false}
          cards={now.cards ?? []}
          busy={busy}
          settle={(id) => run(() => settleCard(id))}
          lift={() => run(liftEbayHold)}
        />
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
      {daily.length ? (
        <label>
          <span className="lbl">Or go back to a daily backup</span>
          <select className="in set-select" value="" disabled={busy} onChange={(e) => look(e.target.value)}>
            <option value="">Pick a day…</option>
            {daily.map((one) => (
              <option key={one.name} value={one.name}>
                {one.made}
              </option>
            ))}
          </select>
        </label>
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
                <td>{chosen.checked.backup.made_at ? when(chosen.checked.backup.made_at) : "—"}</td>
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

/** The world outside didn't go back: every card changed since the backup is looked at before eBay is used again. */
function CatchingUp({
  compared,
  cards,
  busy,
  settle,
  lift,
}: {
  compared: boolean;
  cards: RestoredCard[];
  busy: boolean;
  settle: (id: number) => void;
  lift: () => void;
}) {
  return (
    <div className="set-restore-check" role="status">
      <div className="set-warning">
        Catching up with eBay: nothing goes to eBay until the cards sold, listed or added since the backup are checked.
      </div>
      {compared ? null : (
        <div className="set-about">
          There were no newer books here to compare with, so check by hand: open your orders and listings on eBay, and
          enter every sale since the backup. If this is a new PC, never use CARDLOT on the old one again: both would
          talk to eBay and the bank.
        </div>
      )}
      {cards.length ? (
        <>
          <div className="set-about">
            For each card, enter again what happened: that takes it off this list. If nothing needs entering, press
            Settled. Until then it can&apos;t be listed or sold any other way.
          </div>
          <table className="set-table" aria-label="Cards changed since the backup">
            <tbody>
              {cards.map((card) => (
                <tr key={card.id}>
                  <td>
                    <b>{card.serial}</b> {card.description}
                    <div className="set-about">{card.what}</div>
                  </td>
                  <td>
                    <button
                      className="btn2"
                      disabled={busy}
                      aria-label={`${card.serial} is settled`}
                      onClick={() => settle(card.id)}
                    >
                      Settled
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <button className="btn2" disabled={busy} onClick={lift}>
          Checked: lift the hold
        </button>
      )}
    </div>
  );
}
