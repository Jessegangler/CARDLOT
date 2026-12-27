// One document in the list, with its buttons and its earlier versions. A deleted one can only be downloaded or restored.

import { useRef, useState } from "react";
import { shortDate } from "../../bookkeeping/format";
import { serverTime } from "../../../lib/serverTime";
import {
  ACCEPTED_FILES,
  changeDocument,
  deleteDocument,
  downloadDocument,
  renewDocument,
  restoreDocument,
  setPaidAnotherWay,
  saveExpiry,
  uploadNewVersion,
  type CompanyDocument,
  type DocumentVersion,
  type Expiry,
} from "./documentsApi";
import { badgeClass, costSummary, expiresLabel, expirySummary, isWebAddress } from "./expiry";
import { ChangeExpiry, RenewForm } from "./ExpiryForms";
import { PaperOnScreen } from "./PaperOnScreen";
import { canShow, openPaper, printPaper } from "./showPaper";

interface DocumentRowProps {
  document: CompanyDocument;
  /** The folders a paper can be moved to. */
  folders: string[];
  canChange: boolean;
  busy: boolean;
  /** Runs one step, then shows the message and reads the list again. */
  act: (step: () => Promise<unknown>, message: string) => Promise<void>;
  /** Opens the expense form, filled in with what renewing this cost. Missing for who can't log expenses. */
  logExpense?: (document: CompanyDocument) => void;
}

const KB = 1024;

function sizeLabel(bytes: number): string {
  if (bytes < KB * KB) return `${Math.max(1, Math.round(bytes / KB))} KB`;
  return `${(bytes / KB / KB).toFixed(1)} MB`;
}

