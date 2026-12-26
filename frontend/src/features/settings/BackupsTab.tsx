// Settings > Backups: "Save a backup now", where the copies go, and every backup the server really has (#256).
// The server makes one a day by itself. Where the second copy goes is picked here, from the places found on the PC.

import { CloseAccount } from "./CloseAccount";
import { DeletePerson } from "./DeletePerson";
import { DownloadEverything } from "./DownloadEverything";
import { RestoreArea } from "./RestoreArea";
import { useState } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import {
  backUpNow,
  chooseSecondFolder,
  downloadBackup,
  downloadZip,
  forgetSecondFolder,
  loadBackups,
  type Backup,
  type BackupList,
} from "./backupsApi";
import { serverTime } from "../../lib/serverTime";
import { when } from "./backupTimes";

const BYTES_PER_MB = 1024 * 1024;
/** Where CARDLOT itself runs. One spot, so the online version (#81) changes one word. */
const HOME_PLACE = "this PC";
/** Kept only in one browser, on purpose (#262): everything else is on the server, so in every backup. */
const NOT_IN_A_BACKUP_YET = "No backup can hold a card show sale that's typed but not saved yet: save it first.";

const madeAt = (backup: Backup) => when(backup.made_at);

/** The second place in words: "Google Drive", "OneDrive", "Drive E:", or the folder itself. */
function secondPlace(list: BackupList): string {
  const folder = list.second_folder;
  if (!folder) return "";
  const place = (list.places ?? []).find((one) => folder.toLowerCase().startsWith(one.path.toLowerCase()));
  return place ? place.name : folder;
}

