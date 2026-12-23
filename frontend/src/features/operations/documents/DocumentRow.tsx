// One document in the list, with its buttons and its earlier versions. A deleted one can only be downloaded or restored.

import { useRef, useState } from "react";
import { serverTime } from "../../../lib/serverTime";
import {
  ACCEPTED_FILES,
  changeDocument,
  deleteDocument,
  downloadDocument,
  restoreDocument,
  uploadNewVersion,
  type CompanyDocument,
  type DocumentVersion,
} from "./documentsApi";

interface DocumentRowProps {
  document: CompanyDocument;
  folders: string[];
  canChange: boolean;
  busy: boolean;
  /** Runs one step, then shows the message and reads the list again. */
  act: (step: () => Promise<unknown>, message: string) => Promise<void>;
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

export function DocumentRow({ document, folders, canChange, busy, act }: DocumentRowProps) {
  const [changing, setChanging] = useState<"name" | "folder" | null>(null);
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
  const replaceWith = (file: File | undefined) => {
    if (file) void act(() => uploadNewVersion(id, file), `${file.name} took the place of ${name}, which is kept.`);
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
      </div>
      <div className="papers-actions">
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
            <button className="btn2" disabled={busy} onClick={() => setChanging(changing === "name" ? null : "name")}>
              Rename
            </button>
            <button
              className="btn2"
              disabled={busy}
              onClick={() => setChanging(changing === "folder" ? null : "folder")}
            >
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
            {folders.map((each) => (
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
                    <small>{addedLabel(version)}</small>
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