function dayOf(iso: string): string {
  return serverTime(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function addedLabel(version: DocumentVersion): string {
  return `added ${dayOf(version.uploaded_at)} by ${version.uploaded_by} · ${sizeLabel(version.size)}`;
}

export function DocumentRow({ document, folders, canChange, busy, act, logExpense }: DocumentRowProps) {
  const [changing, setChanging] = useState<"name" | "folder" | "expiry" | "renew" | null>(null);
  const [onScreen, setOnScreen] = useState<Blob | null>(null);
  const [opening, setOpening] = useState(false);
  const [openProblem, setOpenProblem] = useState("");
  const [showsEarlier, setShowsEarlier] = useState(false);
  const newVersion = useRef<HTMLInputElement>(null);
  const { id, name, folder, deleted_at: deletedAt, earlier_versions: earlier } = document;

  const download = (version: DocumentVersion) =>
    void act(() => downloadDocument(version), `${version.name} is in your downloads.`);
  const save = async (change: { name?: string; folder?: string }) => {
    await act(
      async () => {
        await changeDocument(id, change);
        setChanging(null);
      },
      change.folder ? `${name} is now in ${change.folder}.` : "The new name is saved.",
    );
  };
  const setExpiry = (expiry: Expiry | null) =>
    void act(
      async () => {
        await saveExpiry(id, expiry);
        setChanging(null);
      },
      expiry ? `${name} expires ${shortDate(expiry.expires_on)}.` : `${name} has no expiration date any more.`,
    );
  const renew = (file: File, expiresOn: string, costCents: number, costAccountId: number | null) =>
    void act(
      () => renewDocument(id, file, expiresOn, costCents, costAccountId),
      `${file.name} is renewed until ${shortDate(expiresOn)}. The old one is under its “Earlier versions”.`,
    );
  /** Fetches the paper, then shows or prints it. */
  const open = async (then: (paper: Blob) => unknown) => {
    setOpening(true);
    setOpenProblem("");
    try {
      await then(await openPaper(document));
    } catch (error) {
      setOpenProblem(error instanceof Error ? error.message : "It could not be opened.");
    } finally {
      setOpening(false);
    }
  };
  const toggle = (form: typeof changing) => setChanging(changing === form ? null : form);
  const stillExpires = document.expires_on ? ` It still expires ${shortDate(document.expires_on)}.` : "";
  const replaceWith = (file: File | undefined) => {
    if (file)
      void act(
        () => uploadNewVersion(id, file),
        `${file.name} took the place of ${name}, which is kept.${stillExpires}`,
      );
    if (newVersion.current) newVersion.current.value = ""; // so the same file can be picked again
  };

  return (
    <section className="papers-row" aria-label={name}>
      <div className="papers-about">
        <b>{name}</b>
        <small>
          {folder} · {addedLabel(document)}
          {deletedAt ? ` · deleted ${dayOf(deletedAt)} by ${document.deleted_by}` : ""}
        </small>
        {document.days_left !== null && !deletedAt ? (
          <>
            <small>
              {expirySummary(document)}
              {isWebAddress(document.renew_at) ? (
                <>
                  {" · "}
                  <a href={document.renew_at} target="_blank" rel="noopener noreferrer">
                    Where to renew it
                  </a>
                </>
              ) : null}
            </small>
            {document.cost_state ? <small>{costSummary(document)}</small> : null}
            <span className={badgeClass(document.days_left)}>{expiresLabel(document.days_left)}</span>
          </>
        ) : null}
      </div>
      <div className="papers-actions">
        {canChange && !deletedAt && document.renews_every_months ? (
          <button className="btn" disabled={busy} onClick={() => toggle("renew")}>
            Renew
          </button>
        ) : null}
        {canChange && !deletedAt && document.cost_state === "waiting" ? (
          <>
            {logExpense ? (
              <button className="btn2" disabled={busy} onClick={() => logExpense(document)}>
                I paid it myself
              </button>
            ) : null}
            <button
              className="btn2"
              disabled={busy}
              onClick={() => void act(() => setPaidAnotherWay(id, true), `Reconcile won't suggest ${name} any more.`)}
            >
              Paid another way
            </button>
          </>
        ) : null}
        {canChange && !deletedAt && document.cost_state === "paid_another_way" ? (
          <button
            className="btn2"
            disabled={busy}
            onClick={() => void act(() => setPaidAnotherWay(id, false), `${name} waits for its payment again.`)}
          >
            Not paid yet
          </button>
        ) : null}
        {canShow(document) && !deletedAt ? (
          <>
            <button className="btn2" disabled={opening} onClick={() => void open(setOnScreen)}>
              Show
            </button>
            <button className="btn2" disabled={opening} onClick={() => void open(printPaper)}>
              Print
            </button>
          </>
        ) : null}
        <button className="btn2" disabled={busy} onClick={() => download(document)}>
          Download
        </button>
        {canChange && deletedAt ? (
          <button
            className="btn2"
            disabled={busy}
            onClick={() => void act(() => restoreDocument(id), `${name} is back in ${folder}.`)}
          >
            Restore
          </button>
        ) : null}
        {canChange && !deletedAt ? (
          <>
            <button className="btn2" disabled={busy} onClick={() => newVersion.current?.click()}>
              New version
            </button>
            <input
              ref={newVersion}
              type="file"
              hidden
              accept={ACCEPTED_FILES}
              aria-label={`New version of ${name}`}
              onChange={(event) => replaceWith(event.target.files?.[0])}
            />
            <button className="btn2" disabled={busy} onClick={() => toggle("expiry")}>
              {document.expires_on ? "Change expiration" : "This expires"}
            </button>
            <button className="btn2" disabled={busy} onClick={() => toggle("name")}>
              Rename
            </button>
            <button className="btn2" disabled={busy} onClick={() => toggle("folder")}>
              Move
            </button>
            <button
              className="btn2"
              disabled={busy}
              onClick={() =>
                void act(() => deleteDocument(id), `${name} is deleted. To bring it back, open “Deleted”.`)
              }
            >
              Delete
            </button>
          </>
        ) : null}
      </div>
      {openProblem ? (
        <div className="papers-error" role="alert">
          {openProblem}
        </div>
      ) : null}
      {onScreen ? <PaperOnScreen name={name} paper={onScreen} close={() => setOnScreen(null)} /> : null}
      {changing === "renew" ? (
        <RenewForm document={document} busy={busy} close={() => setChanging(null)} renew={renew} />
      ) : null}
      {changing === "expiry" ? (
        <ChangeExpiry document={document} busy={busy} close={() => setChanging(null)} save={setExpiry} />
      ) : null}
      {changing === "name" ? <RenameForm name={name} busy={busy} save={(typed) => void save({ name: typed })} /> : null}
      {changing === "folder" ? (
        <label className="papers-change">
          <span className="lbl">Move to</span>
          <select
            className="in"
            value={folder}
            disabled={busy}
            onChange={(event) => void save({ folder: event.target.value })}
          >
            {(folders.includes(folder) ? folders : [folder, ...folders]).map((each) => (
              <option key={each}>{each}</option>
            ))}
          </select>
        </label>
      ) : null}
      {earlier.length > 0 ? (
        <div>
          <button className="papers-more" aria-expanded={showsEarlier} onClick={() => setShowsEarlier(!showsEarlier)}>
            {showsEarlier ? "▾" : "▸"} Earlier versions ({earlier.length})
          </button>
          {showsEarlier ? (
            <ul className="papers-earlier">
              {earlier.map((version) => (
                <li key={version.id}>
                  <div className="papers-about">
                    <span>{version.name}</span>
                    <small>
                      {addedLabel(version)}
                      {version.expires_on ? ` · expiration date ${shortDate(version.expires_on)}` : ""}
                    </small>
                  </div>
                  <button className="btn2" disabled={busy} onClick={() => download(version)}>
                    Download
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function RenameForm({ name, busy, save }: { name: string; busy: boolean; save: (typed: string) => void }) {
  const [typed, setTyped] = useState(name);
  return (
    <form
      className="papers-change"
      onSubmit={(event) => {
        event.preventDefault();
        save(typed);
      }}
    >
      <label>
        <span className="lbl">New name</span>
        <input className="in" autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <button className="btn" disabled={busy || !typed.trim()}>
        Save
      </button>
    </form>
  );
}