export function BackupsTab({ say }: { say: (text: string) => void }) {
  const list = useLoad(loadBackups);
  const backUp = useAction();
  const download = useAction();
  const choose = useAction();
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [typed, setTyped] = useState("");

  if (!list.data) {
    return <section className="card set-card">{list.error || "Loading the backups…"}</section>;
  }
  const data = list.data;
  const { second_folder: secondFolder, backups } = data;
  const second = secondPlace(data);
  const outside = secondFolder && data.second_folder_found ? second : "";

  const makeOne = async () => {
    const result = await backUpNow();
    setProblems(result.problems);
    const where = [`Saved on ${HOME_PLACE}.`];
    if (result.second_folder && !result.problems.length) where.push(`Saved in ${secondPlace(result)}.`);
    setSaved(result.problems.length ? "" : where.join(" "));
    if (!result.problems.length) say("Backed up.");
  };
  const pick = (folder: string) =>
    choose.run(async () => {
      const result = await chooseSecondFolder(folder);
      setProblems(result.problems);
      setChoosing(false);
      setTyped("");
      if (!result.problems.length) say(`The second copy now goes to ${secondPlace(result)}.`);
    }, list.reload);
  const errors = [list.error, backUp.error, download.error, choose.error, ...problems].filter(Boolean);

  return (
    <>
      <section className="card set-card">
        <div className="set-backup-now">
          <button
            className="btn set-backup-button"
            disabled={backUp.busy}
            onClick={() => backUp.run(makeOne, list.reload)}
          >
            {backUp.busy ? "Saving a backup…" : "Save a backup now"}
          </button>
          <p className="set-about">
            Saves a copy of everything in CARDLOT: the books, cards, receipts and photos. It goes on {HOME_PLACE}
            {outside ? ` and in ${outside}` : " only"}.{" "}
            {outside ? "If this PC breaks, that copy brings everything back. " : ""}
            It changes nothing in CARDLOT, and it&apos;s safe to press any time. CARDLOT also does this by itself every
            day while it&apos;s running.
          </p>
          {saved ? <div className="set-saved">{saved}</div> : null}
        </div>
        <div className="set-row">
          <div>
            <b>Second copy</b>
            {secondFolder && data.second_folder_found ? (
              <div className="set-about">
                Each backup is also copied to {second === secondFolder ? secondFolder : `${second}: ${secondFolder}`}
                {data.second_folder_from === "windows" ? " (set in Windows with CARDLOT_BACKUP_DIR)" : ""}.
              </div>
            ) : secondFolder ? (
              <div className="set-warning">
                The second folder can&apos;t be found, so new backups are only on {HOME_PLACE}: {secondFolder}. If
                it&apos;s a drive, plug it in; the copy catches up by itself.
              </div>
            ) : (
              <div className="set-warning">
                Every backup is on this one PC. If its disk breaks, the books and the backups are both gone.
              </div>
            )}
            {secondFolder ? <LastOutsideCopy list={data} /> : null}
          </div>
          {data.can_choose_folder ? (
            <div className="set-row-buttons">
              <button className="btn2" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
                {secondFolder ? "Change the second place" : "Choose a second place"}
              </button>
              {data.second_folder_from === "settings" ? (
                <button
                  className="btn2"
                  disabled={choose.busy}
                  onClick={() => choose.run(forgetSecondFolder, list.reload)}
                >
                  Stop using it
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {choosing ? (
          <div className="set-places">
            <div className="set-warning">
              Pick a private place. The backups can be read by anyone who has the file: the books, bank lines and
              buyers&apos; details. Keep it somewhere private.
            </div>
            {data.places?.length ? (
              data.places.map((place) => (
                <button key={place.path} className="btn2" disabled={choose.busy} onClick={() => pick(place.path)}>
                  {place.name} <span className="set-about">{place.path}</span>
                </button>
              ))
            ) : (
              <div className="set-about">
                No OneDrive, Google Drive or plugged-in drive was found. Type a folder below.
              </div>
            )}
            <label className="set-place-typed">
              <span className="lbl">Or type a folder</span>
              <input className="in" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={"E:\\"} />
            </label>
            <button className="btn" disabled={choose.busy || !typed.trim()} onClick={() => pick(typed)}>
              {choose.busy ? "Checking the folder…" : "Use this folder"}
            </button>
            <div className="set-about">
              CARDLOT makes a CARDLOT-backups folder there, checks it can save in it, and copies the newest backup at
              once.
            </div>
          </div>
        ) : null}
        <div className="set-about">{NOT_IN_A_BACKUP_YET}</div>
        {errors.map((error) => (
          <div key={error} className="set-warning" role="alert">
            {error}
          </div>
        ))}
        {data.zips?.length ? (
          <table className="set-table" aria-label="Everything in one file">
            <thead>
              <tr>
                <th>Everything in one file (the newest three are kept)</th>
                <th>Size</th>
                {secondFolder ? <th>Second copy</th> : null}
                <th />
              </tr>
            </thead>
            <tbody>
              {data.zips.map((zip) => (
                <tr key={zip.name}>
                  <td>{zip.name}</td>
                  <td>{(zip.size_bytes / BYTES_PER_MB).toFixed(1)} MB</td>
                  {secondFolder ? <td>{zip.in_second_folder ? "✓ Yes" : "No"}</td> : null}
                  <td>
                    <button
                      className="btn2"
                      disabled={download.busy}
                      aria-label={`Download ${zip.name}`}
                      onClick={() => download.run(() => downloadZip(zip.name))}
                    >
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {data.zips?.length ? (
          <div className="set-about">
            Anyone who has this file can read the books, bank lines and buyers&apos; details. Keep it somewhere private.
          </div>
        ) : null}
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
          A download from this last list is the database only. The ZIP from &quot;Save a backup now&quot; has the
          receipts and photos too.
        </div>
      </section>
      <DownloadEverything />
      <DeletePerson />
      <RestoreArea
        zips={(data.zips ?? []).map((zip) => zip.name)}
        daily={backups.map((backup) => ({ name: backup.name, made: madeAt(backup) }))}
      />
      <CloseAccount />
    </>
  );
}

function LastOutsideCopy({ list }: { list: BackupList }) {
  const last = list.second_copy_last_worked;
  const [now] = useState(() => Date.now());
  const fresh = last && now - serverTime(last).getTime() < 2 * 24 * 60 * 60 * 1000;
  return (
    <>
      <div className={fresh ? "set-about" : "set-warning"}>
        {last ? `Last outside copy: ${when(last)}` : "No outside copy has been made yet."}
      </div>
      <div className="set-about">
        CARDLOT can only see that the file reached the folder, not that Google or OneDrive uploaded it.
      </div>
    </>
  );
}
