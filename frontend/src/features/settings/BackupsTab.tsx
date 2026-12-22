// Settings > Backups: every backup the server really has, "Back up now" and downloads. The server makes one a day.

import { useState } from "react";
import { serverTime } from "../../lib/serverTime";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { backUpNow, downloadBackup, loadBackups, type Backup } from "./backupsApi";

const BYTES_PER_MB = 1024 * 1024;

const madeAt = (backup: Backup) =>
  serverTime(backup.made_at).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function BackupsTab({ say }: { say: (text: string) => void }) {
  const list = useLoad(loadBackups);
  const backUp = useAction();
  const download = useAction();
  const [problems, setProblems] = useState<string[]>([]);

  const makeOne = async () => {
    const result = await backUpNow();
    setProblems(result.problems);
    if (!result.problems.length) say("Backed up.");
  };

  if (!list.data) {
    return <section className="card set-card">{list.error || "Loading the backups…"}</section>;
  }
  const { second_folder: secondFolder, backups } = list.data;
  const errors = [list.error, backUp.error, download.error, ...problems].filter(Boolean);
  return (
    <section className="card set-card">
      <div className="set-row">
        <div>
          <b>Automatic backups</b>
          <div className="set-about">
            Every day, while CARDLOT is running: all of the books, receipts, card photos and imported files. The last 14
            days and the last 12 month-ends are kept.
          </div>
        </div>
        <button className="btn" disabled={backUp.busy} onClick={() => backUp.run(makeOne, list.reload)}>
          {backUp.busy ? "Backing up…" : "Back up now"}
        </button>
      </div>
      <div className="set-row">
        <div>
          <b>Second copy</b>
          {secondFolder && list.data.second_folder_found ? (
            <div className="set-about">Each backup is also copied to {secondFolder}</div>
          ) : secondFolder ? (
            <div className="set-warning">
              The second folder can&apos;t be found, so new backups are only on this PC: {secondFolder}
            </div>
          ) : (
            <div className="set-warning">
              Every backup is on this one PC. If its disk breaks, the books and the backups are both gone. The Backups
              part of docs/GO_LIVE.md says how to add a second folder.
            </div>
          )}
        </div>
      </div>
      {errors.map((error) => (
        <div key={error} className="set-warning" role="alert">
          {error}
        </div>
      ))}
      {backups.length ? (
        <table className="set-table">
          <thead>
            <tr>
              <th>Backup</th>
              <th>Size</th>
              <th>Check</th>
              {secondFolder ? <th>Second copy</th> : null}
              <th />
            </tr>
          </thead>
          <tbody>
            {backups.map((backup) => (
              <tr key={backup.name}>
                <td>{madeAt(backup)}</td>
                <td>{(backup.size_bytes / BYTES_PER_MB).toFixed(1)} MB</td>
                <td>{backup.passed_check ? "✓ Passed" : "Not checked"}</td>
                {secondFolder ? <td>{backup.in_second_folder ? "✓ Yes" : "No"}</td> : null}
                <td>
                  <button
                    className="btn2"
                    disabled={download.busy}
                    aria-label={`Download the backup from ${madeAt(backup)}`}
                    onClick={() => download.run(() => downloadBackup(backup.name))}
                  >
                    Download
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="set-about">No backups yet.</div>
      )}
      <div className="set-about">
        A download is the database only. Receipts and photos are in the backups folder, under &quot;files&quot;.
      </div>
    </section>
  );
}
