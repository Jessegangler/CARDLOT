// Settings › Backups, "Download everything" (#446): spreadsheets, photos and papers to use without CARDLOT. The server
// makes the file in the background, so this looks every few seconds whether it is ready.

import { useEffect } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { when } from "./backupTimes";
import { downloadEverything, loadEverything, makeEverything } from "./downloadEverythingApi";

const BYTES_PER_MB = 1024 * 1024;
const LOOK_AGAIN_MS = 3000;

export function DownloadEverything() {
  const { data, error, loading, reload } = useLoad(loadEverything);
  const make = useAction();
  const download = useAction();
  const making = data?.making ?? false;

  useEffect(() => {
    if (!making || loading) return;
    const timer = setTimeout(reload, LOOK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [making, loading, reload]);

  const ready = data?.download;
  const errors = [error, make.error, download.error, data?.problem].filter(Boolean);
  return (
    <section className="card set-card set-everything">
      <div>
        <b>Download everything</b>
        <div className="set-about">
          One ZIP that works without CARDLOT: your cards, sales, contacts, mileage and every booked line as Excel files,
          with the photos, receipts and documents. A page inside explains the files. To put CARDLOT back or move it, use
          a backup instead.
        </div>
      </div>
      <button className="btn2" disabled={!data || making || make.busy} onClick={() => make.run(makeEverything, reload)}>
        {making ? "Making the file…" : ready ? "Make a new one" : "Make the file"}
      </button>
      {making ? (
        <div className="set-about" role="status">
          This can take some minutes. You can go on working, and come back here for it.
        </div>
      ) : null}
      {ready && !making ? (
        <div>
          <button
            className="btn"
            disabled={download.busy}
            onClick={() => download.run(() => downloadEverything(ready.name))}
          >
            {download.busy ? "Downloading…" : `Download (${(ready.size_bytes / BYTES_PER_MB).toFixed(1)} MB)`}
          </button>
          <div className="set-about">
            Made {when(ready.made_at)}. CARDLOT deletes it on {when(ready.deleted_at)}. Anyone who has this file can
            read your books and buyers&apos; details, so keep it somewhere private.
          </div>
        </div>
      ) : null}
      {errors.map((text) => (
        <div key={text} className="set-warning" role="alert">
          {text}
        </div>
      ))}
    </section>
  );
}
